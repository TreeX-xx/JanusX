import { isOptionalTool, toolCapability, type OptionalTool } from '../../../shared/optional-tools'
import { AutomationIcon } from '@/components/ui/AutomationIcon'
import { RepositoryIcon } from '@/components/ui/RepositoryIcon'
import { hasPluginProjectAccess } from '../../../shared/plugin-project-access'
// Note: .agents/notes/workbench/plugin-contract-v1.md — trusted shells only; plugin code stays in isolated native pages.
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PluginHostEvent, PluginHostSnapshot, PluginManageRequest, PluginMount } from '../../../shared/ipc/plugins'
import type { ExtensionViewProps } from './types'
import { extensionRegistry } from './registry'
import { manifestContribution } from './manifest'
import { openExtensionView } from './workbench'
import { useWorkspaceStore } from '@/stores/workspace'
import { sameScopePath, useWorktreeStore } from '@/stores/worktree'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useRightToolStore } from '@/stores/right-tools'
import { getLeafPanes } from '@/lib/workspace-pane'
import { useThemeStore } from '@/stores/theme'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import i18n from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { useBrowserOcclusionStore } from '@/stores/browser-occlusion'
import { syncPluginThemes } from '../../../shared/theme/plugin-themes'
import { SEMANTIC_TOKENS } from '../../../shared/theme/tokens'
import { getThemeDefinition } from '../../../shared/theme/registry'
import { useAppStore } from '@/stores/app'
import { useIslandStore } from '@/stores/island'
import type { PluginDocument, PluginDraft } from '@janusx/plugin-sdk'
import { openPluginConfiguration, reviewPluginAuthorization } from './plugin-configuration-navigation'
import type { PluginConfigurationTarget } from './plugin-configuration-navigation'

import { usePluginSnapshot } from './plugin-snapshot'
export { usePluginSnapshot }
const ToolPanel = lazy(() => import('./OptionalToolPanel').then(module => ({ default: module.OptionalToolPanel })))
const mounted = new Map<string, { digest: string; unregister: () => void }>()
const pendingViews = new Map<OptionalTool, () => void>()
function MigrationView({ tool }: { tool: OptionalTool }) {
  const { t } = useI18n()
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState(false)
  const retry = async () => {
    setRetrying(true)
    setError(false)
    try { await pluginRequest({ type: 'catalogRefresh' }) } catch { setError(true) } finally { setRetrying(false) }
  }
  return <div className="p-4 text-sm" role="status">
    <p>{t(tool === 'official.automations' ? 'plugins:waitingAutomations' : 'plugins:waitingRepository')}</p>
    <button className="mt-2" disabled={retrying} onClick={() => void retry()}>{t('plugins:retryDownload')}</button>
    {error && <p role="alert">{t('plugins:catalogUnavailable')}</p>}
  </div>
}

