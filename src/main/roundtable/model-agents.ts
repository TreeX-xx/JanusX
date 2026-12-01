import type { CoreMessage } from 'ai'
import { z } from 'zod'
import { llmService } from '../llm/LlmService'
import { generateText } from '../llm/ai-runtime'
import type { RoundtableModelRef, RoundtableSeat, RoundtableSeatInput, RoundtableSeatResult } from '../../shared/roundtable/events'
import type { RoundtableProgram } from './program'

const seatReply = z.union([
  z.object({
    summary: z.string().trim().min(1),
    questions: z.array(z.string().trim().min(1).max(1024)).max(4).optional(),
    proposals: z.array(z.object({ kind: z.enum(['action', 'decision']), text: z.string().trim().min(1).max(1024) }).strict()).max(4).optional(),
    requestReply: z.object({ targetCardId: z.string().min(1).max(512), question: z.string().trim().min(1).max(1024) }).strict().optional(),
  }).strict(),
  z.object({ pass: z.string().trim().min(1).max(1024) }).strict(),
])

function decodeReply(text: string): RoundtableSeatResult {
  const body = text.replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1').trim()
  if (!body.startsWith('{')) return text
  try { return seatReply.parse(JSON.parse(body)) }
  catch { throw new Error('Invalid structured roundtable seat response') }
}

export async function selectRoundtableModel(): Promise<RoundtableModelRef | null> {
  const target = await llmService.getDefaultModel()
  return target && { providerId: target.provider.id, modelId: target.modelId }
}

