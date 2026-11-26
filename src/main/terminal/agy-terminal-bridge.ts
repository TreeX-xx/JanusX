// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { createServer, type Server, type Socket } from 'node:net'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '../lib/atomic-file'
import { localPlatform } from '../platform/local-platform'
import { homedir } from 'node:os'
import type { NativeLaunch } from './native-conversation'
import { object, type AgyObject } from './agy-acp'
import helper from './agy-terminal.mjs?raw'

/** Only one native child exists. A stop reply means the old process has exited. */
export class AgyTerminalBridge {
  private token = randomBytes(32).toString('hex')
  private server?: Server
  private socket?: Socket
  private nativeExited = false
  private peers = new Set<Socket>()
  private dir?: string
  private generation?: string
  private waiters = new Map<string, { resolve(): void; reject(e: Error): void; timer: NodeJS.Timeout }>()
  private args: string[] = []
  constructor(private ready: () => void, private status: (frame: AgyObject) => void, private lost: (error: string) => void) {}

  async prepare(options: NativeLaunch, officeDirectory?: string) {
    await mkdir(options.assetsDir, { recursive: true })
    this.dir = await mkdtemp(join(options.assetsDir, 'agy-'))
    const helperPath = join(this.dir, 'terminal.mjs')
    let saved: AgyObject = {}
    try { saved = object(JSON.parse(await readFile(join(options.env.HOME || options.env.USERPROFILE || homedir(), '.gemini', 'antigravity-cli', 'settings.json'), 'utf8'))) }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Unable to read native Antigravity settings: ' + String(e)) }
    const line = object(saved.statusLine)
    const hooksRoot = join(options.assetsDir, 'agy-launch-hooks-v1')
    const hooksDir = join(hooksRoot, '.agents')
    await mkdir(hooksDir, { recursive: true, mode: 0o700 })
    const hooks = Object.fromEntries(['SessionStart', 'PreInvocation', 'Stop', 'PreToolUse', 'PostToolUse'].map(name => {
      const command = localPlatform() === 'win32'
        ? 'if defined JANUSX_AGY_GENERATION (set "ELECTRON_RUN_AS_NODE=1" && "%JANUSX_AGY_NODE%" "%JANUSX_AGY_HELPER%" hook ' + name + ')'
        : 'if [ -n "$JANUSX_AGY_GENERATION" ]; then ELECTRON_RUN_AS_NODE=1 "$JANUSX_AGY_NODE" "$JANUSX_AGY_HELPER" hook ' + name + '; fi'
      const handler = { type: 'command', command, timeout: 5 }
      return [name, name.endsWith('ToolUse') ? [{ matcher: 'ask_question', hooks: [handler] }] : [handler]]
    }))
    const hookFile = join(hooksDir, 'hooks.json')
    const content = JSON.stringify({ 'janusx-lifecycle': hooks })
    if (await readFile(hookFile, 'utf8').catch(() => '') !== content) await writeFileAtomic(hookFile, content)
    this.args = [...options.args, '--add-dir', hooksRoot]
    if (officeDirectory) this.args.push('--add-dir', officeDirectory)
    // Native hooks use a private path passed only to this TUI. The status line
    // also runs through sh/cmd and must preserve the user's original stdout.
    if (line.enabled !== false && !this.args.includes('--settings')) {
      const cmd = localPlatform() === 'win32'
        ? 'set "ELECTRON_RUN_AS_NODE=1" && "%JANUSX_AGY_NODE%" "%JANUSX_AGY_HELPER%" status'
        : 'ELECTRON_RUN_AS_NODE=1 "$JANUSX_AGY_NODE" "$JANUSX_AGY_HELPER" status'
      this.args.push('--settings', JSON.stringify({ statusLine: { ...line, type: 'command', command: cmd } }))
    }
    const server = this.server = createServer(socket => {
      this.peers.add(socket)
      let buffer = ''
      socket.setEncoding('utf8')
      socket.on('error', () => socket.destroy())
      socket.on('close', () => {
        this.peers.delete(socket)
        if (this.socket !== socket) return
        this.socket = undefined
        this.rejectAll('Antigravity terminal disconnected')
        if (!this.nativeExited) this.lost('Antigravity terminal disconnected')
      })
      socket.on('data', part => {
        buffer += part
        if (buffer.length > 1_500_000) { socket.destroy(); return }
        for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
          const row = buffer.slice(0, end); buffer = buffer.slice(end + 1)
          try {
            const frame = object(JSON.parse(row))
            if (frame.token !== this.token) { socket.destroy(); return }
            if (frame.type === 'ready' && !this.socket) { this.socket = socket; this.ready() }
            else if (socket === this.socket && frame.type === 'nativeExit') { this.nativeExited = true; this.status(frame) }
            else if (socket === this.socket && frame.type === 'ack' && typeof frame.id === 'string') {
              const entry = this.waiters.get(frame.id)
              if (entry) { this.waiters.delete(frame.id); clearTimeout(entry.timer); if (frame.error) entry.reject(new Error(String(frame.error))); else entry.resolve() }
            } else if ((frame.type === 'status' || frame.type === 'hook') && this.generation && frame.generation === this.generation) this.status(frame)
          } catch { socket.destroy(); return }
        }
      })
    })
    await new Promise<void>((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', () => { server.off('error', fail); ok() }) })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Antigravity bridge unavailable')
    await writeFile(helperPath, helper, { mode: 0o600 })
    await writeFile(join(this.dir, 'launch.json'), JSON.stringify({ command: options.command, cwd: options.cwd,
      windows: localPlatform() === 'win32', originalCommand: typeof line.command === 'string' ? line.command : undefined, token: this.token, port: address.port }), { mode: 0o600 })
    return { command: process.execPath, args: [helperPath], env: { ELECTRON_RUN_AS_NODE: '1', JANUSX_AGY_NODE: process.execPath, JANUSX_AGY_HELPER: helperPath } }
  }
  private rejectAll(reason: string) {
    for (const entry of this.waiters.values()) { clearTimeout(entry.timer); entry.reject(new Error(reason)) }
    this.waiters.clear()
  }
  private send(type: 'start' | 'stop', args?: string[]): Promise<void> {
    if (!this.socket) return Promise.reject(new Error('Antigravity PTY is starting'))
    const socket = this.socket, id = randomUUID()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiters.delete(id); reject(new Error('Native Antigravity process did not confirm ' + type)) }, 12_000)
      this.waiters.set(id, { resolve, reject, timer })
      socket.write(JSON.stringify({ id, type, args, generation: this.generation }) + '\n')
    })
  }
  start(id?: string): Promise<void> {
    const args = [...this.args]
    for (const flag of ['--conversation', '--resume', '-r']) {
      let i: number
      while ((i = args.indexOf(flag)) !== -1) args.splice(i, 2)
    }
    if (id) args.push('--conversation', id)
    this.nativeExited = false; this.generation = randomUUID()
    return this.send('start', args)
  }
  async stop(): Promise<void> { await this.send('stop'); this.generation = undefined }
  async dispose(): Promise<void> {
    this.socket = undefined
    for (const peer of this.peers) peer.destroy()
    this.rejectAll('Antigravity session closed')
    this.server?.close()
    if (this.dir) await rm(this.dir, { recursive: true, force: true })
  }
}
