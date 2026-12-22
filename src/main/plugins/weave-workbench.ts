// weave:blueprint-mcp
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js'
import { isSensitivePluginPath, nativeValueSchema, validatePluginPath, type JsonValue } from '@janusx/plugin-sdk'
import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { z } from 'zod'
import { queryWeave, briefQuery } from './weave-query'
import { projectWorkflowLaunch, type McpLaunch } from './session-mcp'

const id = z.string().max(128).regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const text = z.string().min(1).max(2 * 1024 * 1024)
const ref = z.string().min(1).max(4096)
const request = z.discriminatedUnion('op', [
  briefQuery.extend({ op: z.literal('brief') }),
  z.object({ op: z.literal('snapshot'), revision: hash.optional(), readOnly: z.literal(true).optional() }).strict(),
  z.object({ op: z.literal('read'), ref }).strict(),
  z.object({ op: z.literal('media'), ref, hash }).strict(),
  z.object({ op: z.literal('import'), module: id, name: z.string().min(1).max(240).regex(/^[^/\\]+\.(md|txt|json)$/), text }).strict(),
  z.object({ op: z.literal('input'), path: ref }).strict(),
  z.object({ op: z.literal('init'), name: z.string().trim().min(1).max(200) }).strict(),
  z.object({ op: z.literal('create'), module: id.optional(), id, folder: z.boolean(), text }).strict(),
  z.object({ op: z.literal('preview'), ref, hash, text }).strict(),
  z.object({ op: z.literal('apply'), previewId: z.string().uuid() }).strict(),
])
const indexUri = 'weave://blueprint/index'
const sourceUri = 'weave://blueprint/source/'
type Session = {
  client: Client
  root: string
  project: string
  controller: AbortController
  readOnly: boolean
  ready: Promise<boolean>
  plan?: { id: string; tool: 'write' | 'init'; path?: string }
}
type Binding = {
  owner: string; project: string; root: string; lifetime: AbortSignal; launch: McpLaunch
  version?(path: string): Promise<string>
  media?(path: string, limit: number): Promise<Buffer>
}
const problem = (reason: string, detail?: string) => ({ state: reason, ...(detail ? { detail } : {}) })

/** One signed MCP connection per workbench owner. The page cannot select a command, project, file path or MCP method. */
export class WeaveWorkbench {
  private sessions = new Map<string, Session>()
  release(owner: string) { this.sessions.get(owner)?.controller.abort() }

  private session(binding: Binding, readOnly: boolean) {
    const { owner, root, project, lifetime, launch } = binding
    lifetime.throwIfAborted()
    const previous = this.sessions.get(owner)
    if (previous?.root === root && previous.project === project && previous.readOnly === readOnly) return previous
    previous?.controller.abort()
    const controller = new AbortController()
    const client = new Client({ name: 'janusx-blueprint', version: '1' })
    const scoped = projectWorkflowLaunch(launch, root, { readOnly })
    const transport = new StdioClientTransport({ ...scoped, env: { ...getDefaultEnvironment(), ...scoped.env, WEAVE_BLUEPRINT: '1' }, stderr: 'ignore' })
    const stop = () => controller.abort()
    lifetime.addEventListener('abort', stop, { once: true })
    controller.signal.addEventListener('abort', () => {
      lifetime.removeEventListener('abort', stop)
      this.sessions.delete(owner)
      void client.close().catch(() => {})
    }, { once: true })
    client.onclose = stop
    const options = { signal: controller.signal, timeout: 10_000 }
    const ready = client.connect(transport, options).then(async () => {
      if (client.getServerVersion()?.name !== 'weave') return false
      const resources = await client.listResources({}, options)
      return resources.resources.some(item => item.uri === indexUri)
    })
    const session: Session = { root, project, client, ready, controller, readOnly }
    this.sessions.set(owner, session)
    return session
  }

