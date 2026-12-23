import { hasPluginProjectAccess } from '../../../shared/plugin-project-access'
// weave:plugins-sdk — trusted shells only; plugin code stays in isolated native pages.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ToolsMotionContext, type ToolsMotion } from '@/lib/tools-motion'
import { SettingsLoading } from '@janusx/ui'
import type { PluginHostEvent, PluginHostSnapshot, PluginManageRequest, PluginMount } from '../../../shared/ipc/plugins'
import type { ExtensionViewProps } from './types'
import { extensionRegistry } from './registry'
import { DESIGN_PLUGIN } from '../../../shared/design/plugin'
import { DesignSlot } from '@/design/launcher'
import { AUTOMATIONS_EXTENSION, repositoryExtension } from './builtins'
import { manifestContribution } from './manifest'
import { pluginBounds } from './plugin-bounds'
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
import { setRemoteStatus, useRemoteStatus } from './remote-status'
export { usePluginSnapshot }
const mounted = new Map<string, { digest: string; unregister: () => void }>()
let refreshSequence = 0
let hasSnapshot = false
let initializingSnapshot: Promise<void> | undefined
let paletteKey = ''
let lastContext: { key: string; request: Promise<void> } | undefined
let started = false
export async function pluginRequest<T = unknown>(input: PluginManageRequest): Promise<T> {
  if (!window.electron.plugins) throw new Error('DESKTOP_REQUIRED')
  const result = await window.electron.plugins.request(input)
  if (!result.ok) throw new Error(result.code)
  return result.data as T
}
export function ensurePluginSnapshot(): Promise<void> {
  if (hasSnapshot) return Promise.resolve()
  return initializingSnapshot ??= refreshPlugins().finally(() => { initializingSnapshot = undefined })
}
export async function refreshPlugins(): Promise<void> {
  const sequence = ++refreshSequence
  const next = await pluginRequest<PluginHostSnapshot>({ type: 'list' })
  if (sequence !== refreshSequence) return
  const sourceAllowed = (record: PluginHostSnapshot['plugins'][number]) => record.source.kind === 'official' || next.developmentMode
  const palettes = next.plugins.filter(record => record.enabled && sourceAllowed(record) && record.manifest.contributes.themes?.length
    && (['ready', 'loading', 'active'].includes(record.state) || record.state === 'error' && record.error === 'VIEW_LOAD_FAILED'))
  const nextPaletteKey = JSON.stringify(palettes.map(record => [record.manifest.id, record.digest]))
  if (nextPaletteKey !== paletteKey) {
    syncPluginThemes(palettes.map(record => record.manifest))
    paletteKey = nextPaletteKey
    void syncPluginContext().catch(console.error)
  }
  for (const [id, entry] of mounted) {
    const record = next.plugins.find(record => record.manifest.id === id)
    if (!record || !record.enabled || !sourceAllowed(record) || !['ready', 'loading', 'active', 'error'].includes(record.state)
      || (record.state === 'error' && record.error !== 'VIEW_LOAD_FAILED') || record.digest !== entry.digest) {
      entry.unregister(); mounted.delete(id)
      if (id === 'official.remote') useRemoteStatus.setState(new Map(), true)
    }
  }
  for (const record of next.plugins) if (record.enabled && sourceAllowed(record) && ['ready', 'loading', 'active', 'error'].includes(record.state)
    && (record.state !== 'error' || record.error === 'VIEW_LOAD_FAILED') && !mounted.has(record.manifest.id)) {
    const id = record.manifest.id
    const definition = manifestContribution(record.manifest, view => props => <PluginViewShell {...props} pluginId={id} localViewId={view.id} />)
    let localize: (() => void) | undefined
    if (id === DESIGN_PLUGIN && record.source.kind === 'official' && record.manifest.capabilities.required.includes('design.preview.v1') && record.manifest.native) {
      const view = definition.views.find(item => item.id === 'preview')
      if (view) { view.component = DesignSlot; view.launcher = 'tool-menu' }
      localize = () => extensionRegistry.setViewTitle(id, 'preview', 'open', i18n.t('common:design.title'))
    } else if (record.source.kind === 'official' && (id === 'official.automations' || id === 'official.repository')
      && record.manifest.capabilities.required.includes('views.hostTools.v1')) {
      const automation = id === 'official.automations'
      const host = (automation ? AUTOMATIONS_EXTENSION : repositoryExtension.definition).views[0]
      const panel = definition.views.find(view => view.id === host.id && view.location === host.location && view.scope === host.scope)
      if (panel) {
        panel.component = host.component
        localize = () => extensionRegistry.setViewTitle(id, panel.id, 'open', i18n.t(automation ? 'common:automations.title' : 'common:rightTool.tool.repository.title'))
      }
    } else if (id === 'official.blueprint') {
      localize = () => {
        const title = i18n.t('common:workbench.blueprint')
        extensionRegistry.setViewTitle(id, 'blueprint', 'open-blueprint', title)
        if (definition.views.some(view => view.id === 'blueprint-plus')) {
          extensionRegistry.setViewTitle(id, 'blueprint-plus', 'open-blueprint-plus', title + ' Plus')
        }
      }
    }
    const unregister = extensionRegistry.register(definition)
    if (id === 'official.remote' && record.source.kind === 'official') {
      void pluginRequest({ type: 'remoteFocus', terminalId: useWorkspaceStore.getState().activeTerminalId }).catch(console.error)
    }
    if (localize) { localize(); i18n.on('languageChanged', localize) }
    mounted.set(id, { digest: record.digest, unregister: () => {
      if (localize) i18n.off('languageChanged', localize)
      unregister()
    } })
  }
  hasSnapshot = true
  usePluginSnapshot.setState(next, true)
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
// weave:workbench-appearance-settings — reuse settled or in-flight app context for application settings.
export function syncPluginContext(revalidateProject = false): Promise<void> {
  const state = useWorkspaceStore.getState()
  const id = state.activeWorkspaceId
  const workspace = state.workspaces.find(workspace => workspace.id === id)
  const scopePath = id ? useWorktreeStore.getState().activePaths[id] ?? workspace?.path ?? null : null
  const input = { type: 'context' as const, projectId: id, scopePath, locale: i18n.language ?? 'en', theme: publicTheme() }
  const key = JSON.stringify(input)
  if (lastContext?.key === key && !(id && revalidateProject)) return lastContext.request
  const request = pluginRequest<void>(input).catch(cause => {
    if (lastContext?.request === request) lastContext = undefined
    throw cause
  })
  lastContext = { key, request }
  return request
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
  const coverWindows = (covered: boolean) => {
    void pluginRequest({ type: 'windowCover', covered }).catch(console.error)
  }
  useBrowserOcclusionStore.subscribe((state, previous) => {
    const covered = state.count > 0
    if (covered === (previous.count > 0)) return
    coverWindows(covered)
    if (getThemeDefinition(useThemeStore.getState().theme).pluginBase) void syncPluginContext().catch(console.error)
  })
  coverWindows(useBrowserOcclusionStore.getState().count > 0)
  window.addEventListener('janusx:plugin-window-open', event => {
    const id = (event as CustomEvent<string>).detail
    const view = extensionRegistry.getView(id)
    if (!view || view.location !== 'window') return
    const state = useWorkspaceStore.getState()
    const projectId = view.scope === 'project' ? state.activeWorkspaceId : null
    const path = projectId ? useWorktreeStore.getState().activePaths[projectId] ?? state.workspaces.find(item => item.id === projectId)?.path ?? null : null
    void syncPluginContext(Boolean(projectId)).then(() => pluginRequest({ type: 'windowOpen', id: view.extensionId, view: id.slice(id.lastIndexOf('/') + 1), projectId, scopePath: path }))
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
    if (packet.type === 'remoteBadge' && mounted.has('official.remote') && typeof packet.terminalId === 'string'
      && typeof packet.label === 'string' && typeof packet.environment === 'string' && typeof packet.pending === 'boolean') {
      setRemoteStatus(packet.terminalId, { label: packet.label, environment: packet.environment, pending: packet.pending })
    }
    if (packet.type === 'openView' && typeof packet.pluginId === 'string' && typeof packet.viewId === 'string') openExtensionView(`extension:${packet.pluginId}/${packet.viewId}`, typeof packet.instanceKey === 'string' ? packet.instanceKey : undefined)
    if (packet.type === 'openPluginListing' && typeof packet.pluginId === 'string') openPluginConfiguration({ pluginId: packet.pluginId, scope: 'application', listing: true })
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
  const sync = () => { void syncPluginContext().catch(console.error) }
  useWorkspaceStore.subscribe((state, previous) => {
    const id = state.activeWorkspaceId
    if (state.activeTerminalId !== previous.activeTerminalId && mounted.has('official.remote')) {
      void pluginRequest({ type: 'remoteFocus', terminalId: state.activeTerminalId }).catch(console.error)
    }
    if (id !== previous.activeWorkspaceId || (state.workspaces !== previous.workspaces &&
      state.workspaces.find(item => item.id === id)?.path !== previous.workspaces.find(item => item.id === id)?.path)) sync()
  })
  useWorktreeStore.subscribe((state, previous) => {
    const id = useWorkspaceStore.getState().activeWorkspaceId
    if (id && state.activePaths[id] !== previous.activePaths[id]) sync()
  })
  useThemeStore.subscribe((state, previous) => { if (state.theme !== previous.theme) requestAnimationFrame(sync) })
  i18n.on('languageChanged', sync)
  useConversationPreferences.subscribe((state, previous) => {
    if (state.emphasisColors !== previous.emphasisColors) requestAnimationFrame(sync)
  })
  sync()
  void ensurePluginSnapshot().catch(console.error)
}

function handleFrameAction(packet: Record<string, unknown>, close: () => void) {
  const state = useWorkspaceStore.getState()
  const workspace = state.workspaces.find(item => item.id === packet.currentProjectId)
  if (packet.currentProjectId !== null && (!workspace || state.activeWorkspaceId !== workspace.id
    || typeof packet.root !== 'string' || !sameScopePath(useWorktreeStore.getState().activePaths[workspace.id] ?? workspace.path, packet.root))) return
  if (packet.action === 'close') close()
  if (packet.action === 'selectProject' && typeof packet.projectId === 'string'
    && state.workspaces.some(item => item.id === packet.projectId)) state.setActiveWorkspace(packet.projectId)
  if (packet.action === 'selectWorktree' && workspace && typeof packet.scopePath === 'string') {
    useWorktreeStore.getState().setActivePath(workspace.id, packet.scopePath)
  }
}

function hideNativeView({ instanceId, binding }: PluginMount) {
  return pluginRequest({ type: 'bounds', instanceId, binding, bounds: { x: 0, y: 0, width: 0, height: 0 } }).catch(() => {})
}

// Paint the guest's last frame underneath it before yielding to a DOM overlay.
// A late capture must never detach a view that has already become visible again.
function freezeNativeView(slot: HTMLElement, mount: PluginMount, exit?: ToolsMotion) {
  const image = new Image()
  image.alt = ''
  image.draggable = false
  image.dataset.pluginFrozen = mount.instanceId
  image.className = 'pointer-events-none absolute inset-0 h-full w-full select-none'
  let release: ((ready: boolean) => void) | undefined
  exit?.handoffs.push(new Promise<boolean>(resolve => { release = resolve }))
  let cancelled = false
  let paint = 0
  let hidden = false
  function hide() {
    if (cancelled || hidden) return
    hidden = true
    clearTimeout(timeout)
    void hideNativeView(mount)
    release?.(image.isConnected)
  }
  // A collapse waits for this frame. Give it a shorter deadline than a dialog.
  const timeout = window.setTimeout(hide, exit ? 80 : 180)
  void pluginRequest<string | null>({ type: 'freeze', instanceId: mount.instanceId, binding: mount.binding }).then(async frame => {
    if (cancelled || (exit && hidden) || !frame) return hide()
    image.src = frame
    await image.decode()
    if (cancelled || (exit && hidden)) return
    slot.replaceChildren(image)
    paint = requestAnimationFrame(() => { paint = requestAnimationFrame(hide) })
  }).catch(hide)
  return () => {
    cancelled = true
    clearTimeout(timeout)
    cancelAnimationFrame(paint)
    release?.(false)
  }
}

export function PluginViewShell({ pluginId, localViewId, viewId, workspaceId, workspacePath, active, location, instanceKey, onClose, document: boundDocument, onFailure, onInactiveInvalidation, onDocumentEdit, onDocumentDraft }: ExtensionViewProps & {
  pluginId: string; localViewId: string; document?: PluginDocument; onFailure?: (code: string) => void; onInactiveInvalidation?: () => void
  onDocumentEdit?: (baseText: string, text: string, version: string) => boolean
  onDocumentDraft?: (baseText: string, version: string, update?: { text: string; expectedRevision: number }) => PluginDraft | null
}) {
  const { t } = useI18n(['plugins', 'common'])
  const pluginSnapshot = usePluginSnapshot()
  const record = pluginSnapshot.plugins.find(record => record.manifest.id === pluginId)
  const projectGranted = Boolean(workspaceId && hasPluginProjectAccess(record, workspaceId))
  const body = useRef<HTMLDivElement>(null)
  const toolsMotion = useContext(ToolsMotionContext)
  const collapsedFrame = useRef<HTMLImageElement | null>(null)
  const lastVisible = useRef<PluginMount | null>(null)
  // The settings dialog owns one cover lease; additional dialogs still cover its native page.
  const covered = useBrowserOcclusionStore(state => state.count > (location === 'settings' ? 1 : 0)
    || (location === 'workspace' && state.workspaceCount > 0))
  const dragging = useWorkspaceStore(state => state.tabDragInFlight)
  const workbench = useAppStore(state => state.activeWorkbench)
  const islandStage = useIslandStore(state => state.stage)
  const activeScope = useWorktreeStore(state => workspaceId ? state.activePaths[workspaceId] ?? workspacePath : null)
  const selectedProject = useWorkspaceStore(state => workspaceId ? state.activeWorkspaceId : null)
  const rebindContext = extensionRegistry.getView(viewId)?.rebindContext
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
  const visible = active && !toolsMotion?.toolsVisible && !covered && !dragging && !failure
    && (location === 'settings' ? true : location === 'workbench' ? workbench === `extension:${pluginId}/${localViewId}` && islandStage === 'collapsed'
      : location === 'island' ? (!workbench || workbench.startsWith('extension:')) && islandStage === 'expanded' : !workbench && islandStage === 'collapsed')
  const freeze = active && !visible && !dragging && !failure && !workbench && (location === 'workspace' || location === 'right')
  useEffect(() => {
    const { workspaceId, selectedProject, activeScope } = selectedScope.current
    let cancelled = false
    let current: PluginMount | undefined
    setMount(null); setFailure('')
    if (workspaceId && selectedProject !== workspaceId) return
    void syncPluginContext(Boolean(workspaceId)).then(() => cancelled ? undefined : pluginRequest<PluginMount>({ type: 'mount', id: pluginId, view: localViewId, projectId: workspaceId, scopePath: activeScope,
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
      if (!packet || typeof packet !== 'object' || Array.isArray(packet)) return
      if (packet.type === 'workbenchAction') {
        if (location === 'workbench' && useAppStore.getState().activeWorkbench !== viewId) return
        if (mount.context.workbenchFrame && visible && onClose) handleFrameAction(packet, onClose)
        return
      }
      if (packet.event === 'scope'
        && packet.payload && typeof packet.payload === 'object' && !Array.isArray(packet.payload) && packet.payload.workspace) {
        const context = packet.payload.workspace as unknown as PluginMount['context']
        setMount(current => current ? { ...current, context } : current)
      }
      if (packet.type === 'documentDraft'
        && packet.path === documentPath && typeof packet.editId === 'string' && typeof packet.baseText === 'string' && typeof packet.version === 'string') {
        const update = typeof packet.text === 'string' && typeof packet.expectedRevision === 'number' ? { text: packet.text, expectedRevision: packet.expectedRevision } : undefined
        const draft = onDocumentDraft?.(packet.baseText, packet.version, update) ?? null
        void pluginRequest({ type: 'documentDraftResult', instanceId: mount.instanceId, binding: mount.binding, editId: packet.editId, draft }).catch(() => {})
      }
      if (packet.type === 'documentEdit'
        && packet.path === documentPath && typeof packet.editId === 'string' && typeof packet.baseText === 'string'
        && typeof packet.text === 'string' && typeof packet.version === 'string') {
        const applied = Boolean(onDocumentEdit?.(packet.baseText, packet.text, packet.version))
        void pluginRequest({ type: 'documentEditResult', instanceId: mount.instanceId, binding: mount.binding, editId: packet.editId, applied }).catch(() => {})
      }
      if (packet.event === 'invalidated') {
        if (!active && onInactiveInvalidation) { onInactiveInvalidation(); return }
        if (packet.reason === 'reload') setRetry(value => value + 1)
        else setFailure('INSTANCE_CLOSED')
      }
    })
  }, [mount, location, viewId, active, visible, onClose, onInactiveInvalidation, documentPath, onDocumentEdit, onDocumentDraft])
  useLayoutEffect(() => {
    if (!mount) return
    const slot = body.current
    return () => {
      collapsedFrame.current = null
      slot?.replaceChildren()
      void hideNativeView(mount)
    }
  }, [mount, workspaceId, activeScope, documentPath])
  useLayoutEffect(() => {
    const wasVisible = lastVisible.current === mount
    lastVisible.current = visible ? mount : null
    if (!mount) {
      if (toolsMotion?.toolsVisible && active) toolsMotion.handoffs.push(Promise.resolve(false))
      return
    }
    if (!body.current) { void hideNativeView(mount); return }
    const element = body.current
    let animation = 0
    if (toolsMotion?.toolsVisible && active && !wasVisible) {
      // Reuse the decoded frame immediately. The native child stays detached
      // until the grid reaches its final bounds, even during a reversal.
      const frame = collapsedFrame.current
      if (frame) element.replaceChildren(frame)
      toolsMotion.handoffs.push(Promise.resolve(!!frame))
      return
    }
    if (freeze) return wasVisible ? freezeNativeView(element, mount) : undefined
    if (toolsMotion && !toolsMotion.toolsVisible && !visible) {
      // Reversing an expansion can use the same frame without another capture.
      if (collapsedFrame.current?.isConnected) return
      if (wasVisible) {
        const cancel = freezeNativeView(element, mount, toolsMotion)
        return () => {
          cancel()
          collapsedFrame.current = element.querySelector('img[data-plugin-frozen]')
        }
      }
    }
    if (!visible) { element.replaceChildren(); void hideNativeView(mount); return }
    collapsedFrame.current = null
    const workspace = element.closest<HTMLElement>('.workbench-grid > main')
    const position = () => {
      // Keep this frame until the native view is attached. A later overlay
      // can replace it in the meantime and owns its own frame.
      const frame = element.firstElementChild
      void pluginRequest({ type: 'bounds', instanceId: mount.instanceId, binding: mount.binding, bounds: pluginBounds(element, workspace) })
        .then(() => frame?.remove()).catch(() => {})
    }
    const update = () => {
      cancelAnimationFrame(animation)
      animation = requestAnimationFrame(position)
    }
    const observer = new ResizeObserver(update); observer.observe(element)
    if (workspace) observer.observe(workspace)
    // Moving a floating panel changes the native view's origin without resizing it.
    const floatingHost = visible ? element.closest('#right-tool-panel') : null
    const shell = workspace?.closest('.workbench-shell')
    const positionObserver = floatingHost || shell ? new MutationObserver(update) : null
    if (shell) positionObserver?.observe(shell, { attributes: true, attributeFilter: ['data-sidebar-folded', 'data-sidebar-narrow'] })
    if (floatingHost) positionObserver?.observe(floatingHost, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', update); window.addEventListener('scroll', update, true); document.addEventListener('transitionend', update); document.addEventListener('animationend', update)
    position()
    return () => {
      positionObserver?.disconnect(); observer.disconnect(); cancelAnimationFrame(animation)
      window.removeEventListener('resize', update); window.removeEventListener('scroll', update, true); document.removeEventListener('transitionend', update); document.removeEventListener('animationend', update)
    }
  }, [mount, visible, freeze, workspaceId, activeScope, toolsMotion, active])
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
      : mount ? <div ref={body} className="relative flex-1 min-h-0" data-plugin-native={mount.instanceId} />
        : location === 'settings' ? <SettingsLoading label={t('common:status.loading')} /> : <span role="status">…</span>}
  </div>
}
