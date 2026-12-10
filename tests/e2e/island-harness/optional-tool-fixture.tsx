import { useState } from 'react'
import { connectPanelPort, usePanel } from '../../../plugins/shared/workbench-panel/client'
import { notify } from '../../../plugins/automations/src/state'
import { useHostedStore as useRepository } from '../../../plugins/repository/src/state'
import { WorktreeComposer } from '@/components/WorktreeDialogs'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useIslandStore } from '@/stores/island'
import { useHostedStore } from '@/stores/hosted'
import { useAutomationsStore } from '@/stores/automations'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import '@/extensions/optional-tool-panel.css'
import { hasOpenSuperAgent } from '@/lib/superagent-plugin'
import { extensionRegistry } from '@/extensions/registry'
import { automationAction, repositoryAction } from '@/extensions/optional-tool-actions'
import { AutomationIcon } from '@/components/ui/AutomationIcon'
import { RepositoryIcon } from '@/components/ui/RepositoryIcon'
import type { HostedIssue } from '../../../src/shared/ipc/hosted'
import type { OptionalTool } from '../../../src/shared/optional-tools'
import type { ComponentType } from 'react'

/** The browser fixtures use the same request/response port as the packaged Electron panels. */
export function installPanelFixture(tool: OptionalTool, Panel: ComponentType<{ active?: boolean }>) {
  const automation = tool === 'official.automations'
  const { port1, port2 } = new MessageChannel()
  let pinned: string | null = null
  let develop: (project: string, issue: HostedIssue) => void = () => {}
  connectPanelPort(port1, context => usePanel.setState(context), notify)
  port2.onmessage = async ({ data: { id, method, args } }) => {
    try {
      let value
      if (automation) value = await automationAction(method, args)
      else if (method === 'pin') pinned = args[0]
      else value = await repositoryAction(method, args, pinned ?? useWorkspaceStore.getState().activeWorkspaceId, develop)
      port2.postMessage({ id, value })
    } catch (cause) { port2.postMessage({ id, error: String(cause) }) }
  }
  const publish = () => {
    const { workspaces, activeWorkspaceId } = useWorkspaceStore.getState()
    const { activePaths, worktreesByWorkspace } = useWorktreeStore.getState()
    const { draft, draftSequence, focusedRun } = useAutomationsStore.getState()
    usePanel.setState({ projects: workspaces.map(row => ({ id: row.id, path: row.id, name: row.name,
      branch: worktreesByWorkspace[row.id]?.find(t => t.path === (activePaths[row.id] ?? row.path))?.branch ?? 'main',
      base: worktreesByWorkspace[row.id]?.find(t => t.isMain)?.branch ?? 'main' })),
      activeProjectId: activeWorkspaceId, active: true,
      automation: { draft, sequence: draftSequence, focus: focusedRun, linked: useIslandStore.getState().automationLocked, superAgent: hasOpenSuperAgent() } })
  }
  useWorkspaceStore.subscribe(publish); useWorktreeStore.subscribe(publish); useIslandStore.subscribe(publish); useAutomationsStore.subscribe(publish)
  useGlobalToolsStore.subscribe(publish); usePluginSnapshot.subscribe(publish)
  if (automation) {
    window.electron.automations?.onChanged(() => notify('changed', null))
    window.electron.automations?.onRemoved(id => notify('removed', id))
  } else {
    useHostedStore.subscribe((state, before) => { if (state.revision !== before.revision) useRepository.getState().authorized() })
  }
  publish()
  extensionRegistry.register({ id: tool, views: [{ id: 'panel', title: automation ? 'Automations' : 'Repository',
    location: automation ? 'workspace' : 'right', scope: automation ? 'application' : 'project',
    ...(automation ? { launcher: 'tool-menu' as const } : {}), icon: automation ? AutomationIcon : RepositoryIcon,
    component: ({ active }) => {
      const [issue, setIssue] = useState<{ project: string; issue: HostedIssue } | null>(null)
      develop = (project, issue) => setIssue({ project, issue })
      const workspace = useWorkspaceStore(state => state.workspaces.find(row => row.id === issue?.project))
      return <><Panel active={active} />{issue && workspace && <WorktreeComposer workspace={workspace} initialIssue={issue.issue} onClose={() => setIssue(null)} />}</>
    } }] })
}
