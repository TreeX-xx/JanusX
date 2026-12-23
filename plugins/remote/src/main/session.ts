import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Action, Config, Operation, PanelResponse, Pending, Snapshot } from '../shared'
import { applyReview, outcome, prepareReview, type Review } from './changes'
import { Docker } from './docker'
import { DirectoryAccess } from './directory'
import { applyFileChange, prepareFileChange, selectLocal } from './file-actions'
import { editedText, Files, nginxPath } from './files'
import { configPath, containerId, credentials, fail, parse, queries, reason } from './policy'
import type { Dial, Shell } from './ssh'
import { overview } from './windows'

const initial = (session: string, managed: boolean): Snapshot => ({
  session, managed, revision: 0, bound: false, phase: 'idle', target: null, fingerprint: '', error: '',
  environment: '', sample: null, samples: [], engine: null, sftp: null, containers: null,
  log: null, config: null, directory: null, document: null, pending: null, history: [], busy: false, updated: 0,
})
const selection = z.object({ path: z.string().min(1).max(360), reloadId: containerId.nullable() }).strict()
const stale = () => fail('STALE_TARGET')
const ttl = 5 * 60_000
type Query = keyof typeof queries
type Actor = Operation['actor']

/** All target state is private to one host-issued session. There is deliberately no reconnect or approval RPC for MCP. */
export class Session {
  private readonly view: Snapshot
  private shell?: Shell
  // A failed probe must never silently transfer an existing selection or approval to a different pipe.
  private endpoint?: string
  private life = new AbortController()
  private verify?: (accept: boolean) => void
  private review?: Review
  private timer?: ReturnType<typeof setTimeout>
  private active?: Operation
  private share = new AbortController()

  constructor(id: string, managed: boolean, private dial: Dial, private update: (state: Snapshot) => void) {
    this.view = initial(id, managed)
  }
  private changed() {
    this.view.updated = Math.max(Date.now(), this.view.updated + 1)
    this.update(this.view)
  }
  private record(actor: Actor, action: Action, subject = '') {
    const s = this.view
    const operation: Operation = { id: randomUUID(), actor, action, subject, at: Date.now(), state: 'running',
      target: s.target?.label || s.target?.host || '', environment: s.environment, steps: [] }
    // Keep the outstanding review visible when the panel is refreshed.
    s.history = [operation, ...s.history.filter(op => op.id !== s.pending?.id).slice(0, 78),
      ...s.history.filter(op => op.id === s.pending?.id)]
    return operation
  }
  private expire(state: 'rejected' | 'expired') {
    if (!this.review) return
    const op = this.view.history.find(item => item.id === this.review?.preview.id)
    if (op) op.state = state
    this.review = undefined
    this.view.pending = null
    clearTimeout(this.timer)
  }
  private resetEnvironment() {
    this.expire('expired')
    this.endpoint = undefined
    Object.assign(this.view, { containers: null, config: null, directory: null, document: null, log: null, engine: null })
    this.view.revision++
  }
  close(error = '', notify = true) {
    const s = this.view
    this.expire('expired')
    const op = this.active
    if (op && op.state !== 'completed') {
      op.code = error || 'CANCELLED'
      op.state = outcome(op, op.code)
    }
    this.active = undefined
    this.life.abort()
    this.share.abort()
    this.verify?.(false)
    this.verify = undefined
    this.shell?.close()
    this.shell = undefined
    this.endpoint = undefined
    if (s.phase === 'ready') {
      const disconnect = this.record(error ? 'system' : 'user', 'disconnect')
      disconnect.state = error ? 'failed' : 'completed'
      if (error) disconnect.code = error
    }
    Object.assign(s, initial(s.session, s.managed), {
      revision: s.revision + 1, history: s.history, updated: s.updated,
      target: s.target, phase: error ? 'offline' : 'idle', error,
    })
    if (notify) this.changed()
  }
  private async connect(args: unknown) {
    const s = this.view
    if (s.busy || this.shell) fail('BUSY')
    const { password, bind, ...target } = parse(credentials, args)
    this.life = new AbortController()
    this.share = new AbortController()
    const signal = this.life.signal
    Object.assign(s, { target, phase: 'connecting', error: '', busy: true, revision: s.revision + 1 })
    const op = this.active = this.record('user', 'connect')
    this.changed()
    try {
      const shell = await this.dial(target, password, (fingerprint, checking) => new Promise(resolve => {
        if (checking.aborted || signal.aborted) return resolve(false)
        s.fingerprint = fingerprint
        s.phase = 'verify'
        this.verify = resolve
        checking.addEventListener('abort', () => resolve(false), { once: true })
        this.changed()
      }), () => { if (!signal.aborted) this.close('DISCONNECTED') }, signal)
      if (signal.aborted) { shell.close(); return }
      this.shell = shell
      op.steps.push('ssh')
      const [sample, sftp] = await Promise.all([overview(shell, signal), shell.sftp(signal)])
      if (signal.aborted) return
      this.sample(sample)
      s.sftp = sftp
      const engine = await new Docker(shell, '', signal).check()
      if (signal.aborted) return
      this.setEngine(engine)
      s.phase = 'ready'
      s.bound = s.managed && bind
      s.busy = false
      s.revision++
      op.state = 'completed'
      this.active = undefined
      this.changed()
    } catch (e) { if (!signal.aborted) this.close(reason(e)) }
  }

