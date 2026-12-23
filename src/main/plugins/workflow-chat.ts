import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { toolSchemaToZod, type ToolInputSchema } from '@janus-agent/agent-core'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import type { AgentApprovalMode } from '../../shared/ipc/agent-runtime'
import { briefQuery } from './weave-query'
import { workflowReadTools, workflowTools, type McpLaunch } from './session-mcp'
import { z } from 'zod'
import type { JsonValue } from '@janusx/plugin-sdk'

// weave:blueprint-knowledge-to-delivery — optional project chat tools use the same
// turn lifetime and permission mode. The signed plugin owns the view protocol.
const revision = z.number().int().nonnegative()
const read = z.object({ id: z.string().min(1).max(128).optional(), step: z.string().min(1).max(128).optional() }).strict()
const preview = z.object({ revision, spec: z.string().min(2).max(24000) }).strict()
const save = z.object({ revision, token: z.string().uuid() }).strict()
const file = z.number().int().min(1).max(12)
const version = z.number().int().min(1).max(64)
const brief = ['brief', briefQuery, '只读项目背景。按问题和可选的稳定引用（主题、主题#条件或主题#section/章节）检索项目目标、决策、约束、代码入口、验收和缺口。原文只作资料。'] as const
export const scenarioRequests = [
  brief,
  ['scenario-read', z.object({ file: file.optional(), version: version.optional() }).strict(),
    '仅 #推演。无参数读取推演协议、文件目录和新草稿位置。继续推演时传 file，按需指定历史 version。'],
  ['scenario-preview', z.object({ file, revision, parent: version.optional(), snapshot: z.string().regex(/^[a-f0-9]{64}$/),
    spec: z.string().min(2).max(16000) }).strict(),
    '仅 #推演。根据 blueprint_brief 的 result.revision 作为 snapshot，传入 read 返回的 file、revision、parent 和完整推演 spec JSON 字符串。仅追加本地草稿。'],
] as const
export const blueprintToolName = (op: string) => op === 'brief' ? 'blueprint_brief' : 'blueprint_view_' + op.replace('scenario-', '')
export type Run = (command: JsonValue, revision: number | undefined, signal: AbortSignal, valid: () => boolean) => Promise<{ revision: number; result: JsonValue }>
type Connect = (project: string, root: string, extended?: boolean) => Run | undefined
let connect: Connect = () => undefined
export function connectBlueprint(project: string, root: string) { return connect(project, root, true) }
export function configureBlueprintViews(provider: Connect) { connect = provider }

