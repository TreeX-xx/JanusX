import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { toolSchemaToZod, type ToolInputSchema } from '@janus-agent/agent-core'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import type { AgentApprovalMode } from '../../shared/ipc/agent-runtime'
import { workflowReadTools, workflowTools, type McpLaunch } from './session-mcp'

export function authorizeWorkflowNote(ports: ChatTurnPorts, getMode: () => AgentApprovalMode | undefined) {
  return async (name: string, callId: string, args: Record<string, unknown>, signal: AbortSignal, preview = false) => {
    signal.throwIfAborted()
    const mode = getMode()
    if (!mode) throw new Error('The WorkflowX project session is no longer available')
    if (workflowReadTools.includes(name) || preview || name === 'workflowx_note_init' && !args.previewId) return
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
    const { tools } = await client.listTools({}, { signal, timeout: 10_000 })
    const expected = launch.env.WORKFLOWX_NOTE_ROLE === 'worker' || launch.env.WORKFLOWX_NOTE_ACCESS === 'read-only'
      ? workflowReadTools : launch.env.WORKFLOWX_NOTE_ACCESS === 'evidence' || launch.env.WORKFLOWX_NOTE_ACCESS === 'capture'
        ? [...workflowReadTools, 'workflowx_note_write'] : workflowTools
    const instructions = client.getInstructions()
    if (!instructions || expected.some(name => !tools.some(tool => tool.name === name))) throw new Error('WorkflowX is missing its engineering rules or Note tools')
    const previews = new Map<string, string>()
    const weave = Boolean(tools.find(tool => tool.name === 'workflowx_note_read')?.inputSchema.properties?.ref)
    const localTools: NonNullable<ChatTurnPorts['localTools']> = tools.filter(tool =>
      expected.includes(tool.name) && (tool.name === 'workflowx_read' || launch.env.WORKFLOWX_WORKSPACE_ROOT && authorizeNote)).map(tool => {
      const parameters = toolSchemaToZod(tool.inputSchema as ToolInputSchema)
      return { name: tool.name, description: tool.description ?? tool.name, parameters,
        executionMode: workflowReadTools.includes(tool.name) ? 'parallel' : 'sequential',
        async execute(call, callSignal) {
          const combined = AbortSignal.any([signal, callSignal])
          try {
            const args = parameters.parse(call.arguments) as Record<string, unknown>
            const preview = weave && tool.name === 'workflowx_note_write' && !args.previewId
            const diff = typeof args.previewId === 'string' && previews.get(args.previewId)
            if (tool.name !== 'workflowx_read') await authorizeNote!(tool.name, call.id,
              diff ? { ...args, diff } : args, combined, preview)
            const response = await client.callTool({ name: tool.name, arguments: args }, undefined, { signal: combined, timeout: 30_000 })
            const content = Array.isArray(response.content) ? response.content.filter(row => row.type === 'text').map(row => row.text).join('\n\n') : ''
            if (weave && !response.isError && !workflowReadTools.includes(tool.name)) {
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
    throw new Error('WorkflowX connection failed. ' + (diagnostic.trim() || String(error)), { cause: error })
  }
}
