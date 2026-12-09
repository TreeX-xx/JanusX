// Note: .agents/notes/planning/workflowx-plugin.md
export type McpLaunch = { command: string; args: string[]; env: Record<string, string> }
type Resolver = (workspaceId: string) => Promise<McpLaunch | undefined>
let resolveWorkflow: Resolver = async () => undefined
export function configureWorkflowMcp(resolver: Resolver) { resolveWorkflow = resolver }
export function workflowMcp(workspaceId: string | undefined) {
  return workspaceId ? resolveWorkflow(workspaceId) : Promise.resolve(undefined)
}

/** Argument arrays go straight to the CLI. Replace the named server as a unit on Codex. */
export function workflowCliArgs(engine: string, launch: McpLaunch): string[] {
  if (engine === 'claude') return ['--mcp-config', JSON.stringify({ mcpServers: { workflowx: launch } })]
  if (engine !== 'codex') return []
  const toml = (value: string) => JSON.stringify(value).replace(/\u007f/g, '\\u007f')
  const env = Object.entries(launch.env).map(([key, value]) => toml(key) + ' = ' + toml(value)).join(', ')
  return ['-c', 'mcp_servers.workflowx={command = ' + toml(launch.command) + ', args = [' + launch.args.map(toml).join(', ')
    + '], env = {' + env + '}, enabled = true, required = true}']
}
