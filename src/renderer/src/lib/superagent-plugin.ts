import { hasPluginProjectAccess } from '../../../shared/plugin-project-access'
import { workspaceOptionLabel } from '../../../shared/workspace-sidebar'
import type { PluginHostSnapshot } from '../../../shared/ipc/plugins'
import { useMemo } from 'react'
import { useWorkspaceStore } from '@/stores/workspace'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { getPaneContentById, type WorkspacePaneNode } from './workspace-pane'

function enabled(snapshot: Pick<PluginHostSnapshot, 'plugins'>, workspaceId: string | null) {
  return snapshot.plugins.some(plugin =>
    plugin.manifest.id === 'official.superagent' && plugin.source.kind === 'official' && plugin.enabled
    && (!workspaceId || hasPluginProjectAccess(plugin, workspaceId))
    && (['ready', 'loading', 'active'].includes(plugin.state) || (plugin.state === 'error' && plugin.error === 'VIEW_LOAD_FAILED')),
  )
}

export function isSuperAgentEnabled(workspaceId: string | null = null) {
  return enabled(usePluginSnapshot.getState(), workspaceId)
}

export function useSuperAgentEnabled() {
  return usePluginSnapshot(snapshot => enabled(snapshot, null))
}

export function useSuperAgentWorkspaces() {
  const workspaces = useWorkspaceStore(state => state.workspaces)
  const plugins = usePluginSnapshot(state => state.plugins)
  return useMemo(() => {
    const allowed = workspaces.filter(item => enabled({ plugins }, item.id))
    return allowed.map(item => ({ ...item, label: workspaceOptionLabel(item, allowed) }))
  }, [workspaces, plugins])
}

/** Keep project reads stable when navigation, sidebar order or display names change. */
export function useSuperAgentWorkspaceIds(workspaces: readonly { id: string }[]) {
  const membership = JSON.stringify(workspaces.map(row => row.id).sort())
  return useMemo<string[]>(() => JSON.parse(membership), [membership])
}

const hasSuperAgentTab = (tree: WorkspacePaneNode | null) => getPaneContentById(tree, 'superagent')?.type === 'superagent'

// Note: .agents/notes/workbench/island/island-hifi-optimized-alignment.md — the SuperAgent tab is independent of Island Chat.
export function hasOpenSuperAgent() {
  return isSuperAgentEnabled() && hasSuperAgentTab(useGlobalToolsStore.getState().paneTree)
}

export function useHasOpenSuperAgent() {
  const enabled = useSuperAgentEnabled()
  const tabOpen = useGlobalToolsStore(state => hasSuperAgentTab(state.paneTree))
  return enabled && tabOpen
}
