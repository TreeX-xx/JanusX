import { connectConfiguredMcp, type McpToolManager } from '@janus-agent/node-hosts'
import { assertApplicationRunning } from '../../shutdown/quit-state'
import { workspaceAgentRuntime } from './shell-runtime'

// Note: configured servers belong to the shared tool registry, not a particular window.
// .agents/notes/workbench/long-session-performance.md
let connection: Promise<McpToolManager> | undefined

export async function ensureAgentMcp(signal?: AbortSignal, allowlist?: string[]): Promise<void> {
  assertApplicationRunning()
  signal?.throwIfAborted()
  const ready = connection ??= connectConfiguredMcp(workspaceAgentRuntime.registry, undefined, { defer: true }).catch(error => {
    connection = undefined
    throw error
  })
  if (signal) {
    // Cancelling one conversation releases its turn while other callers keep connecting.
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      ready.then(() => resolve(), reject).finally(() => signal.removeEventListener('abort', abort))
    })
  } else {
    await ready
  }
  if (allowlist?.some(name => /^mcp[._-]/i.test(name))) await (await ready).prepareAllowlist(allowlist, signal)
  assertApplicationRunning()
}

export async function closeAgentMcp(): Promise<void> {
  const pending = connection
  connection = undefined
  await (await pending)?.close()
}
