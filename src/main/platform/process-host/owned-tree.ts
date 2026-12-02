// Note: .agents/notes/desktop/application-shutdown.md
import type { ChildProcess } from 'node:child_process'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { captureAndStopWindowsProcessTree, terminateWindowsProcessTree, type WindowsProcessTree } from '@janus-agent/janus-agent/superagent/native/windows-process-tree'
let logShutdown: (event: string, fields: Record<string, string | number | boolean | undefined>) => void = () => {}
export function configureProcessTreeDiagnostics(log: typeof logShutdown): void { logShutdown = log }

export type OwnedProcess = Pick<ChildProcess, 'pid'> & Partial<Pick<ChildProcess, 'exitCode' | 'signalCode'>>
interface StopOptions { processGroup?: boolean; graceMs?: number }
interface StopRecord { target: OwnedProcess; options: StopOptions; tree?: WindowsProcessTree; flight?: Promise<void> }
const records = new WeakMap<OwnedProcess, StopRecord>()
const pending = new Set<StopRecord>()
const platform = process.platform
const execute = promisify(execFile)
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

async function alive(pid: number): Promise<boolean> {
  try { process.kill(pid, 0); return true }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return false
    if (code === 'EPERM' && platform === 'darwin') {
      // Darwin may deny a probe while the last process is being reaped.
      // Verify a positive PID or process group before reporting a permission failure.
      await pause(40)
      const { stdout } = await execute('ps', ['-axo', 'pid=,pgid=,stat='], { timeout: 1000 })
      const live = stdout.trim().split('\n').some(line => {
        const [member, group, status] = line.trim().split(/\s+/)
        return Number(pid > 0 ? member : group) === Math.abs(pid) && !status.startsWith('Z')
      })
      if (!live) return false
    }
    throw error
  }
}
async function waitGone(pid: number, ms: number): Promise<boolean> {
  const until = Date.now() + ms
  while (await alive(pid)) { if (Date.now() >= until) return false; await pause(25) }
  return true
}

async function stop(record: StopRecord): Promise<void> {
  const { target, options } = record, pid = target.pid
  if (!pid) return
  logShutdown('process-stop', { targetPid: pid, platform })
  if (platform === 'win32') {
    // Capture while the parent is still available. Termination checks native
    // creation times and handles, including descendants, instead of a bare PID.
    if (!record.tree) {
      if (target.exitCode != null || target.signalCode != null) return
      const result = await captureAndStopWindowsProcessTree(pid)
      record.tree = result.tree
      if (result.active.length || result.failures.length) throw new Error(`Owned process exit unconfirmed: ${result.failures.join('; ')}; active=${result.active.join(',')}`)
    } else await terminateWindowsProcessTree(record.tree)
  } else {
    let signalPid = pid
    if (options.processGroup) {
      // PTY children normally lead a session; verify rather than signalling an
      // inherited group that may also contain the user's unrelated processes.
      const { stdout } = await execute('ps', ['-o', 'pgid=', '-p', String(pid)], { timeout: 1000 }).catch(async error => {
        if (!await alive(pid)) return { stdout: '' }
        throw error
      })
      if (Number(stdout.trim()) === pid) signalPid = -pid
    }
    const signal = async (name: NodeJS.Signals) => {
      try { process.kill(signalPid, name) }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        if (code !== 'ESRCH' && !(code === 'EPERM' && !await alive(signalPid))) throw error
      }
    }
    if (await alive(signalPid)) {
      await signal('SIGTERM')
      if (!await waitGone(signalPid, options.graceMs ?? 1000)) {
        await signal('SIGKILL')
        if (!await waitGone(signalPid, 2000)) throw new Error(`Owned process exit unconfirmed: ${pid}`)
      }
    }
  }
  logShutdown('process-stopped', { targetPid: pid, treeSize: record.tree?.length })
}

export function stopProcessTree(target: OwnedProcess, options: StopOptions = {}): Promise<void> {
  let record = records.get(target)
  if (!record) { record = { target, options }; records.set(target, record) }
  if (record.flight) return record.flight
  const current = record
  pending.add(current)
  current.flight = stop(current).then(() => { pending.delete(current) }).catch(error => {
    current.flight = undefined
    logShutdown('process-unconfirmed', { targetPid: target.pid, errorType: error instanceof Error ? error.name : 'UnknownError' })
    throw error
  })
  return current.flight
}

/** Retry failed owned identities; an in-flight native stop already uses force. */
export async function retryPendingProcessStops(): Promise<void> {
  const results = await Promise.allSettled([...pending].map(record => stopProcessTree(record.target, record.options)))
  const failures = results.filter(result => result.status === 'rejected')
  if (failures.length) throw new AggregateError(failures.map(result => result.reason), 'Owned processes remain unconfirmed')
}
