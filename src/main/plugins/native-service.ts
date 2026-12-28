// weave:blueprint-install — supervised trusted services, not an OS sandbox.
import { randomUUID } from 'node:crypto'
import { NativePeer, NativeServiceError, type JsonValue, type NativeHandler, type NativeTransport } from '@janusx/plugin-sdk'

export interface NativeProcess extends NativeTransport {
  exited(listener: () => void): () => void
  terminate(): void
}
export interface NativeServiceOptions {
  spawn(generation: string): NativeProcess
  /** Optional operations advertised by the verified package, scoped to this activation. */
  methods?: readonly string[]
  /** Only request-scoped services with durable state can retire between calls. */
  idleTimeoutMs?: number
  host: NativeHandler
  stopped(code: string): void
}

/** A grant owns the activation. Each worker generation owns its transport and pending calls. */
export class NativePluginService {
  private readonly lifetime = new AbortController()
  private cleanup?: () => Promise<void>
  private draining?: Promise<void>
  ownCleanup(close: () => Promise<void>) {
    if (this.cleanup || !this.active) throw new NativeServiceError('INVALID_STATE')
    this.cleanup = close
  }
  private retire() {
    this.lifetime.abort()
    if (this.cleanup) {
      const close = this.cleanup
      this.cleanup = undefined
      this.draining = close()
      // Crashes have no caller at this point. shutdown observes the same outcome.
      void this.draining.catch(() => {})
    }
  }
  private ready = false
  get active() { return this.ready && !this.lifetime.signal.aborted }
  get signal() { return this.lifetime.signal }
  private readonly methods: ReadonlySet<string>
  declares(method: string) { return this.methods.has(method) }
  private process?: NativeProcess
  private peer?: NativePeer
  private unlistenExit?: () => void
  private startup?: Promise<void>
  private activation?: { context: JsonValue; timeoutMs: number }
  private idleTimer?: ReturnType<typeof setTimeout>
  private retiring?: Promise<void>
  private users = 0
  private listeners = new Set<(name: string, value: JsonValue) => void>()
  private stopReason?: string
  private shutdownFlight?: Promise<void>
  constructor(private options: NativeServiceOptions) {
    this.methods = new Set(options.methods)
  }
  start(context: JsonValue, timeoutMs = 15_000): Promise<void> {
    if (this.lifetime.signal.aborted) return Promise.reject(new NativeServiceError('SERVICE_STOPPED'))
    this.activation ??= { context, timeoutMs }
    if (this.options.idleTimeoutMs !== undefined) {
      this.ready = true
      return Promise.resolve()
    }
    return this.startWorker()
  }
  private startWorker(): Promise<void> {
    return this.startup ??= (async () => {
      try {
        const generation = randomUUID()
        const child = this.options.spawn(generation)
        this.process = child
        const fault = (code: string) => { if (this.process === child) this.stop(code) }
        const peer = this.peer = new NativePeer(child, generation, this.options.host, fault)
        this.unlistenExit = child.exited(() => fault('SERVICE_EXITED'))
        peer.onEvent((name, value) => { for (const listener of this.listeners) listener(name, value) })
        await peer.call('lifecycle.start', this.activation!.context, undefined, this.activation!.timeoutMs)
        this.ready = true
      } catch (cause) { this.stop('SERVICE_START_FAILED'); throw cause }
    })()
  }
  private async acquire(signal?: AbortSignal): Promise<NativePeer> {
    if (!this.activation || this.signal.aborted) throw new NativeServiceError('SERVICE_STOPPED')
    clearTimeout(this.idleTimer)
    this.users++
    try {
      if (this.retiring) await this.retiring
      if (this.signal.aborted) throw new NativeServiceError('SERVICE_STOPPED')
      if (signal?.aborted) throw new NativeServiceError('CANCELLED')
      await this.startWorker()
      if (this.signal.aborted || !this.peer) throw new NativeServiceError('SERVICE_STOPPED')
      if (signal?.aborted) throw new NativeServiceError('CANCELLED')
      return this.peer
    } catch (cause) { this.release(); throw cause }
  }
  private release(): void {
    this.users--
    if (this.users || !this.process || !this.active || this.options.idleTimeoutMs === undefined) return
    this.idleTimer = setTimeout(() => {
      this.retiring = this.closeWorker().catch(() => {}).finally(() => { this.retiring = undefined })
    }, this.options.idleTimeoutMs)
    this.idleTimer.unref()
  }
  async call(method: string, value: JsonValue, signal?: AbortSignal, timeoutMs?: number): Promise<JsonValue> {
    if (method === 'lifecycle.release' && this.active && this.options.idleTimeoutMs !== undefined && !this.process) return null
    const peer = await this.acquire(signal)
    try { return await peer.call(method, value, signal, timeoutMs) }
    finally { this.release() }
  }
  /** A page watching unsolicited events keeps its worker available between calls. */
  async retainEvents(signal?: AbortSignal): Promise<() => void> {
    await this.acquire(signal)
    let released = false
    return () => { if (!released) { released = true; this.release() } }
  }
  onEvent(listener: (name: string, value: JsonValue) => void): () => void {
    if (!this.activation || this.signal.aborted) throw new NativeServiceError('SERVICE_STOPPED')
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private async closeWorker(): Promise<void> {
    const peer = this.peer, child = this.process
    this.unlistenExit?.()
    this.process = undefined
    this.peer = undefined
    this.unlistenExit = undefined
    this.startup = undefined
    try { await peer?.call('lifecycle.stop', null, undefined, 3000) }
    finally { peer?.close(); child?.terminate() }
  }
  shutdown(): Promise<void> {
    return this.shutdownFlight ??= (async () => {
      clearTimeout(this.idleTimer)
      this.retire()
      try { await (this.retiring ?? this.closeWorker()) }
      finally { this.stop('SERVICE_STOPPED'); await this.draining }
    })()
  }
  stop(code = 'SERVICE_STOPPED'): void {
    if (this.stopReason) return
    this.stopReason = code
    clearTimeout(this.idleTimer)
    this.retire()
    this.unlistenExit?.(); this.peer?.close(); this.process?.terminate()
    this.peer = undefined; this.process = undefined; this.unlistenExit = undefined
    this.listeners.clear()
    this.options.stopped(code)
  }
}
