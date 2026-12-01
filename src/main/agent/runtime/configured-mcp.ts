import { connectConfiguredMcp, type McpToolManager } from '@janus-agent/node-hosts'
import { assertApplicationRunning } from '../../shutdown/quit-state'
import { workspaceAgentRuntime } from './shell-runtime'

// Note: configured servers belong to the shared tool registry, not a particular window.
// .agents/notes/workbench/long-session-performance.md
let connection: Promise<McpToolManager> | undefined

export async function ensureAgentMcp(signal?: AbortSignal): Promise<void> {
  assertApplicationRunning()
  signal?.throwIfAborted()
  const ready = connection ??= connectConfiguredMcp(workspaceAgentRuntime.registry).catch(error => {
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
  assertApplicationRunning()
}

export async function closeAgentMcp(): Promise<void> {
  await (await connection)?.close()
}