let refreshSequence = 0
let started = false
export async function pluginRequest<T = unknown>(input: PluginManageRequest): Promise<T> {
  if (!window.electron.plugins) throw new Error('DESKTOP_REQUIRED')
  const result = await window.electron.plugins.request(input)
  if (!result.ok) throw new Error(result.code)
  return result.data as T
}
export async function refreshPlugins(): Promise<void> {
  const sequence = ++refreshSequence
  const next = await pluginRequest<PluginHostSnapshot>({ type: 'list' })
  if (sequence !== refreshSequence) return
  const sourceAllowed = (record: PluginHostSnapshot['plugins'][number]) => record.source.kind === 'official' || next.developmentMode
  syncPluginThemes(next.plugins.filter(record => record.enabled && sourceAllowed(record)
    && (['ready', 'loading', 'active'].includes(record.state) || record.state === 'error' && record.error === 'VIEW_LOAD_FAILED')).map(record => record.manifest))
  for (const [id, entry] of mounted) {
    const record = next.plugins.find(record => record.manifest.id === id)
    if (!record || !record.enabled || !sourceAllowed(record) || !['ready', 'loading', 'active', 'error'].includes(record.state)
      || (record.state === 'error' && record.error !== 'VIEW_LOAD_FAILED') || record.digest !== entry.digest) {
      entry.unregister(); mounted.delete(id)
    }
  }
  const waiting = (next.pendingToolMigration ?? []).filter(id => !next.plugins.some(record => record.manifest.id === id && record.enabled))
  for (const [id, unregister] of pendingViews) {
    if (!waiting.includes(id)) { unregister(); pendingViews.delete(id) }
  }
  for (const id of waiting) {
    if (pendingViews.has(id) || mounted.has(id)) continue
    const automation = id === 'official.automations'
    const titleKey = automation ? 'common:automations.title' : 'common:rightTool.tool.repository.title'
    const unregister = extensionRegistry.register({ id, views: [{ id: 'panel', title: i18n.t(titleKey),
      location: automation ? 'workspace' : 'right', scope: automation ? 'application' : 'project',
      ...(automation ? { launcher: 'tool-menu' as const } : {}), order: automation ? 6 : 2,
      icon: automation ? AutomationIcon : RepositoryIcon, component: () => <MigrationView tool={id} /> }] })
    const localize = () => extensionRegistry.setViewTitle(id, 'panel', 'open', i18n.t(titleKey))
    i18n.on('languageChanged', localize)
    pendingViews.set(id, () => { i18n.off('languageChanged', localize); unregister() })
  }
  for (const record of next.plugins) if (record.enabled && sourceAllowed(record) && ['ready', 'loading', 'active', 'error'].includes(record.state)
    && (record.state !== 'error' || record.error === 'VIEW_LOAD_FAILED') && !mounted.has(record.manifest.id)) {
    const id = record.manifest.id
    const definition = manifestContribution(record.manifest, view => props => <PluginViewShell {...props} pluginId={id} localViewId={view.id} />)
    let localize: (() => void) | undefined
    if (isOptionalTool(id) && record.source.kind === 'official' && record.manifest.capabilities.required.includes(toolCapability(id))) {
      const view = definition.views.find(item => item.id === 'panel')
      if (view) {
        const automation = id === 'official.automations'
        view.icon = automation ? AutomationIcon : RepositoryIcon
        if (automation) view.launcher = 'tool-menu'
        view.component = ({ active }) => <Suspense fallback={null}><ToolPanel tool={id} active={active} /></Suspense>
        localize = () => extensionRegistry.setViewTitle(id, 'panel', 'open', i18n.t(automation ? 'common:automations.title' : 'common:rightTool.tool.repository.title'))
      }
    }
    const unregister = extensionRegistry.register(definition)
    if (localize) { localize(); i18n.on('languageChanged', localize) }
    mounted.set(id, { digest: record.digest, unregister: () => { if (localize) i18n.off('languageChanged', localize); unregister() } })
  }
  usePluginSnapshot.setState(next, true)
  void syncPluginContext().catch(console.error)
}
function publicTheme() {
  const tokens: Record<string, string> = {}
  const style = getComputedStyle(document.documentElement)
  // The editor's content accent is a resolved user preference, alongside the theme palette.
  for (const token of [...SEMANTIC_TOKENS, 'conversation-emphasis']) {
    const value = style.getPropertyValue(`--${token}`).trim()
    if (value) tokens[`--${token}`] = value
  }
  const selected = getThemeDefinition(useThemeStore.getState().theme)
  const definition = useBrowserOcclusionStore.getState().count > 0 && selected.pluginBase ? getThemeDefinition(selected.pluginBase) : selected
  tokens['--theme-color-scheme'] = definition.base
  for (const [key, value] of Object.entries(definition.xterm)) tokens[`--terminal-${key}`] = value
  return { id: document.documentElement.dataset.pluginTheme || document.documentElement.dataset.theme || '', tokens }
}
export function syncPluginContext(): Promise<void> {
  const state = useWorkspaceStore.getState()
  const id = state.activeWorkspaceId
  const workspace = state.workspaces.find(workspace => workspace.id === id)
  const scopePath = id ? useWorktreeStore.getState().activePaths[id] ?? workspace?.path ?? null : null
  return pluginRequest({ type: 'context', projectId: id, scopePath, locale: i18n.language ?? 'en', theme: publicTheme() })
}
function openViews(): Array<{ id: string; instanceKey?: string }> {
  const trees = [useWorkspaceStore.getState().paneTree, useGlobalToolsStore.getState().paneTree]
  return [...trees.flatMap(tree => getLeafPanes(tree).flatMap(leaf => leaf.tabs.flatMap(tab => tab.type === 'extension' ? [{ id: tab.viewId, instanceKey: tab.instanceKey }] : []))),
    ...[...new Set([
    ...useRightToolStore.getState().openToolIds.filter(id => id.startsWith('extension:')),
    ...[useAppStore.getState().activeWorkbench].filter((id): id is `extension:${string}/${string}` => Boolean(id?.startsWith('extension:'))),
    ...(useIslandStore.getState().stage === 'expanded' && useIslandStore.getState().activePluginViewId ? [useIslandStore.getState().activePluginViewId!] : [])])].map(id => ({ id }))]
}
export function initializePluginRuntime(): void {
  if (started || !window.electron.plugins) return
  started = true
  const coverWindows = () => {
    void pluginRequest({ type: 'windowCover', covered: useBrowserOcclusionStore.getState().count > 0 }).catch(console.error)
    void syncPluginContext().catch(console.error)
  }
  useBrowserOcclusionStore.subscribe(coverWindows); coverWindows()
  window.addEventListener('janusx:plugin-window-open', event => {
    const id = (event as CustomEvent<string>).detail
    const view = extensionRegistry.getView(id)
    if (!view || view.location !== 'window') return
    const state = useWorkspaceStore.getState()
    const projectId = view.scope === 'project' ? state.activeWorkspaceId : null
    const path = projectId ? useWorktreeStore.getState().activePaths[projectId] ?? state.workspaces.find(item => item.id === projectId)?.path ?? null : null
    void syncPluginContext().then(() => pluginRequest({ type: 'windowOpen', id: view.extensionId, view: id.slice(id.lastIndexOf('/') + 1), projectId, scopePath: path }))
      .catch(cause => window.dispatchEvent(new CustomEvent('janusx:plugin-toast', { detail: { source: view.extensionId, message: cause.message } })))
  })
  window.electron.plugins.onChanged(() => {
    const opened = openViews().map(entry => ({ ...entry, digest: mounted.get(extensionRegistry.getView(entry.id)?.extensionId ?? '')?.digest }))
    void refreshPlugins().then(() => {
      for (const entry of opened) {
        const view = extensionRegistry.getView(entry.id)
        if (view && entry.digest !== mounted.get(view.extensionId)?.digest) openExtensionView(entry.id as `extension:${string}/${string}`, entry.instanceKey)
      }
    }).catch(console.error)
  })
  window.electron.plugins.onEvent(({ packet }: PluginHostEvent) => {
    if (!packet || typeof packet !== 'object' || Array.isArray(packet)) return
    if (packet.type === 'workbenchAction' && typeof packet.pluginId === 'string' && typeof packet.viewId === 'string') {
      const id = `extension:${packet.pluginId}/${packet.viewId}`
      const workspace = useWorkspaceStore.getState().workspaces.find(workspace => workspace.id === packet.currentProjectId)
      const activePath = workspace ? useWorktreeStore.getState().activePaths[workspace.id] ?? workspace.path : null
      if (useAppStore.getState().activeWorkbench !== id || packet.currentProjectId !== null
        && (useWorkspaceStore.getState().activeWorkspaceId !== packet.currentProjectId || typeof packet.root !== 'string' || !activePath || !sameScopePath(activePath, packet.root))) return
      if (packet.action === 'close') useAppStore.getState().closePluginWorkbench()
      if (packet.action === 'selectProject' && typeof packet.projectId === 'string'
        && useWorkspaceStore.getState().workspaces.some(workspace => workspace.id === packet.projectId)) useWorkspaceStore.getState().setActiveWorkspace(packet.projectId)
      if (packet.action === 'selectWorktree' && workspace && typeof packet.scopePath === 'string') {
        useWorktreeStore.getState().setActivePath(workspace.id, packet.scopePath)
      }
    }
    if (packet.type === 'openView' && typeof packet.pluginId === 'string' && typeof packet.viewId === 'string') openExtensionView(`extension:${packet.pluginId}/${packet.viewId}`, typeof packet.instanceKey === 'string' ? packet.instanceKey : undefined)
    if (packet.type === 'openConfiguration' && typeof packet.pluginId === 'string'
      && (packet.scope === 'application' || packet.scope === 'project')) openPluginConfiguration({ pluginId: packet.pluginId, scope: packet.scope })
    if (packet.type === 'configurationProposal' && typeof packet.pluginId === 'string' && packet.proposal && typeof packet.proposal === 'object'
      && (packet.scope === 'application' || packet.scope === 'project')) openPluginConfiguration({ pluginId: packet.pluginId, scope: packet.scope,
        proposal: packet.proposal as unknown as PluginConfigurationTarget['proposal'] })
    if (packet.type === 'toast' && typeof packet.pluginId === 'string' && typeof packet.message === 'string') {
      // A host-rendered text notification always retains the plugin's identity.
      window.dispatchEvent(new CustomEvent('janusx:plugin-toast', { detail: { source: packet.pluginId, message: packet.message } }))
    }
  })
  let contextKey = ''
  const sync = () => {
    const state = useWorkspaceStore.getState()
    const key = JSON.stringify([state.activeWorkspaceId, state.workspaces.find(workspace => workspace.id === state.activeWorkspaceId)?.path,
      useWorktreeStore.getState().activePaths, publicTheme(), i18n.language])
    if (key === contextKey) return
    contextKey = key
    void syncPluginContext().catch(console.error)
  }
  useWorkspaceStore.subscribe(sync); useWorktreeStore.subscribe(sync); useThemeStore.subscribe(() => requestAnimationFrame(sync)); i18n.on('languageChanged', sync)
  useConversationPreferences.subscribe((state, previous) => {
    if (state.emphasisColors !== previous.emphasisColors) requestAnimationFrame(sync)
  })
  sync()
  void refreshPlugins().catch(console.error)
}