  private sample(sample: NonNullable<Snapshot['sample']>) {
    const s = this.view
    if (s.sample && sample.hostname !== s.sample.hostname) fail('HOST_CHANGED')
    s.sample = sample
    const memory = sample.totalMB && sample.freeMB !== null ? 100 * (1 - sample.freeMB / sample.totalMB) : null
    s.samples = [...s.samples.slice(-59), { cpu: sample.cpu, memory }]
  }
  private setEngine(engine: NonNullable<Snapshot['engine']>) {
    const s = this.view
    s.engine = engine
    if (engine.available) this.endpoint = engine.endpoint
    else {
      s.containers = null
      s.log = null
      if (s.pending?.container) this.expire('expired')
    }
  }
  private container(id: string) {
    return this.view.containers?.find(c => c.id === id) ?? fail('CONTAINER_CHANGED')
  }
  private async query(actor: Actor, name: Query | 'open' | 'select' | 'folder', args: unknown, abort: AbortSignal) {
    const s = this.view
    const shell = this.shell
    if (!shell || s.phase !== 'ready') fail('DISCONNECTED')
    if (name === 'operation') {
      const { id } = parse(queries.operation, args)
      const record = s.history.find(item => item.id === id && item.actor === 'codex')
      if (!record) fail('NOT_FOUND')
      return { operation: record }
    }
    if (s.busy) fail('BUSY')
    if (s.pending && ['operate', 'edit', 'open', 'select', 'folder', 'fileChange'].includes(name)) fail('PENDING')
    const signal = AbortSignal.any([abort, this.life.signal, ...(actor === 'codex' ? [this.share.signal] : [])])
    if (signal.aborted) fail('CANCELLED')
    const action = name === 'operate' ? parse(queries.operate, args).action
      : name === 'fileChange' ? parse(queries.fileChange, args).action : name
    const op = this.active = this.record(actor, action)
    s.error = ''
    s.busy = true
    this.changed()
    const files = new Files(shell, s.environment, signal)
    const access = new DirectoryAccess(shell, signal)
    const docker = new Docker(shell, s.environment, signal, this.endpoint)
    const valid = () => {
      if (signal.aborted || this.active !== op || this.shell !== shell) fail('CANCELLED')
    }
    const propose = async (preview: Pending, file?: Config) => {
      const review = await prepareReview(preview, file, docker)
      valid()
      this.review = review
      this.timer = setTimeout(() => {
        if (this.review === review) { this.expire('expired'); this.changed() }
      }, ttl)
      s.pending = preview
      op.state = 'pending'
      return { approval: 'Review in Remote. Nothing executed.', expires: preview.expires }
    }
    const run = async () => {
      switch (name) {
        case 'overview': {
          parse(queries.overview, args)
          const sample = await overview(shell, signal)
          valid()
          this.sample(sample)
          const engine = await docker.check()
          valid()
          this.setEngine(engine)
          return { sample, engine, sftp: s.sftp, selectedFile: s.config?.path ?? null,
            folderId: s.directory?.shared ? s.directory.id : null }
        }
        case 'select': {
          const env = parse(z.string().max(64), args)
          if (env === s.environment) fail('INVALID_ENVIRONMENT')
          if (env && !s.sample?.distros.includes(env)) fail('INVALID_ENVIRONMENT')
          const engine = await new Docker(shell, env, signal).check()
          valid()
          if (engine.error === 'WSL_STOPPED') fail('WSL_STOPPED')
          this.resetEnvironment()
          s.environment = op.environment = env
          this.setEngine(engine)
          return engine
        }
        case 'list': {
          parse(queries.list, args)
          const engine = await docker.check()
          valid()
          this.setEngine(engine)
          if (!engine.available) fail(engine.error || 'DOCKER_FAILED')
          const result = await docker.list()
          valid()
          s.containers = result
          if (s.log && !result.some(row => row.id === s.log?.id)) s.log = null
          if (s.pending?.container && !result.some(row => row.id === s.pending?.container?.id
            && row.name === s.pending.container.name && row.state === s.pending.container.state)) this.expire('expired')
          return result
        }
        case 'logs': {
          const { id, lines } = parse(queries.logs, args)
          const selected = this.container(id)
          op.subject = selected.name
          const log = await docker.logs(selected, lines)
          valid()
          s.log = log
          return log
        }
        case 'folder': {
          if (s.environment) fail('WINDOWS_ONLY')
          const path = parse(z.string().max(255), args)
          const directory = await access.start(path)
          valid()
          op.subject = directory.root
          s.directory = directory
          s.document = null
          s.revision++
          return
        }
        case 'directory': case 'document': case 'fileChange': {
          const folder = s.directory
          if (!folder || s.environment || (actor === 'codex' && !folder.shared)) fail('NO_FOLDER')
          if (name === 'directory') {
            const req = parse(queries.directory, args)
            if ((req.folderId || req.path || req.offset) && req.folderId !== folder.id) stale()
            op.subject = req.path || folder.root
            const page = await access.list(folder, req.path, req.offset, req.filter, req.recursive)
            valid()
            if (actor === 'user') { s.directory = page; s.document = null }
            const { id, root, path, offset, total, filter, entries, skipped, recursive, limited } = page
            return { folderId: id, root, path, offset, total, filter, entries, skipped, recursive, limited }
          }
          if (name === 'document') {
            const req = parse(queries.document, args)
            if (req.folderId !== folder.id) stale()
            op.subject = req.path
            const doc = await access.read(folder, req.path, !!s.sftp)
            valid()
            if (actor === 'user') s.document = doc
            return doc
          }
          const req = parse(queries.fileChange, args)
          if (req.action === 'restoreFile' && actor !== 'user') fail('NOT_ALLOWED')
          const recovery = req.action === 'restoreFile' ? s.history.find(row => row.id === req.path)?.recovery : undefined
          if (recovery) req.path = recovery.path
          const plan = await prepareFileChange(access, folder, req, op.id, !!s.sftp, recovery)
          valid()
          op.subject = req.path + (req.destination ? ' → ' + req.destination : '')
          return propose({ ...plan, expires: Date.now() + ttl })
        }
        case 'open': {
          const { path, reloadId } = parse(selection, args)
          op.subject = configPath(path, !!s.environment)
          if (reloadId) { this.container(reloadId); nginxPath(op.subject, s.environment) }
          const file = await files.read(op.subject, reloadId)
          valid()
          s.config = file
          s.revision++
          return file
        }
        case 'read': {
          parse(queries.read, args)
          if (!s.config) fail('NO_FILE')
          op.subject = s.config.path
          const file = await files.read(s.config.path, s.config.reloadId)
          valid()
          if (file.version !== s.config?.version) {
            this.expire('expired')
            // A background read must never replace a user's editor buffer or propose against unseen contents.
            if (actor === 'codex') fail('CONFLICT')
            s.revision++
          }
          s.config = file
          return file
        }
        case 'edit': {
          const { version, before, after } = parse(queries.edit, args)
          const file = s.config
          if (!file) fail('NO_FILE')
          if (version !== file.version) fail('CONFLICT')
          op.subject = file.path
          const to = editedText(file, before, after)
          return propose({ id: op.id, action: 'edit', expires: Date.now() + ttl,
            ...(file.reloadId ? { container: this.container(file.reloadId) } : {}),
            edit: { path: file.path, from: file.text, to, version } }, file)
        }
        case 'operate': {
          const { id, action } = parse(queries.operate, args)
          const container = this.container(id)
          op.subject = container.name
          return propose({ id: op.id, action, container, expires: Date.now() + ttl })
        }
      }
    }
    try {
      const data = await run()
      valid()
      if (op.state === 'running') op.state = 'completed'
      return { operation: op, data }
    } catch (e) {
      if (this.active === op) {
        op.state = 'failed'
        s.error = op.code = reason(e)
        if (name === 'list' && op.code !== 'INVALID_INPUT') s.containers = null
        if (name === 'logs' && op.code !== 'INVALID_INPUT') s.log = null
        if (['ENGINE_CHANGED', 'NONLOCAL', 'WSL_STOPPED'].includes(op.code)) this.setEngine({ available: false, error: op.code })
        if (op.code === 'HOST_CHANGED') this.close('HOST_CHANGED')
      }
      throw e
    } finally {
      if (this.active === op) { this.active = undefined; s.busy = false; this.changed() }
    }
  }

