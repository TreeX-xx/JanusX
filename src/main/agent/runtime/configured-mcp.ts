import { connectConfiguredMcp, type McpToolManager } from '@janus-agent/node-hosts'
import { assertApplicationRunning } from '../../shutdown/quit-state'
import { workspaceAgentRuntime } from './shell-runtime'
import { mcpCatalog } from './mcp-catalog'
import { projectAllowsServer } from '../../local-integrations/project-policy'

// Note: configured servers belong to the shared tool registry, not a particular window.
// weave:workbench-long-session
let connection: Promise<McpToolManager> | undefined

function connect(previous?: McpToolManager) {
  const start = async () => {
    // The desktop's official.weave plugin owns workspace binding and project access.
    // A shared CLI stdio entry must not expose a second copy through the registry.
    const manager = await connectConfiguredMcp(workspaceAgentRuntime.registry, undefined, {
      defer: true, catalogCache: mcpCatalog, reserveWeave: true,
    })
    manager.allowServer = projectAllowsServer
    return manager
  }
  const ready = (previous ? previous.close().then(start) : start()).catch(error => {
    if (connection === ready) connection = undefined
    throw error
  })
  connection = ready
  return ready
}

export async function ensureAgentMcp(signal?: AbortSignal, allowlist?: string[], projects?: string[]): Promise<void> {
  assertApplicationRunning()
  signal?.throwIfAborted()
  const current = connection
  const ready = current ? current.then(async manager => {
    const changed = manager.isCurrent && !await manager.isCurrent()
    if (connection !== current) {
      if (!connection) throw new Error('MCP manager closed')
      return connection
    }
    return changed ? connect(manager) : manager
  }) : connect()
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
  signal?.throwIfAborted()
  if (allowlist?.some(name => /^mcp[._-]/i.test(name))) await (await ready).prepareAllowlist(allowlist, signal, projects)
  assertApplicationRunning()
}

export async function closeAgentMcp(): Promise<void> {
  const pending = connection
  connection = undefined
  await (await pending)?.close()
}
