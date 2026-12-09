import type { ManagedWorkerStart } from './workers'
import { freeWorkflowMcpName, type McpLaunch } from '../../plugins/session-mcp'

export type WorkflowWorkerStart = ManagedWorkerStart & { workflowMcp?: McpLaunch }
// Note: .agents/notes/planning/workflowx-plugin.md
export function workflowWorkerStart(options: ManagedWorkerStart, launch: McpLaunch, selected?: (name: string) => void): WorkflowWorkerStart {
  if (options.worker?.backend === 'claude') return { ...options, workflowMcp: launch }
  return { ...options, configure: async config => {
    const restricted = await options.configure(config)
    const name = freeWorkflowMcpName(new Set(Object.keys(restricted.config.mcp_servers)))
    selected?.(name)
    return { ...restricted, config: { ...restricted.config, mcp_servers: { ...restricted.config.mcp_servers,
      [name]: { ...launch, enabled: true, required: true, enabled_tools: ['workflowx_read'], default_tools_approval_mode: 'prompt',
        tools: { workflowx_read: { approval_mode: 'approve' } } },
    } } }
  } }
}