  private async attachChoice(args: unknown, choice: string | undefined) {
    const req = parse(z.object({ id: z.string().uuid(), action: z.enum(['upload', 'download']) }).strict(), args)
    const s = this.view, item = s.pending?.item
    if (!item || s.pending?.id !== req.id || item.action !== req.action) fail('EXPIRED')
    if (!choice) fail('LOCAL_FILE')
    const selected = await selectLocal(item, choice)
    if (!s.pending || s.pending.item !== item || s.pending.expires <= Date.now()) fail('EXPIRED')
    s.pending.item = selected
    s.revision++
    this.changed()
  }

  private decide(id: unknown, approve: boolean) {
    const s = this.view
    const review = this.review, shell = this.shell
    if (!review || !shell || id !== review.preview.id || review.preview.expires <= Date.now()) fail('EXPIRED')
    if (!approve) { this.expire('rejected'); this.changed(); return }
    if (s.busy) fail('BUSY')
    const item = review.preview.item
    if (item && (s.environment || item.root !== s.directory?.root)) stale()
    if (item && (item.action === 'upload' || item.action === 'download') && !item.local) fail('LOCAL_FILE')
    const op = s.history.find(item => item.id === id && item.state === 'pending')
    if (!op || (op.actor === 'codex' && !s.bound) || op.environment !== s.environment) fail('EXPIRED')
    // Consume before the first await. The approved job belongs to this connection, not to the lifetime of the view.
    this.review = undefined
    clearTimeout(this.timer)
    s.pending = null
    s.error = ''
    op.state = 'approved'
    s.busy = true
    this.active = op
    this.changed()
    const docker = new Docker(shell, s.environment, this.life.signal, this.endpoint)
    const files = new Files(shell, s.environment, this.life.signal)
    const step = (label: string) => {
      if (this.active !== op) fail('CANCELLED')
      op.steps.push(label)
      this.changed()
    }
    const apply = async () => {
      if (!item) return applyReview(review, op, docker, files, step)
      const access = new DirectoryAccess(shell, this.life.signal)
      await applyFileChange(access, review.preview, op, step)
      const folder = s.directory
      if (this.active !== op || !folder) return
      if (item.action !== 'download') {
        if (s.document?.path === item.path) s.document = null
        const refreshed = await access.list(folder, folder.path, folder.offset, folder.filter, folder.recursive).catch(() => null)
        if (this.active !== op) return
        if (refreshed) s.directory = refreshed
        else { s.error = 'DIRECTORY_FAILED'; s.directory = null; s.document = null }
        if (item.action === 'restoreFile') {
          const source = s.history.find(row => row.recovery?.backup === item.destination)
          if (source) delete source.recovery
        }
      }
    }
    void apply().then(async file => {
      if (this.active !== op) return
      if (file) { s.config = file; s.revision++ }
      op.state = 'completed'
      if (review.preview.container) {
        const list = await docker.list().catch(() => null)
        if (this.active === op) s.containers = list
      }
    }).catch(e => {
      if (this.active !== op) return
      op.code = s.error = reason(e)
      op.state = outcome(op, op.code)
      if (['ENGINE_CHANGED', 'NONLOCAL', 'WSL_STOPPED'].includes(op.code)) this.setEngine({ available: false, error: op.code })
      if (!item && (op.state === 'unknown' || op.code === 'CONFLICT')) { s.config = null; s.revision++ }
      if (review.preview.container && (op.state === 'unknown' || op.code === 'CONTAINER_CHANGED'
        || review.preview.action !== 'edit')) s.containers = null
    }).finally(() => {
      if (this.active === op) { s.busy = false; this.active = undefined; this.changed() }
    })
  }

