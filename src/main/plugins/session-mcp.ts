// Note: .agents/notes/planning/workflowx-plugin.md
export type McpLaunch = { command: string; args: string[]; env: Record<string, string> }
export const workflowReadTools = ['workflowx_read', 'workflowx_note_list', 'workflowx_note_read', 'workflowx_note_context']
export const workflowTools = [...workflowReadTools, 'workflowx_note_init', 'workflowx_note_write']
export function projectWorkflowLaunch(launch: McpLaunch, root: string, options: { worker?: boolean; readOnly?: boolean } = {}): McpLaunch {
  return { ...launch, env: { ...launch.env, WORKFLOWX_WORKSPACE_ROOT: root,
    ...(options.worker ? { WORKFLOWX_NOTE_ROLE: 'worker' } : {}),
    ...(options.readOnly ? { WORKFLOWX_NOTE_ACCESS: 'read-only' } : {}) } }
}
type Resolver = (workspaceId: string) => Promise<McpLaunch | undefined>
let resolveWorkflow: Resolver = async () => undefined
export function configureWorkflowMcp(resolver: Resolver) { resolveWorkflow = resolver }
export function workflowMcp(workspaceId: string | undefined) {
  return workspaceId ? resolveWorkflow(workspaceId) : Promise.resolve(undefined)
}

export function freeWorkflowMcpName(occupied: ReadonlySet<string>) {
  if (!occupied.has('workflowx')) return 'workflowx'
  let name = 'janusx_workflowx'
  for (let n = 2; occupied.has(name); n++) name = 'janusx_workflowx_' + n
  return name
}

/** Pass argument arrays straight to the CLI. Codex merges tables, so its caller supplies a free name. */
export function workflowCliArgs(engine: string, launch: McpLaunch, name = 'workflowx'): string[] {
  if (engine === 'claude') return ['--mcp-config', JSON.stringify({ mcpServers: { [name]: launch } })]
  if (engine !== 'codex') return []
  const toml = (value: string) => JSON.stringify(value).replace(/\u007f/g, '\\u007f')
  const env = Object.entries(launch.env).map(([key, value]) => toml(key) + ' = ' + toml(value)).join(', ')
  return ['-c', 'mcp_servers.' + name + '={command = ' + toml(launch.command) + ', args = [' + launch.args.map(toml).join(', ')
    + '], env = {' + env + '}, enabled = true, required = true}']
}
