// Runs inside the desktop PTY, and as the short-lived native status-line callback.
// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { connect } from 'node:net'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import process from 'node:process'
import { URL } from 'node:url'

const settings = JSON.parse(readFileSync(new URL('./launch.json', import.meta.url), 'utf8'))
const send = (socket, body) => socket.write(JSON.stringify({ token: settings.token, ...body }) + '\n')
const socket = connect(settings.port, '127.0.0.1')
const mode = process.argv[2]

if (mode === 'status' || mode === 'hook') {
  const at = Date.now()
  let raw = ''
  process.stdin.setEncoding('utf8').on('data', part => { if (raw.length < 1024 * 1024) raw += part }).on('end', () => {
    let value
    try { value = JSON.parse(raw) } catch { socket.destroy(); return }
    socket.on('error', () => {})
    if (!socket.destroyed) {
      send(socket, { type: mode, name: process.argv[3], generation: process.env.JANUSX_AGY_GENERATION, at, value })
      socket.end()
    }
    if (mode === 'hook') return
    if (settings.originalCommand) {
      const env = { ...process.env }
      delete env.ELECTRON_RUN_AS_NODE
      let cmd = settings.originalCommand
      if (cmd.startsWith('~/')) cmd = homedir() + cmd.slice(1)
      const original = spawn(cmd, { shell: true, stdio: ['pipe', 'inherit', 'inherit'], env, windowsHide: true })
      original.on('error', () => { process.exitCode = 1 })
      original.on('exit', code => { process.exitCode = code ?? 1 })
      original.stdin.on('error', () => {}); original.stdin.end(raw)
    } else {
      const label = [value.model?.display_name, value.agent_state, value.conversation_title].filter(Boolean).join(' · ')
      if (label) process.stdout.write(label)
    }
  })
  socket.on('error', () => {})
} else {
  let child, stopId
  const exit = code => {
    if (child) child.kill()
    socket.destroy()
    process.exit(code)
  }
  socket.on('error', () => exit(1))
  socket.on('close', () => exit(0))
  socket.on('connect', () => send(socket, { type: 'ready' }))
  // The host intercepts the terminal input while ACP owns the conversation.
  // The native child inherits the PTY and its dimensions when control returns.
  createInterface({ input: socket }).on('line', line => {
    const frame = JSON.parse(line)
    if (frame.type === 'start' && !child) {
      const env = { ...process.env, JANUSX_AGY_GENERATION: frame.generation }
      delete env.ELECTRON_RUN_AS_NODE
      child = spawn(settings.command, frame.args, { stdio: 'inherit', env, cwd: settings.cwd, windowsHide: true })
      child.once('spawn', () => send(socket, { type: 'ack', id: frame.id }))
      child.once('error', error => { send(socket, { type: 'ack', id: frame.id, error: error.message }); child = undefined })
      child.once('exit', (code, signal) => {
        child = undefined
        if (!stopId) {
          const exitCode = code ?? (signal ? 1 : 0)
          socket.end(JSON.stringify({ token: settings.token, type: 'nativeExit', code: exitCode }) + '\n', () => exit(exitCode))
          return
        }
        send(socket, { type: 'ack', id: stopId }); stopId = undefined
      })
    } else if (frame.type === 'stop' && child && !stopId) {
      stopId = frame.id
      child.kill('SIGTERM')
    } else send(socket, { type: 'ack', id: frame.id, error: 'Antigravity terminal ownership changed' })
  })
  for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => exit(0))
  process.on('SIGWINCH', () => { if (child && !settings.windows) child.kill('SIGWINCH') })
}
