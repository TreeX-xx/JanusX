import { app } from 'electron'
import { join } from 'node:path'
import type { McpLaunch } from './session-mcp'

/** The entry resolves the signed, currently enabled package each time a client connects. */
export function stablePluginMcp(pluginId: string, command: string): McpLaunch {
  const main = app.isPackaged ? join(app.getAppPath(), 'out', 'main') : join(process.env.JANUSX_DEV_BUILD_ROOT ?? join(app.getAppPath(), 'out'), 'main')
  return { command: app.isPackaged ? process.execPath : 'node', args: [join(main, 'plugin-mcp.js'), pluginId, command],
    env: { ...(app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {}), JANUSX_PLUGIN_HOME: join(app.getPath('userData'), 'janusx', 'plugins') } }
}