export function PluginViewShell({ pluginId, localViewId, workspaceId, workspacePath, active, location, instanceKey, document: boundDocument, onFailure, onDocumentEdit, onDocumentDraft }: ExtensionViewProps & {
  pluginId: string; localViewId: string; document?: PluginDocument; onFailure?: (code: string) => void
  onDocumentEdit?: (baseText: string, text: string, version: string) => boolean
  onDocumentDraft?: (baseText: string, version: string, update?: { text: string; expectedRevision: number }) => PluginDraft | null
}) {
  const { t } = useI18n('plugins')
  const pluginSnapshot = usePluginSnapshot()
  const record = pluginSnapshot.plugins.find(record => record.manifest.id === pluginId)
  const projectGranted = Boolean(workspaceId && hasPluginProjectAccess(record, workspaceId))
  const body = useRef<HTMLDivElement>(null)
  // The settings dialog owns one cover lease; additional dialogs still cover its native page.
  const covered = useBrowserOcclusionStore(state => state.count > (location === 'settings' ? 1 : 0)
    || (location === 'workspace' && state.workspaceCount > 0))
  const dragging = useWorkspaceStore(state => state.tabDragInFlight)
  const workbench = useAppStore(state => state.activeWorkbench)
  const islandStage = useIslandStore(state => state.stage)
  const activeScope = useWorktreeStore(state => workspaceId ? state.activePaths[workspaceId] ?? workspacePath : null)
  const selectedProject = useWorkspaceStore(state => workspaceId ? state.activeWorkspaceId : null)
  const rebindContext = location === 'workbench' && record?.manifest.capabilities.required.includes('views.workbench.rebind')
  const mountScope = rebindContext && projectGranted ? 'retained' : JSON.stringify([workspaceId, selectedProject, activeScope])
  const selectedScope = useRef({ workspaceId, selectedProject, activeScope })
  selectedScope.current = { workspaceId, selectedProject, activeScope }
  const [mount, setMount] = useState<PluginMount | null>(null)
  // A previous worktree can report invalidation while its replacement is mounting.
  const currentInstance = useRef<string | null>(null)
  const [failure, setFailure] = useState('')
  const [retry, setRetry] = useState(0)
  const needsProjectGrant = Boolean(workspaceId && !projectGranted && (failure === 'PATH_NOT_GRANTED' || failure === 'CONTEXT_UNAVAILABLE'))
  const documentViewer = boundDocument?.viewer
  const documentPath = boundDocument?.path
  const visible = active && !covered && !dragging && !failure
    && (location === 'settings' ? true : location === 'workbench' ? workbench === `extension:${pluginId}/${localViewId}` && islandStage === 'collapsed'
      : location === 'island' ? (!workbench || workbench.startsWith('extension:')) && islandStage === 'expanded' : !workbench && islandStage === 'collapsed')
  useEffect(() => {
    const { workspaceId, selectedProject, activeScope } = selectedScope.current
    let cancelled = false
    let current: PluginMount | undefined
    setMount(null); setFailure('')
    if (workspaceId && selectedProject !== workspaceId) return
    void syncPluginContext().then(() => cancelled ? undefined : pluginRequest<PluginMount>({ type: 'mount', id: pluginId, view: localViewId, projectId: workspaceId, scopePath: activeScope,
      ...(instanceKey ? { instanceKey } : {}),
      ...(documentViewer && documentPath ? { document: { viewer: documentViewer, path: documentPath } } : {}) }))
      .then(result => {
        if (!result) return
        current = result
        if (cancelled) void pluginRequest({ type: 'close', instanceId: result.instanceId, binding: result.binding }).catch(() => {})
        else {
          currentInstance.current = result.instanceId
          setMount(result)
        }
      }).catch(cause => { if (!cancelled) setFailure(String(cause.message)) })
    return () => {
      cancelled = true
      currentInstance.current = null
      if (current) void pluginRequest({ type: 'close', instanceId: current.instanceId, binding: current.binding }).catch(() => {})
    }
  }, [pluginId, localViewId, mountScope, retry, documentViewer, documentPath, instanceKey, projectGranted])
  useEffect(() => { if (failure) onFailure?.(failure) }, [failure, onFailure])
  useEffect(() => {
    if (!mount) return
    void pluginRequest({ type: 'active', instanceId: mount.instanceId, binding: mount.binding, active: Boolean(visible) }).catch(() => {})
  }, [visible, mount])
  useEffect(() => {
    if (!mount || !window.electron.plugins) return
    return window.electron.plugins.onEvent(event => {
      if (event.instanceId !== mount.instanceId || event.instanceId !== currentInstance.current) return
      const packet = event.packet
      if (packet && typeof packet === 'object' && !Array.isArray(packet) && packet.event === 'scope'
        && packet.payload && typeof packet.payload === 'object' && !Array.isArray(packet.payload) && packet.payload.workspace) {
        const context = packet.payload.workspace as unknown as PluginMount['context']
        setMount(current => current ? { ...current, context } : current)
      }
      if (packet && typeof packet === 'object' && !Array.isArray(packet) && packet.type === 'documentDraft'
        && packet.path === documentPath && typeof packet.editId === 'string' && typeof packet.baseText === 'string' && typeof packet.version === 'string') {
        const update = typeof packet.text === 'string' && typeof packet.expectedRevision === 'number' ? { text: packet.text, expectedRevision: packet.expectedRevision } : undefined
        const draft = onDocumentDraft?.(packet.baseText, packet.version, update) ?? null
        void pluginRequest({ type: 'documentDraftResult', instanceId: mount.instanceId, binding: mount.binding, editId: packet.editId, draft }).catch(() => {})
      }
      if (packet && typeof packet === 'object' && !Array.isArray(packet) && packet.type === 'documentEdit'
        && packet.path === documentPath && typeof packet.editId === 'string' && typeof packet.baseText === 'string'
        && typeof packet.text === 'string' && typeof packet.version === 'string') {
        const applied = Boolean(onDocumentEdit?.(packet.baseText, packet.text, packet.version))
        void pluginRequest({ type: 'documentEditResult', instanceId: mount.instanceId, binding: mount.binding, editId: packet.editId, applied }).catch(() => {})
      }
      if (packet && typeof packet === 'object' && !Array.isArray(packet) && packet.event === 'invalidated') {
        if (packet.reason === 'reload') setRetry(value => value + 1)
        else setFailure('INSTANCE_CLOSED')
      }
    })
  }, [mount, documentPath, onDocumentEdit, onDocumentDraft])
  useLayoutEffect(() => {
    if (!mount || !body.current) return
    const element = body.current
    let animation = 0
    const hide = () => pluginRequest({ type: 'bounds', instanceId: mount.instanceId, binding: mount.binding, bounds: { x: 0, y: 0, width: 0, height: 0 } }).catch(() => {})
    const update = () => {
      cancelAnimationFrame(animation)
      animation = requestAnimationFrame(() => {
        const rect = element.getBoundingClientRect()
        const bounds = visible ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height } : { x: 0, y: 0, width: 0, height: 0 }
        void pluginRequest({ type: 'bounds', instanceId: mount.instanceId, binding: mount.binding, bounds }).catch(() => {})
      })
    }
    if (!visible) void hide()
    const observer = new ResizeObserver(update); observer.observe(element)
    // Moving a floating panel changes the native view's origin without resizing it.
    const floatingHost = visible ? element.closest('#right-tool-panel') : null
    const positionObserver = floatingHost ? new MutationObserver(update) : null
    if (floatingHost) positionObserver?.observe(floatingHost, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', update); window.addEventListener('scroll', update, true); document.addEventListener('transitionend', update); document.addEventListener('animationend', update)
    update()
    return () => {
      positionObserver?.disconnect(); observer.disconnect(); cancelAnimationFrame(animation)
      window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); document.removeEventListener('transitionend', update); document.removeEventListener('animationend', update)
      void hide()
    }
  }, [mount, visible])
  return <div className="h-full min-h-0 w-full flex flex-col" data-plugin-view={`${pluginId}/${localViewId}`}>
    {pluginSnapshot.plugins.some(record => record.manifest.id === pluginId && record.manifest.contributes.settings?.length) && <button type="button" className="self-end text-xs px-2 py-1"
      onClick={() => openPluginConfiguration({ pluginId, scope: mount?.context.project ? 'project' : 'application' })}>{t('plugins:configuration')}</button>}
    {mount && pluginSnapshot.developmentMode && !failure && <button type="button" className="self-end text-xs px-2 py-1" aria-label={t('plugins:devtools')}
      onClick={() => { void pluginRequest({ type: 'devtools', instanceId: mount.instanceId, binding: mount.binding }).catch(cause => setFailure(cause.message)) }}>{t('plugins:devtools')}</button>}
    {failure ? <div role="alert" className="m-3 rounded-lg border border-[var(--shell-border)] bg-[var(--shell-card)] p-4 text-sm text-[var(--shell-text)]">
      <p className="mb-2">{needsProjectGrant ? t('plugins:projectGrantRequired') : failure}</p>
      {needsProjectGrant && workspaceId && <button type="button" className="px-2 py-1"
        onClick={() => reviewPluginAuthorization({ pluginId, projectId: workspaceId })}>{t('plugins:authorize')}</button>}
      <button type="button" className="px-2 py-1" aria-label={t('plugins:retry')} onClick={() => setRetry(value => value + 1)}>↻</button>
      {location === 'workbench' && <button type="button" className="px-2 py-1" onClick={() => useAppStore.getState().closePluginWorkbench()}>{t('plugins:returnToWorkspace')}</button>}
    </div>
      : mount ? <div ref={body} className="flex-1 min-h-0" data-plugin-native={mount.instanceId} /> : <span role="status">…</span>}
  </div>
}
