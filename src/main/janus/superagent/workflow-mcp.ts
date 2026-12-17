import type { ManagedWorkerStart } from './workers'
import { freeWorkflowMcpName, projectWorkflowLaunch, workflowReadTools, type McpLaunch } from '../../plugins/session-mcp'

export type WorkflowWorkerStart = ManagedWorkerStart & { workflowMcp?: McpLaunch }
// Note: .agents/notes/plugins/workflowx-plugin.md
export function workflowWorkerStart(options: ManagedWorkerStart, launch: McpLaunch, selected?: (name: string, tools: string[]) => void): WorkflowWorkerStart {
  if (options.worker?.backend === 'claude') return { ...options, workflowMcp: projectWorkflowLaunch(launch, options.cwd, { worker: true }) }
  return { ...options, configure: async config => {
    const restricted = await options.configure(config)
    const name = freeWorkflowMcpName(new Set(Object.keys(restricted.config.mcp_servers)))
    const scoped = projectWorkflowLaunch(launch, options.cwd, { worker: true, readOnly: restricted.sandbox === 'read-only' })
    const allowed = workflowReadTools
    selected?.(name, allowed)
    const instruction = 'Use the engineering rules and read-only project knowledge from the ' + name
      + ' MCP in this checkout. Report findings to the main agent. Respect the user’s scope and opt-out.'
    return { ...restricted, developerInstructions: [restricted.developerInstructions, instruction].filter(Boolean).join('\n\n'),
      config: { ...restricted.config, mcp_servers: { ...restricted.config.mcp_servers,
      [name]: { ...scoped, enabled: true, required: true, enabled_tools: allowed, default_tools_approval_mode: 'prompt',
        tools: Object.fromEntries(workflowReadTools.map(tool => [tool, { approval_mode: 'approve' }])) },
    } } }
  } }
}
