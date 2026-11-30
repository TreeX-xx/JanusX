import type { CoreMessage } from 'ai'
import { z } from 'zod'
import { llmService } from '../llm/LlmService'
import { generateText } from '../llm/ai-runtime'
import type { FixtureAgent } from '../../shared/roundtable/events'
import type { RoundtableProgram } from './program'

export function createModelAgents(program: RoundtableProgram): Record<string, FixtureAgent> {
  const instructions = new Map(program.stages.map(stage => [stage.id, stage.instruction]))
  return Object.fromEntries(program.participants.flatMap(spec => spec.instances).map(participant => [participant.id, {
    async run({ signal, topic, userInput, priorCards, priorFacts, workspaceResources, workspaceContext, stageId, workspaceTools }: Parameters<FixtureAgent['run']>[0]) {
      signal.throwIfAborted()
      const target = await llmService.getDefaultModel()
      if (!target) throw new Error('圆桌会议需要全局默认模型：请在设置 → LLM 中把可用的 Provider 设为默认后重试。')
      let model
      try {
        model = await llmService.getLanguageModel('janus', target.provider.id, target.modelId)
      } catch (error) {
        throw new Error(`圆桌 Agent 模型创建失败 (${target.provider.id}/${target.modelId})：${error instanceof Error ? error.message : String(error)}`)
      }
      const roleInstruction = instructions.get(stageId)
      if (!roleInstruction) throw new Error('Roundtable stage has no instruction: ' + stageId)
      const attachedIds = (workspaceResources ?? []).map((resource) => resource.workspaceId)
      const toolExecutor = workspaceTools
      const normalizeWorkspaceId = (raw: unknown): string => {
        const resources = workspaceResources ?? []
        const text = String(raw ?? '').trim()
        if (!text) return text
        if (resources.some((resource) => resource.workspaceId === text)) return text
        const lower = text.toLowerCase()
        const byId = resources.find((resource) => resource.workspaceId.toLowerCase() === lower)
        if (byId) return byId.workspaceId
        const byName = resources.find((resource) => resource.workspaceName.toLowerCase() === lower)
        if (byName) return byName.workspaceId
        const slash = (value: string) => value.replace(/\\/g, '/').toLowerCase()
        const byPath = resources.find((resource) => {
          const root = slash(resource.workspacePath)
          const candidate = slash(text)
          return root.endsWith(candidate) || candidate.endsWith(root)
        })
        if (byPath) return byPath.workspaceId
        return text
      }
      const bindWorkspaceTool = (executor: NonNullable<typeof workspaceTools>, name: 'workspace.list' | 'workspace.read' | 'workspace.readRange') =>
        (input: Record<string, unknown>) => executor.execute(name, { ...input, workspaceId: normalizeWorkspaceId(input.workspaceId) })
      const workspaceId = z.string().min(1).describe(
        attachedIds.length
          ? `Copy EXACTLY one of these workspace ids: ${attachedIds.join(', ')}. Never invent, shorten or derive an id from the name or path.`
          : 'No workspace is attached to this roundtable. Do not call workspace tools.',
      )
      const tools = toolExecutor && attachedIds.length ? {
        workspace_list: { description: 'List a bounded non-sensitive tree in an attached workspace.', parameters: z.object({ workspaceId, path: z.string().default(''), depth: z.number().int().min(0).max(4).default(2), maxEntries: z.number().int().min(1).max(1000).default(200) }), execute: bindWorkspaceTool(toolExecutor, 'workspace.list') },
        workspace_read: { description: 'Read a bounded UTF-8 file from an attached workspace and return its content and SHA-256.', parameters: z.object({ workspaceId, path: z.string().min(1), maxBytes: z.number().int().min(1).max(256 * 1024).default(128 * 1024) }), execute: bindWorkspaceTool(toolExecutor, 'workspace.read') },
        workspace_read_range: { description: 'Read a bounded byte range from a UTF-8 file in an attached workspace and return its content and SHA-256.', parameters: z.object({ workspaceId, path: z.string().min(1), offset: z.number().int().min(0), maxBytes: z.number().int().min(1).max(256 * 1024).default(64 * 1024) }), execute: bindWorkspaceTool(toolExecutor, 'workspace.readRange') },
      } : undefined
      const poolBlock = (priorFacts ?? []).slice(-30).map((fact) =>
        `[${fact.id} | ${fact.kind} | ${fact.status}] ${fact.title}: ${String(fact.content ?? '').slice(0, 200)}`,
      ).join('\n') || 'Pool is empty.'
      const promptMessages: CoreMessage[] = [
        { role: 'system', content: `You are the ${participant.role} in a structured roundtable. ${roleInstruction} Cite a prior statement you rely on using its exact [card ID]. You may call workspace tools at most 2-3 times for file evidence; afterwards you MUST write your findings as markdown text in the same response. Never end your turn with only tool calls and no prose.` },
        { role: 'user', content: `Topic: ${topic ?? userInput ?? ''}\nCurrent round input: ${userInput ?? 'Continue from shared state'}\nWorkspace resources (read-only; copy workspaceId EXACTLY when calling tools):\n${(workspaceResources ?? []).map((resource) => `- id: ${resource.workspaceId} name: ${resource.workspaceName} path: ${resource.workspacePath}`).join('\n') || 'None attached'}\nWorkspace evidence:\n${workspaceContext || 'No readable workspace evidence attached.'}\nShared pool (authoritative; cite ids, write deltas only):\n${poolBlock}\nPrior results:\n${priorCards.map(card => '[' + card.id + '] ' + card.summary).join('\n')}` },
      ]
      const result = await generateText({ model, abortSignal: signal, maxSteps: 6, tools, messages: promptMessages }).catch((error) => {
        throw new Error(`圆桌 Agent 模型调用失败 (${participant.id}, ${target.provider.id}/${target.modelId})：${error instanceof Error ? error.message : String(error)}`)
      })
      signal.throwIfAborted()
      let text = result.text?.trim()
      if (!text) {
        try {
          const followUp = await generateText({
            model, abortSignal: signal,
            maxSteps: 1,
            messages: [...promptMessages, ...(result.response?.messages ?? []), { role: 'user', content: 'Write your findings now as concise markdown text. Do not call any more tools.' }],
          })
          text = followUp.text?.trim()
        } catch (error) {
          throw new Error(`圆桌 Agent 补写结论失败 (${participant.id})：${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (!text) throw new Error(`圆桌 Agent 返回空结果 (${participant.id}, ${target.provider.id}/${target.modelId})：模型多次均未输出文本，请换个更具体的议题重试。`)
      return text
    },
  }]))
}