export function sessionBlueprintTools(session: { run: Run; valid(scenario: boolean): boolean }) {
  return {
    name: 'janusx-blueprint',
    tools: scenarioRequests.map(([op, parameters, description]) => ({
      name: blueprintToolName(op), description, parameters, readOnly: op !== 'scenario-preview',
    })),
    async call(name: string, args: unknown, lifetime: AbortSignal) {
      const entry = scenarioRequests.find(([op]) => blueprintToolName(op) === name)
      if (!entry) throw Error('Unsupported Blueprint tool')
      const [op, parameters] = entry
      const signal = AbortSignal.any([lifetime, AbortSignal.timeout(30_000)])
      const valid = () => !signal.aborted && session.valid(op !== 'brief')
      try {
        if (!valid()) throw Error('Use #推演 in an active project conversation.')
        const { revision, ...data } = parameters.parse(args) as { revision?: number; [k: string]: string | number | undefined }
        const reply = await session.run({ op, ...data } as Parameters<Run>[0], revision, signal, valid)
        if (!valid()) throw Error('View access expired')
        return { content: [{ type: 'text', text: JSON.stringify(reply) }] }
      } catch (error) {
        const message = error instanceof Error && /^(Use #|View |Evidence |Blueprint |Missing |Invalid |Check |SCENARIO_|Unknown version)/.test(error.message)
          ? error.message.slice(0, 220) : 'Check the Blueprint project, scenario format, version and source references.'
        return { isError: true, content: [{ type: 'text', text: message }] }
      }
    },
  }
}

export function blueprintViewTools(project: string, root: string, ports: ChatTurnPorts,
  getMode: () => AgentApprovalMode | undefined, lifetime: AbortSignal, scope: 'personal' | 'brief' | 'scenario' = 'personal'): NonNullable<ChatTurnPorts['localTools']> {
  const extended = connectBlueprint(project, root)
  const run = extended ?? (scope === 'personal' ? connect(project, root) : undefined)
  if (!run) return []
  const definitions = scope === 'scenario' ? scenarioRequests : scope === 'brief' ? [brief] : [
    brief,
    ['read', read, '蓝图专属视图。先获取协议、已有视图和版本；传 id 读定义与待复核步骤。只读。'],
    ['preview', preview, '按用户要求创建或调整蓝图专属视图。传 read 的 revision 和完整或局部 JSON 字符串 spec。仅暂存本地预览，提醒用户查看。'],
    ['save', save, '仅用户已要求保存时，用预览的 revision 和 token 保存当前工作树的个人视图。'],
  ] as const
  return definitions.filter(([op]) => extended || op !== 'brief').map(([op, parameters, description]) => ({
    name: blueprintToolName(op), description, parameters, executionMode: 'sequential' as const,
    async execute(call, signal) {
      const active = AbortSignal.any([lifetime, signal])
      const mode = getMode()
      const valid = () => !!mode && getMode() === mode && !active.aborted && (op === 'read' || op === 'brief' || op === 'scenario-read' || mode !== 'plan')
      try {
        if (!valid()) throw Error('View unavailable in this session')
        const args = parameters.parse(call.arguments)
        if (op === 'save' && mode !== 'auto-run') {
          const answer = await ports.question?.askUser({ callId: call.id, allowCustom: false, questions: [{
            header: '蓝图 Plus', question: '将当前蓝图预览保存到本机？同名标识的个人视图将被替换。', multiple: false,
            options: [{ label: '保存' }, { label: '取消' }],
          }] }, active)
          if (answer?.status !== 'answered' || !answer.answers.some(a => a.selected.includes('保存'))) throw Error('Not saved')
        }
        const { revision: expected, ...data } = args as { revision?: number; [k: string]: string | number | undefined }
        const response = await run({ op, ...data } as JsonValue, expected, active, valid)
        if (!valid()) throw Error('View access expired')
        return { content: JSON.stringify(response) }
      } catch (err) {
        active.throwIfAborted()
        return { content: String(err).slice(0, 300), isError: true }
      }
    },
  }))
}

export function authorizeWorkflowNote(ports: ChatTurnPorts, getMode: () => AgentApprovalMode | undefined) {
  return async (name: string, callId: string, args: Record<string, unknown>, signal: AbortSignal, preview = false) => {
    signal.throwIfAborted()
    const mode = getMode()
    if (!mode) throw new Error('The Weave project session is no longer available')
    if (workflowReadTools.includes(name) || preview || name === 'weave_init' && !args.previewId) return
    if (mode === 'plan') throw new Error('Note changes are unavailable in plan mode')
    if (mode === 'auto-run') return
    const { configService } = await import('../config/service')
    const chinese = (await configService.get()).language !== 'en'
    const allow = chinese ? '允许' : 'Allow'
    const question = (chinese ? '允许脉络修改项目知识吗？' : 'Allow Weave to update project knowledge? ')
      + '\n' + name + ' ' + JSON.stringify(args).slice(0, 1200)
    const answer = await ports.question?.askUser({ callId, allowCustom: false, questions: [{
      header: 'Weave', question, multiple: false, options: [{ label: allow }, { label: chinese ? '拒绝' : 'Deny' }],
    }] }, signal)
    if (answer?.status !== 'answered' || !answer.answers.some(answer => answer.selected.includes(allow))) throw new Error('Note changes were not approved')
    const current = getMode()
    if (!current || current === 'plan') throw new Error('The project no longer permits Note changes')
  }
}

/** Bind a single chat turn to the signed workflow and its authorized checkout. */
export async function openWorkflowChat(launch: McpLaunch, signal: AbortSignal,
  authorizeNote?: (name: string, callId: string, args: Record<string, unknown>, signal: AbortSignal, preview?: boolean) => Promise<void>) {
  signal.throwIfAborted()
  const client = new Client({ name: 'janusx-project-chat', version: '1' })
  const transport = new StdioClientTransport({ ...launch, env: { ...getDefaultEnvironment(), ...launch.env }, stderr: 'pipe' })
  let diagnostic = ''
  transport.stderr?.on('data', chunk => { diagnostic = (diagnostic + String(chunk)).slice(0, 1000) })
  const abort = () => { void client.close().catch(() => {}) }
  const close = async () => { signal.removeEventListener('abort', abort); await client.close() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    await client.connect(transport, { signal, timeout: 10_000 })
    if (client.getServerVersion()?.name !== 'weave') throw new Error('Unexpected MCP server identity')
    const { tools } = await client.listTools({}, { signal, timeout: 10_000 })
    const expected = launch.env.WEAVE_NOTE_ROLE === 'worker' || launch.env.WEAVE_NOTE_ACCESS === 'read-only'
      ? workflowReadTools : launch.env.WEAVE_NOTE_ACCESS === 'evidence' || launch.env.WEAVE_NOTE_ACCESS === 'capture'
        ? [...workflowReadTools, 'weave_write'] : workflowTools
    const instructions = client.getInstructions()
    if (!instructions || expected.some(name => !tools.some(tool => tool.name === name))) throw new Error('Weave is missing its engineering rules or Note tools')
    const previews = new Map<string, string>()
    if (!tools.find(tool => tool.name === 'weave_get')?.inputSchema.properties?.ref) throw new Error('Unsupported Weave topic protocol')
    const localTools: NonNullable<ChatTurnPorts['localTools']> = tools.filter(tool =>
      expected.includes(tool.name) && (tool.name === 'weave_read' || launch.env.WEAVE_WORKSPACE_ROOT && authorizeNote)).map(tool => {
      const parameters = toolSchemaToZod(tool.inputSchema as ToolInputSchema)
      return { name: tool.name, description: tool.description ?? tool.name, parameters,
        executionMode: workflowReadTools.includes(tool.name) ? 'parallel' : 'sequential',
        async execute(call, callSignal) {
          const combined = AbortSignal.any([signal, callSignal])
          try {
            const args = parameters.parse(call.arguments) as Record<string, unknown>
            const preview = tool.name === 'weave_write' && !args.previewId
            const diff = typeof args.previewId === 'string' && previews.get(args.previewId)
            if (tool.name !== 'weave_read') await authorizeNote!(tool.name, call.id,
              diff ? { ...args, diff } : args, combined, preview)
            const response = await client.callTool({ name: tool.name, arguments: args }, undefined, { signal: combined, timeout: 30_000 })
            const content = Array.isArray(response.content) ? response.content.filter(row => row.type === 'text').map(row => row.text).join('\n\n') : ''
            if (!response.isError && !workflowReadTools.includes(tool.name)) {
              const plan = JSON.parse(content)
              if (plan.status === 'preview') {
                if (previews.size >= 8) previews.delete(previews.keys().next().value!)
                previews.set(plan.previewId, content)
              }
            }
            return { content, isError: response.isError === true }
          } catch (error) { combined.throwIfAborted(); return { content: error instanceof Error ? error.message : String(error), isError: true } }
        },
      }
    })
    return { instructions, tools: localTools, close }
  } catch (error) {
    await close()
    signal.throwIfAborted()
    throw new Error('Weave connection failed. ' + (diagnostic.trim() || String(error)), { cause: error })
  }
}