  async panel(input: unknown, signal: AbortSignal, choice?: string): Promise<PanelResponse> {
    const s = this.view
    try {
      const req = parse(z.object({ op: z.string(), session: z.string().optional(),
        revision: z.number().optional(), args: z.unknown().optional() }).strict(), input)
      if (req.op !== 'snapshot') {
        if (req.session !== s.session || req.revision !== s.revision) stale()
        if (signal.aborted) fail('CANCELLED')
        switch (req.op) {
          case 'connect':
            // Synchronously report invalid fields before detaching the connection attempt.
            parse(credentials, req.args)
            if (s.busy || this.shell) fail('BUSY')
            void this.connect(req.args)
            break
          case 'verify':
            if (!this.verify || s.phase !== 'verify' || req.args !== s.fingerprint) fail('EXPIRED')
            s.phase = 'connecting'
            this.verify(true)
            this.verify = undefined
            this.changed()
            break
          case 'disconnect': this.close(); break
          case 'bind':
            if (!s.managed || s.phase !== 'ready') fail('UNBOUND')
            if (this.active?.state === 'approved') fail('BUSY')
            s.bound = parse(z.boolean(), req.args)
            if (s.directory) { s.directory.shared = false; s.directory.id = randomUUID() }
            this.share.abort()
            this.share = new AbortController()
            this.expire('expired')
            s.revision++
            this.changed()
            break
          case 'pickTransfer':
            if (s.busy) fail('BUSY')
            await this.attachChoice(req.args, choice)
            break
          case 'shareFolder': case 'closeFolder': case 'closeDocument': {
            if (s.busy || s.pending) fail('BUSY')
            if (!s.directory) fail('NO_FOLDER')
            if (req.op === 'shareFolder') {
              if (!s.bound) fail('UNBOUND')
              const share = parse(z.boolean(), req.args)
              s.directory.shared = share
              s.directory.id = randomUUID()
              this.record('user', 'shareFolder', s.directory.root).state = 'completed'
            } else {
              if (req.op === 'closeFolder') s.directory = null
              s.document = null
            }
            s.revision++
            s.error = ''
            this.changed()
            break
          }
          case 'forget':
            if (s.busy) fail('BUSY')
            this.expire('expired')
            s.config = null
            s.revision++
            this.changed()
            break
          case 'approve': case 'reject': this.decide(req.args, req.op === 'approve'); break
          case 'select': case 'overview': case 'list': case 'logs': case 'open': case 'read': case 'edit': case 'operate':
          case 'folder': case 'directory': case 'document': case 'fileChange':
            await this.query('user', req.op, req.args ?? {}, signal)
            break
          default: fail('INVALID_INPUT')
        }
      }
      return { ok: true, snapshot: s }
    } catch (e) { return { ok: false, error: reason(e), snapshot: s } }
  }

  async tool(name: string, args: unknown, signal: AbortSignal) {
    const s = this.view
    if (!s.managed || !s.bound || !s.target || s.phase !== 'ready') return { ok: false, error: 'UNBOUND' }
    const grant = this.share
    const previous = s.history[0]
    if (!Object.hasOwn(queries, name)) return { ok: false, error: 'NOT_ALLOWED' }
    try {
      const result = await this.query('codex', name as Query, args, signal)
      if (signal.aborted || grant.signal.aborted) fail('REVOKED')
      return { ok: true, ...result }
    } catch (e) {
      if (signal.aborted || grant.signal.aborted) return { ok: false, error: 'REVOKED' }
      const last = s.history[0]
      return { ok: false, error: reason(e), ...(last && previous !== last && last.actor === 'codex' ? { operation: last } : {}) }
    }
  }
}
