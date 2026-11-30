// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import type { ChildProcess } from 'node:child_process'
import { spawnProcess, stopOwnedProcess } from '../platform/process-host'
import type { NativeLaunch } from './native-conversation'

export type AgyObject = Record<string, unknown>
export function object(value: unknown): AgyObject {
  return !!value && typeof value === 'object' && !Array.isArray(value) ? value as AgyObject : {}
}
export const objects = (value: unknown): AgyObject[] => Array.isArray(value) ? value.map(object) : []
export class AgyAcpError extends Error {
  constructor(readonly code: unknown, message: string) { super(message) }
}

export class AgyAcp {
  private child: ChildProcess
  private seq = 0
  private closed = false
  private stopped?: Promise<void>
  private pending = new Map<number, { resolve(value: AgyObject): void; reject(error: Error): void; timer?: NodeJS.Timeout }>()
  constructor(options: NativeLaunch, receive: (method: string, params: AgyObject, id?: number | string) => void, disconnect: (error: string) => void) {
    this.child = spawnProcess(options.command, ['acp'], { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] })
    let tail = '', diagnostics = ''
    const lost = (error: string) => { if (!this.closed) { this.finish(error); disconnect(error) } }
    this.child.on('error', error => lost(error.message))
    this.child.stdin!.on('error', error => lost(error.message))
    this.child.once('close', code => lost(diagnostics.trim().slice(-600) || 'Antigravity ACP disconnected (' + code + ')'))
    this.child.stderr!.setEncoding('utf8').on('data', (part: string) => { diagnostics = (diagnostics + part).slice(-2000) })
    this.child.stdout!.setEncoding('utf8').on('data', (part: string) => {
      if (this.closed) return
      tail += part
      let end: number
      try {
        while ((end = tail.indexOf('\n')) !== -1) {
          const line = tail.slice(0, end); tail = tail.slice(end + 1)
          if (!line.trim()) continue
          if (line.length > 8_000_000) throw new Error('Antigravity ACP frame too large')
          const frame = object(JSON.parse(line))
          if (frame.jsonrpc !== '2.0') throw new Error('Invalid Antigravity ACP response')
          if (typeof frame.method === 'string') {
            receive(frame.method, object(frame.params), typeof frame.id === 'number' || typeof frame.id === 'string' ? frame.id : undefined)
          } else if (typeof frame.id === 'number') {
            const pending = this.pending.get(frame.id)
            if (!pending) continue
            this.pending.delete(frame.id); clearTimeout(pending.timer)
            if (frame.error) {
              const error = object(frame.error)
              pending.reject(new AgyAcpError(error.code, String(error.message ?? 'Antigravity request failed')))
            }
            else pending.resolve(object(frame.result))
          }
        }
        if (tail.length > 8_000_000) throw new Error('Antigravity ACP frame too large')
      } catch (error) { lost(String(error)); void this.close().catch(() => {}) }
    })
  }
  private write(value: AgyObject): void {
    if (this.closed || !this.child.stdin?.writable) throw new Error('Antigravity ACP disconnected')
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n')
  }
  request(method: string, params: AgyObject): Promise<AgyObject> {
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timer = method === 'session/prompt' ? undefined : setTimeout(() => {
        this.pending.delete(id); reject(new Error('Antigravity timed out: ' + method))
      }, method === 'authenticate' ? 5 * 60_000 : 20_000)
      this.pending.set(id, { resolve, reject, timer })
      try { this.write({ id, method, params }) } catch (error) {
        this.pending.delete(id); clearTimeout(timer); reject(error)
      }
    })
  }
  notify(method: string, params: AgyObject): void { this.write({ method, params }) }
  reply(id: number | string, result: AgyObject): void { this.write({ id, result }) }
  unsupported(id: number | string): void { this.write({ id, error: { code: -32601, message: 'Unsupported client method' } }) }
  private finish(message: string): void {
    this.closed = true
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error(message)) }
    this.pending.clear()
  }
  close(): Promise<void> {
    if (!this.stopped) {
      this.finish('Antigravity ACP closed')
      this.child.stdin?.end()
      this.stopped = stopOwnedProcess(this.child)
    }
    return this.stopped
  }
}
