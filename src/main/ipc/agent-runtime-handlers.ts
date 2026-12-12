import { parseRunWorktreeId } from '../../shared/run-config-target'
import type { BrowserWindow, IpcMain } from 'electron'
import { AGENT_RUNTIME_CHANNELS, type ApprovalResult, type CreateAgentSessionInput, type ExecuteToolInput, type AgentApprovalMode } from '../../shared/ipc/agent-runtime'
import { configService } from '../config/service'
import { workspaceAgentRuntime } from '../agent/runtime/shell-runtime'
import { registerWorkspaceTools } from '@janus-agent/agent-core'
import { registerNoteTools } from '@janus-agent/node-hosts'
import { ensureAgentMcp } from '../agent/runtime/configured-mcp'
import { registerProjectTools } from '../agent/runtime/tools/project-tools'
import { registerGitTools } from '../agent/runtime/tools/git-tools'
import { registerCommandTools } from '../agent/runtime/tools/command-tools'
import { registerPluginTools, type PluginAgentPort } from '../agent/runtime/tools/plugin-tools'
import { harnessNoteService } from '../harness/service'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'

let registered = false
let getMainWindow: () => BrowserWindow | null = () => null

export function registerAgentRuntimeHandlers(windowGetter: () => BrowserWindow | null, ipcMain: IpcMain, resolveWorkspaceRoot?: ResolveWorkspaceRoot, getPluginPort: () => PluginAgentPort | undefined = () => undefined): void {
  getMainWindow = windowGetter
  // Office guard resolves `undefined` for unknown workspaces; the core port
  // uses `null` for the same case (fail-closed on both sides).
  if (resolveWorkspaceRoot) workspaceAgentRuntime.setWorkspaceResolver(async id => {
    const target = parseRunWorktreeId(id)
    if (!target) return (await resolveWorkspaceRoot(id)) ?? null
    const root = await resolveWorkspaceRoot(target.workspaceId)
    if (!root) return null
    const { listWorktrees } = await import('../git/worktrees')
    const trees = await listWorktrees(target.workspaceId, root)
    return trees.find(tree => !tree.isMain && !tree.prunable && tree.path === target.path)?.path ?? null
  })
  if (registered) return
  registerWorkspaceTools(workspaceAgentRuntime.registry)
  registerNoteTools(workspaceAgentRuntime.registry, harnessNoteService)
  // Note: optional domain tools arrive through configured MCP or plugin capabilities — see .agents/notes/blueprint/blueprint-official-plugin.md
  registerProjectTools(workspaceAgentRuntime.registry)
  registerGitTools(workspaceAgentRuntime.registry)
  registerCommandTools(workspaceAgentRuntime.registry)
  registerPluginTools(workspaceAgentRuntime.registry, getPluginPort)
  registered = true
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.createSession, async (event, input: CreateAgentSessionInput) => {
    await ensureAgentMcp()
    return workspaceAgentRuntime.createSession({ ...input, approvalMode: input.approvalMode ?? await configService.getAgentApprovalMode(), safeCompileAutoAllow: input.safeCompileAutoAllow ?? await configService.getSafeCompileAutoAllow() }, `renderer:${event.sender.id}`)
  })
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.executeTool, (event, input: ExecuteToolInput) => workspaceAgentRuntime.executeTool(input, `renderer:${event.sender.id}`))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.cancelSession, (_event, sessionId: string) => workspaceAgentRuntime.cancelSession(sessionId))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.resolveApproval, (event, input: ApprovalResult) => workspaceAgentRuntime.resolveApproval(input, `renderer:${event.sender.id}`))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.getSession, (_event, sessionId: string) => workspaceAgentRuntime.getSession(sessionId))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.setApprovalMode, (event, input: { sessionId: string; mode: AgentApprovalMode }) => workspaceAgentRuntime.setApprovalMode(input.sessionId, input.mode, `renderer:${event.sender.id}`))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.queryPolicyAudit, (_event, query) => workspaceAgentRuntime.queryPolicyAudit(query))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.executeFunctionCall, (event, input: ExecuteToolInput) => workspaceAgentRuntime.executeFunctionCall(input, `renderer:${event.sender.id}`))
  ipcMain.handle(AGENT_RUNTIME_CHANNELS.executePlannerStep, (event, input: ExecuteToolInput) => workspaceAgentRuntime.executePlannerStep(input, `renderer:${event.sender.id}`))
  workspaceAgentRuntime.onEvent((event) => {
    const mainWindow = getMainWindow()
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) mainWindow.webContents.send(AGENT_RUNTIME_CHANNELS.event, event)
  })
}
