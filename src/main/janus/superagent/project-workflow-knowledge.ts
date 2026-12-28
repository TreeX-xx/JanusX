// weave:plugins-weave | weave:agent-superagent-orchestration
import { realpath } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import type { WorkflowKnowledge } from '../../../shared/superagent-workflow'
import { openWorkflowChat } from '../../plugins/workflow-chat'
import { projectWorkflowLaunch, workflowMcp, workflowReadTools, type McpLaunch } from '../../plugins/session-mcp'
import { projectKnowledgeTools, type KnowledgeTurn } from './project-knowledge-tools'

const page = z.object({ hash: z.string().min(1), text: z.string(), next: z.string().optional(),
  status: z.string().optional(), basis: z.string().optional() })
type WorkspaceRoot = (id: string) => Promise<string | undefined>

/** Bind a read-only connection to one authorized project. Never use the active UI tab as a fallback. */
export class ProjectWorkflowKnowledge {
  constructor(private root: WorkspaceRoot, private enabled: () => Promise<boolean>,
    private launch: (id: string) => Promise<McpLaunch | undefined> = workflowMcp) {}

  private async scope(id: string) {
    if (!await this.enabled()) return
    const [path, command] = await Promise.all([this.root(id), this.launch(id)])
    if (!path || !command) return
    return { path: await realpath(path), command }
  }

  async authorize(id: string, path: string, command?: McpLaunch) {
    const current = await this.scope(id)
    if (current?.path !== path || (command && !isDeepStrictEqual(current.command, command)))
      throw new Error('Weave access was revoked or the project checkout changed')
  }

  async open(id: string, signal: AbortSignal, turn?: KnowledgeTurn) {
    const scope = await this.scope(id)
    if (!scope) return
    const authorize = () => this.authorize(id, scope.path, scope.command)
    const chat = await openWorkflowChat(projectWorkflowLaunch(scope.command, scope.path, { readOnly: true, worker: true }), signal, authorize)
    const tools: typeof chat.tools = chat.tools.filter(tool => workflowReadTools.includes(tool.name)).map(tool => ({
      ...tool, coordinatorAccess: 'read' as const,
      execute: (async (call, request) => {
        try {
          await authorize()
          const result = await tool.execute(call, request)
          await authorize()
          return result
        } catch (error) {
          signal.throwIfAborted()
          request.throwIfAborted()
          return { content: String(error), isError: true }
        }
      }) satisfies typeof tool.execute,
    }))
    if (!turn) return { ...chat, tools, path: scope.path }
    try {
      await authorize()
      const extra = projectKnowledgeTools(turn, id, scope, signal, authorize)
      return { ...chat, tools: [...tools, ...extra.tools], instructions: extra.instructions, path: scope.path }
    } catch (error) {
      await chat.close()
      throw error
    }
  }

  async search(id: string, query: string, signal: AbortSignal) {
    const term = z.string().trim().max(160).parse(query)
    const chat = await this.open(id, signal)
    if (!chat) throw new Error('Turn on “Connect project knowledge” and authorize Weave for this project')
    try {
      const list = chat.tools.find(tool => tool.name === 'weave_list')
      if (!list) throw new Error('Weave project reading is unavailable')
      const reply = await list.execute({ id: 'search', name: list.name, arguments: term ? { query: term } : {} }, signal)
      if (reply.isError) throw new Error(reply.content.slice(0, 320))
      const page = z.object({ items: z.array(z.object({ ref: z.string(), title: z.string().optional(), at: z.string().optional() })) })
        .parse(JSON.parse(reply.content))
      return page.items.slice(0, 20).map(row => ({ ref: 'weave:' + row.ref, title: row.title || row.ref }))
    } finally { await chat.close() }
  }

  async resolve(id: string, refs: string[], signal = new AbortController().signal): Promise<WorkflowKnowledge[]> {
    refs = workflowPlanSchema.shape.weaveRefs.unwrap().parse(refs)
    if (!refs.length) return []
    const chat = await this.open(id, signal)
    if (!chat) throw new Error('Turn on “Connect project knowledge” and grant Weave read access to ' + refs.join(', '))
    try {
      const get = chat.tools.find(tool => tool.name === 'weave_get')
      if (!get) throw new Error('Weave project reading is unavailable')
      const result: WorkflowKnowledge[] = []
      let total = 0
      for (const ref of refs) {
        let cursor: string | undefined, version = '', text = ''
        const seen = new Set<string>()
        do {
          signal.throwIfAborted()
          const reply = await get.execute({ id: ref, name: get.name, arguments: { ref: ref.slice('weave:'.length), ...(cursor && { cursor }) } }, signal)
          if (reply.isError) throw new Error(ref + ' — ' + reply.content.slice(0, 320))
          const data = page.safeParse(JSON.parse(reply.content))
          if (!data.success) throw new Error('Missing or unsupported Weave topic or check: ' + ref)
          const { hash, basis, next } = data.data
          const pin = basis ? hash + ':' + basis : hash
          if (version && version !== pin) throw new Error('Weave revision changed while reading ' + ref + '. Retry this run.')
          version = pin
          total += data.data.text.length
          if (total > 512_000 || next && seen.has(next)) throw new Error('Weave context is too large or incomplete. Reference specific checks in ' + ref)
          text += data.data.text
          cursor = next
          if (cursor) seen.add(cursor)
        } while (cursor)
        if (!text.trim()) throw new Error('Empty Weave topic or check: ' + ref)
        result.push({ ref, version, text, workspacePath: chat.path })
      }
      await this.authorize(id, chat.path)
      return result
    } finally { await chat.close() }
  }
}
