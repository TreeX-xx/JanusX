import type { ManagedWorkerStart } from './workers'
import { freeWorkflowMcpName, projectWorkflowLaunch, workflowReadTools, workflowTools, type McpLaunch } from '../../plugins/session-mcp'

export type WorkflowWorkerStart = ManagedWorkerStart & { workflowMcp?: McpLaunch }
// Note: .agents/notes/planning/workflowx-plugin.md
export function workflowWorkerStart(options: ManagedWorkerStart, launch: McpLaunch, selected?: (name: string, tools: string[]) => void): WorkflowWorkerStart {
  if (options.worker?.backend === 'claude') return { ...options, workflowMcp: projectWorkflowLaunch(launch, options.cwd, { worker: true }) }
  return { ...options, configure: async config => {
    const restricted = await options.configure(config)
    const name = freeWorkflowMcpName(new Set(Object.keys(restricted.config.mcp_servers)))
    const scoped = projectWorkflowLaunch(launch, options.cwd, { worker: true, readOnly: restricted.sandbox === 'read-only' })
    const allowed = scoped.env.WORKFLOWX_NOTE_ACCESS === 'read-only' ? workflowReadTools : workflowTools
    selected?.(name, allowed)
    const instruction = 'WorkflowX is enabled for this assignment. Use the engineering rules and Note tools from the ' + name
      + ' MCP in this checkout. Clear engineering work defaults to xdo. Follow any explicit user mode, opt-out or analysis-only request.'
    return { ...restricted, developerInstructions: [restricted.developerInstructions, instruction].filter(Boolean).join('\n\n'),
      config: { ...restricted.config, mcp_servers: { ...restricted.config.mcp_servers,
      [name]: { ...scoped, enabled: true, required: true, enabled_tools: allowed, default_tools_approval_mode: 'prompt',
        tools: Object.fromEntries(workflowReadTools.map(tool => [tool, { approval_mode: 'approve' }])) },
    } } }
  } }
}