export function createModelAgents(program: RoundtableProgram): Record<string, RoundtableSeat> {
  const instructions = new Map(program.stages.map(stage => [stage.id, stage.instruction]))
  return Object.fromEntries(program.participants.flatMap(spec => spec.instances).map(participant => [participant.id, {
    async run({ signal, topic, userInput, priorCards, priorFacts, minutesContext, workspaceResources, workspaceContext, stageId, workspaceTools, resultFormat, replyTargets, directedChallenges, replyInstruction, answering, adoptions, model: target }: RoundtableSeatInput) {
      signal.throwIfAborted()
      if (!target) throw new Error('圆桌会议需要全局默认模型：请在设置 → LLM 中把可用的 Provider 设为默认后重试。')
      let model
      try {
        model = await llmService.getLanguageModel('janus', target.providerId, target.modelId)
      } catch (error) {
        throw new Error(`圆桌 Agent 模型创建失败 (${target.providerId}/${target.modelId})：${error instanceof Error ? error.message : String(error)}`)
      }
      const roleInstruction = replyInstruction ?? instructions.get(stageId)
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
      const format = resultFormat === 'json' ? [
        'Return one JSON object. Put your markdown statement in "summary". Put up to four questions that only the user can answer in the optional "questions" string array.',
        'Put up to four separate proposals in the optional "proposals" array, for example {"kind":"action","text":"Measure peak load"}. Use kind "decision" for a proposed choice. Only users can adopt proposals.',
        replyTargets?.length ? 'To ask a proposal author to respond, add "requestReply":{"targetCardId":"one of the exact eligible IDs","question":"one specific question"}. An ordinary citation does not request a reply. Eligible IDs: ' + replyTargets.join(', ') : '',
        directedChallenges?.length ? 'Address the recorded challenges in the user message. You may instead return {"pass":"brief reason"}.' : '',
      ].filter(Boolean).join('\n') : 'Write your findings as markdown text.'
      const share = Math.min(4096, Math.floor(32768 / Math.max(priorCards.length, 1)))
      const priorStatements = priorCards.map(card => '[' + card.id + '] ' + card.summary.slice(0, share)).join('\n')
      const workspaceExcerpt = workspaceContext?.slice(0, 49152) || 'No readable workspace evidence attached.'
      const writingInstructions = minutesContext ? [
        'Use the stage brief to review the evidence before you write: ' + roleInstruction,
        'Your statement is the complete, standalone deliverable from the whole meeting. Write for its intended reader in the requested language, defaulting to the language of the topic.',
        'Use the form the user requested, such as a proposal, announcement or recommendation. Begin with a short Markdown H1 title followed by the finished copy.',
        'Revise the previous edition in place with later decisions, answers and recorded adoptions. Retain relevant earlier agreements, replace superseded ideas and omit resolved questions.',
        'Distinguish suggestions from commitments. Mention an open issue only when it affects the result. Prefer a few connected paragraphs.',
        'Keep seat names, chronology, progress reports and internal IDs out of the document. Put questions for the user in the separate questions field when available.',
      ].join(' ')
        : roleInstruction + ' Cite a prior statement you rely on using its exact [card ID].'
      const poolLabel = minutesContext ? 'Recorded material for the document; distinguish accepted and proposed items' : 'Shared pool (authoritative; cite ids, write deltas only)'
      const promptMessages: CoreMessage[] = [
        { role: 'system', content: `You are the ${participant.role} in a structured roundtable. ${writingInstructions} You may call workspace tools at most 2-3 times for file evidence. After tools finish, return your final response. ${format}` },
        { role: 'user', content: `Topic: ${topic ?? userInput ?? ''}\nCurrent round input: ${userInput ?? 'Continue from shared state'}\nWorkspace resources (read-only; copy workspaceId EXACTLY when calling tools):\n${(workspaceResources ?? []).map((resource) => `- id: ${resource.workspaceId} name: ${resource.workspaceName} path: ${resource.workspacePath}`).join('\n') || 'None attached'}\nWorkspace evidence:\n${workspaceExcerpt}\n${poolLabel}:\n${poolBlock}\nPrior results:\n${priorStatements}` },
      ]
      if (minutesContext) {
        const previous = minutesContext.previous
        const inputs = minutesContext.userMessages.slice(-12).map(message => ({
          input: message.text.slice(0, 2048),
          question: message.questionId ? priorFacts?.find(fact => 'q-' + fact.id === message.questionId)?.content : undefined,
        }))
        promptMessages.push({ role: 'user', content: 'Previous edition and user inputs for revision:\n' + JSON.stringify({
          previous: previous ? { title: previous.title, body: previous.body.slice(0, 24000) } : null, inputs,
        }) })
      }
      if (directedChallenges?.length) promptMessages.push({ role: 'user', content: 'Directed challenges:\n' + JSON.stringify(directedChallenges) })
      if (answering) promptMessages.push({ role: 'user', content: `My current input answers [${answering.questionId}]: ${answering.text}` })
      if (adoptions?.length) {
        const previousRound = minutesContext?.previous?.roundNumber ?? 0
        // The previous edition carries older decisions. Include every adoption made since it was written.
        const decisions = minutesContext ? adoptions.filter(item => item.roundNumber >= previousRound) : adoptions.slice(-20)
        const lines = decisions.map(item => minutesContext ? item.content : '[' + item.factId + '] ' + item.content.slice(0, 512))
        if (lines.length) promptMessages.push({ role: 'user', content: 'Recorded user adoptions:\n' + lines.join('\n') })
      }
      const result = await generateText({ model, abortSignal: signal, maxSteps: 6, tools, messages: promptMessages }).catch((error) => {
        throw new Error(`圆桌 Agent 模型调用失败 (${participant.id}, ${target.providerId}/${target.modelId})：${error instanceof Error ? error.message : String(error)}`)
      })
      signal.throwIfAborted()
      let text = result.text?.trim()
      if (!text) {
        try {
          const followUp = await generateText({
            model, abortSignal: signal,
            maxSteps: 1,
            messages: [...promptMessages, ...(result.response?.messages ?? []), { role: 'user', content: 'Return the final response in the requested format now. Use no further tools.' }],
          })
          text = followUp.text?.trim()
        } catch (error) {
          throw new Error(`圆桌 Agent 补写结论失败 (${participant.id})：${error instanceof Error ? error.message : String(error)}`)
        }
      }
      if (!text) throw new Error(`圆桌 Agent 返回空结果 (${participant.id}, ${target.providerId}/${target.modelId})：模型多次均未输出文本，请换个更具体的议题重试。`)
      return resultFormat === 'json' ? decodeReply(text) : text
    },
  }]))
}
