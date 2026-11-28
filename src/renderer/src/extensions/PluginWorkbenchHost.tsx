// Note: .agents/notes/workbench/plugin-contract-v1.md — one isolated root; underlying panes remain in place.
import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useI18n } from '@/i18n/useI18n'
import { useBrowserOcclusionStore } from '@/stores/browser-occlusion'
import { useExtensionViews } from './react'
import { ExtensionViewHost } from './ExtensionViewHost'
import { useIslandStore } from '@/stores/island'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { parkWorkspaceBlueprint, useParkedBlueprint, WORKSPACE_BLUEPRINT } from './workspace-blueprint'
import './plugin-workbench.css'

export function PluginWorkbenchHost() {
  const { t } = useI18n('plugins')
  const active = useAppStore(s => s.activeWorkbench)
  const covered = useBrowserOcclusionStore(s => s.count > 0)
  const islandExpanded = useIslandStore(s => s.stage !== 'collapsed')
  const views = useExtensionViews()
  const projectId = useWorkspaceStore(s => s.activeWorkspaceId)
  const workspaces = useWorkspaceStore(s => s.workspaces)
  const workspace = workspaces.find(w => w.id === projectId)
  const activePath = useWorktreeStore(s => projectId ? s.activePaths[projectId] ?? workspace?.path ?? null : null)
  const { project: parkedProject, path: parkedPath } = useParkedBlueprint()
  const page = useWorkbenchNavigation(s => s.page)
  const parked = !active && projectId !== null && projectId === parkedProject
  const path = parked ? parkedPath : activePath
  const view = views.find(v => v.id === (parked ? WORKSPACE_BLUEPRINT : active) && v.location === 'workbench')
  const inWorkspace = view?.id === WORKSPACE_BLUEPRINT
  const scope = view?.scope === 'project' ? JSON.stringify([projectId, path]) : 'application'
  const entered = useRef<{ id: string; scope: string; projectId: string | null; opener: Element | null } | null>(null)
  const returnButton = useRef<HTMLButtonElement>(null)
  const viewId = view?.id
  useLayoutEffect(() => {
    if (active === WORKSPACE_BLUEPRINT && page !== 'workspace') parkWorkspaceBlueprint()
    else if (parkedProject && (active || parkedProject !== projectId || !view)) useParkedBlueprint.setState({ project: null, path: null })
  }, [active, page, parkedProject, projectId, view])
  useLayoutEffect(() => {
    if (!active?.startsWith('extension:')) { entered.current = null; return }
    const previous = entered.current
    if (!view || (view.scope === 'project' && !projectId) || (previous?.id === active && previous.scope !== scope
      && !view.rebindContext && (view.frame !== 'plugin' || previous.projectId !== projectId))) {
      useAppStore.getState().closePluginWorkbench()
      return
    }
    entered.current = { id: active, scope, projectId, opener: previous?.id === active ? previous.opener : document.activeElement }
  }, [active, view, projectId, scope])
  useLayoutEffect(() => {
    if (!viewId) return
    const opener = entered.current?.opener
    returnButton.current?.focus({ preventScroll: true })
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }) }
  }, [viewId])
  if (!view || (!active?.startsWith('extension:') && !parked)) return null
  const container = inWorkspace ? document.querySelector('.workbench-grid') : document.body
  if (!container) return null
  return createPortal(<section data-plugin-workbench={parked ? undefined : view.id} data-frame={view.frame} data-workspace-surface={inWorkspace || undefined}
    style={{ visibility: covered || islandExpanded || parked ? 'hidden' : undefined }} aria-hidden={parked || undefined}
    className={`plugin-workbench flex flex-col ${inWorkspace ? 'project-blueprint-surface' : 'fixed inset-0 z-[12000]'}`} aria-label={view.title}>
    {view.frame !== 'plugin' && <header className="plugin-workbench-topbar">
      <button ref={returnButton} type="button" className="plugin-workbench-close" aria-label={t('plugins:returnToWorkspace')} title={t('plugins:returnToWorkspace')} onClick={() => useAppStore.getState().closePluginWorkbench()}><span aria-hidden="true">×</span></button>
      {view.scope === 'project' && <select aria-label={t('plugins:switchProject')} value={projectId ?? ''}
        onChange={event => useWorkspaceStore.getState().setActiveWorkspace(event.target.value)}>
        {workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
      </select>}
      <span>{view.title}</span>
    </header>}
    <div className="flex-1 min-h-0"><ExtensionViewHost key={view.rebindContext ? view.id : scope} viewId={view.id} location="workbench" active={!parked} workspaceId={projectId} workspacePath={path} /></div>
  </section>, container)
}