  async call(binding: Binding, input: JsonValue, signal?: AbortSignal): Promise<JsonValue> {
    const parsed = request.safeParse(input)
    if (!parsed.success) return problem('invalid')
    signal?.throwIfAborted()
    const args = parsed.data
    // The index revision includes write access. Keep the brief and the draft
    // check on the same read-only projection, separate from the editor session.
    const session = this.session(binding, args.op === 'brief' || (args.op === 'snapshot' && !!args.readOnly))
    const active = signal ? AbortSignal.any([signal, session.controller.signal]) : session.controller.signal
    const options = { signal: active, timeout: 15_000 }
    const read = async (uri: string) => {
      const resource = await session.client.readResource({ uri }, options)
      const content = resource.contents[0]
      if (!content || !('text' in content)) throw new Error('Missing resource')
      return JSON.parse(content.text)
    }
    const submit = async (tool: 'init' | 'write', params: Record<string, unknown>) => {
      const response = await session.client.callTool({ name: 'weave_' + tool, arguments: params }, undefined, options)
      const value = Array.isArray(response.content) && response.content[0]?.text
      if (typeof value !== 'string') throw new Error('Missing result')
      if (response.isError) return problem(/changed|expired|stale|Unknown preview|Read the complete/.test(value) ? 'conflict' : 'invalid', value)
      const data = JSON.parse(value)
      if (data.status === 'preview') session.plan = { id: data.previewId, path: data.path, tool }
      return data as JsonValue
    }
    try {
      if (!await session.ready) return problem('incompatible')
      active.throwIfAborted()
      if (args.op === 'init' || args.op === 'create' || args.op === 'preview' || args.op === 'import') session.plan = undefined
      switch (args.op) {
        case 'brief': {
          const index = await read(indexUri)
          if (index.schema !== 'weave/blueprint/1') return problem('incompatible')
          const result = await queryWeave(index, args, async (name, params) => {
            const response = await session.client.callTool({ name, arguments: params }, undefined, options)
            const value = Array.isArray(response.content) && response.content[0]?.text
            if (typeof value !== 'string' || response.isError) throw Error('Brief retrieval failed')
            const page = JSON.parse(value)
            // An older pager or a long YAML header may leave no body at all.
            // Use the same read-only workbench connection once, without a cursor loop.
            if (name === 'weave_get' && page.path && page.next && !/\n---\r?\n\s*# /.test(page.text))
              return read(sourceUri + encodeURIComponent(params.ref))
            return page
          })
          if ((await read(indexUri)).revision !== index.revision) return problem('conflict')
          return result
        }
        case 'snapshot': {
          const index = await read(indexUri)
          if (index.schema !== 'weave/blueprint/1') return problem('incompatible')
          if (index.revision === args.revision) return { state: 'current' }
          const result = { state: 'ready', ...index }
          return nativeValueSchema.safeParse(result).success ? result : problem('limit')
        }
        case 'read': {
          const result = await read(sourceUri + encodeURIComponent(args.ref))
          return nativeValueSchema.safeParse(result).success ? result : problem('limit')
        }
        case 'media': {
          // The MCP indexes binaries but its source resource returns text only.
          if (!binding.media || !/\.(png|jpe?g|webp|gif|pdf)$/i.test(args.ref)) return problem('unavailable')
          const index = await read(indexUri)
          const asset = index.assets.find((a: { path: string }) => a.path === args.ref)
          if (!asset || asset.hash !== args.hash) return problem('conflict')
          active.throwIfAborted()
          // Stay inside the native 4 MiB JSON limit after base64 encoding.
          const bytes = await binding.media(asset.path, 3 * 1024 * 1024 - 1024)
          active.throwIfAborted()
          if (createHash('sha256').update(bytes).digest('hex') !== asset.hash) return problem('conflict')
          return { bytes: bytes.length, data: bytes.toString('base64') }
        }
        case 'input': {
          type Inputs = { inputs?: string[] }
          const index = await read(indexUri)
          const allowed = index.topics.some((t: Inputs & { checks: Inputs[] }) =>
            [t, ...t.checks].some(c => c.inputs?.includes(args.path)))
          if (!allowed || !binding.version) return problem('unavailable')
          const version = await binding.version(args.path)
          active.throwIfAborted()
          return { version }
        }
        case 'init': return await submit('init', { name: args.name })
        case 'import': {
          const index = await read(indexUri)
          if (!index.writable) return problem('denied')
          const parent = index.topics.find((t: { id: string }) => t.id === args.module)
          if (parent?.role !== 'module' || parent.state !== 'confirmed') return problem('conflict')
          const path = posix.dirname(parent.path) + '/assets/' + args.name
          try { validatePluginPath(path) } catch { return problem('invalid') }
          if (isSensitivePluginPath(path) || args.name.startsWith('.')) return problem('invalid')
          if (Buffer.byteLength(args.text) > 2 * 1024 * 1024) return problem('limit')
          const digest = createHash('sha256').update(args.text).digest('hex')
          const same = index.assets.find((a: { hash: string }) => a.hash === digest)
          if (same) return { status: 'reused', path: same.path }
          if (index.assets.some((a: { path: string }) => a.path === path)) return problem('exists')
          active.throwIfAborted()
          return await submit('write', { path, text: args.text })
        }
        case 'create': {
          const parent = args.module && (await read(indexUri)).topics.find((t: { id: string }) => t.id === args.module)
          if (args.module && (parent?.role !== 'module' || parent.state !== 'confirmed')) return problem('conflict')
          const dir = parent ? posix.dirname(parent.path) : '.weave'
          const path = dir + '/' + args.id + (args.folder ? '/module.md' : '.md')
          return await submit('write', { path, text: args.text })
        }
        case 'preview': {
          const current = await read(sourceUri + encodeURIComponent(args.ref))
          if (!current.path || current.hash !== args.hash) return problem('conflict')
          return await submit('write', { path: current.path, expectedHash: args.hash, text: args.text })
        }
        case 'apply': {
          const plan = session.plan
          if (!plan || plan.id !== args.previewId) return problem('conflict')
          session.plan = undefined
          return await submit(plan.tool, { previewId: plan.id, ...(plan.tool === 'write' ? { path: plan.path } : {}) })
        }
      }
    } catch (cause) {
      signal?.throwIfAborted()
      if (args.op === 'media' && !active.aborted) return problem((cause as { code?: string })?.code === 'FILE_TOO_LARGE' ? 'limit' : 'unavailable')
      if ((args.op === 'read' || args.op === 'input') && !active.aborted) return problem('unavailable')
      if (args.op === 'brief' && cause instanceof Error && cause.message === 'BRIEF_STALE') return problem('conflict')
      session.controller.abort()
      return problem(args.op === 'apply' ? 'uncertain' : 'disconnected')
    }
  }
}
