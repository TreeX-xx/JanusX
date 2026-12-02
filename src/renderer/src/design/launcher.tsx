import { useCallback, useEffect, useLayoutEffect, useState, lazy, Suspense } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import type { DesignScope } from '../../../shared/ipc/design'
import { extensionRegistry } from '@/extensions/registry'
import i18n from '@/i18n'
import { openExtensionView } from '@/extensions/workbench'
import type { ExtensionViewProps } from '@/extensions/types'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { designSessionKey, initialDesignSession, setDesignSession, showDesignHome, useDesignScope, useDesignSessions } from './session'

const designViewId = 'extension:janusx.design/preview'
const DesignPanel = lazy(() => import('./DesignPanel'))

// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
export function useDesignLauncher() {
  useEffect(() => {
    if (!window.electron?.design) return
    const title = () => i18n.t('common:design.title')
    const name = title()
    const unregister = extensionRegistry.register({
      id: 'janusx.design',
      views: [{ id: 'preview', title: name, location: 'workspace', scope: 'application', launcher: 'tool-menu', icon: PanelsTopLeft, component: DesignSlot }],
      commands: [{ id: 'open', title: name, action: { type: 'openView', view: 'preview' } }],
      menus: [{ location: 'toolbox', command: 'open' }],
    })
    const localize = () => extensionRegistry.setViewTitle('janusx.design', 'preview', 'open', title())
    i18n.on('languageChanged', localize)
    return () => { i18n.off('languageChanged', localize); unregister() }
  }, [])
  useEffect(() => window.electron?.design?.onRequested?.(request => {
    if (!extensionRegistry.getView(designViewId)) return
    const workspace = useWorkspaceStore.getState()
    const terminals = workspace.activeWorkspaceId === request.workspaceId
      ? workspace.terminals : workspace.terminalSnapshots[request.workspaceId]?.terminals
    const terminal = terminals?.find(item => item.id === request.terminalId)
    if (!terminal || terminal.workspaceId !== request.workspaceId || terminal.cwd !== request.worktree) return
    const key = designSessionKey(request, terminal.id)
    if (request.source) setDesignSession(key, { page: 'preview', source: request.source })
    else void showDesignHome(key)
    if (workspace.activeWorkspaceId === request.workspaceId && workspace.activeTerminalId === terminal.id) {
      openExtensionView(designViewId)
    }
  }), [])
}

interface Resident { key: string; scope: DesignScope; terminalId?: string; canvas: string }

function ResidentPanel({ item, active, evict }: { item: Resident; active: boolean; evict: (key: string) => void }) {
  const session = useDesignSessions(s => s.sessions[item.key] ?? initialDesignSession)
  const terminal = useWorkspaceStore(s => item.terminalId ? findTerminalInState(s, item.terminalId) : null)
  const available = !item.terminalId || !!terminal
  useEffect(() => {
    if (!available) { evict(item.key); return }
    if (active) return
    const timer = setTimeout(() => evict(item.key), 60_000)
    return () => clearTimeout(timer)
  }, [active, available, evict, item.key])
  return available ? <DesignPanel owner={item.key} scope={item.scope} terminal={terminal ?? undefined}
    active={active} session={session} mountedSource={item.canvas === session.source ? item.canvas : ''} /> : null
}

function DesignSlot({ active: visible }: ExtensionViewProps) {
  const { key, scope: { workspaceId, worktree }, available, terminal } = useDesignScope()
  const active = visible
  const terminalId = available ? terminal?.id : undefined
  const source = useDesignSessions(s => s.sessions[key]?.source ?? '')
  const previewing = useDesignSessions(s => s.sessions[key]?.page === 'preview')
  const [recent, setRecent] = useState<Resident[]>([])
  const evict = useCallback((id: string) => setRecent(old => old.filter(item => item.key !== id)), [])
  useLayoutEffect(() => {
    if (!active) return
    setRecent(old => {
      const sessions = useDesignSessions.getState().sessions
      const hasCanvas = (item: Resident) => !!item.canvas && item.canvas === sessions[item.key]?.source
      const other = old.filter(item => item.key !== key)
      const canvas = previewing || old.some(item => item.key === key && hasCanvas(item)) ? source : ''
      const current = { key, scope: available ? { workspaceId, worktree } : { workspaceId: '', worktree: '' }, terminalId, canvas }
      const items = [...other, current]
      // Lightweight forms keep their drafts without displacing a live canvas.
      return [...items.filter(hasCanvas).slice(-2), ...items.filter(item => !hasCanvas(item)).slice(-2)]
    })
  }, [key, workspaceId, worktree, terminalId, active, available, source, previewing])
  // Moving an existing iframe's DOM ancestor reloads its document in Chromium.
  // LRU order controls eviction; the physical order stays stable across focus changes.
  return <>
    {[...recent].sort((a, b) => a.key.localeCompare(b.key)).map(item => <Suspense key={item.key} fallback={null}>
      <ResidentPanel item={item} active={active && item.key === key} evict={evict} />
    </Suspense>)}
  </>
}
