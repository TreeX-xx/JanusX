import { useCallback, useEffect, useLayoutEffect, useState, lazy, Suspense } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import type { DesignScope } from '../../../shared/ipc/design'
import { extensionRegistry } from '@/extensions/registry'
import { useI18n } from '@/i18n/useI18n'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { designSessionKey, setDesignSession, showDesignHome, useDesignScope, useDesignSessions } from './session'

const DesignPanel = lazy(() => import('./DesignPanel'))

// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
export function useDesignLauncher() {
  const { t } = useI18n()
  const name = t('common:design.title')
  const design = useDesignScope()
  useEffect(() => {
    if (!window.electron?.design) return
    return extensionRegistry.register({
      id: 'janusx.design',
      views: [{ id: 'preview', title: name, location: 'workbench', scope: 'project', icon: PanelsTopLeft, component: DesignSlot }],
      commands: [{ id: 'open', title: name, action: { type: 'openView', view: 'preview' } }],
      menus: [{ location: 'toolbox', command: 'open', when: 'projectOpen' }],
    })
  }, [name])
  useEffect(() => window.electron?.design?.onRequested?.(request => {
    if (!extensionRegistry.getView('extension:janusx.design/preview')) return
    const workspace = useWorkspaceStore.getState()
    const terminals = workspace.activeWorkspaceId === request.workspaceId
      ? workspace.terminals : workspace.terminalSnapshots[request.workspaceId]?.terminals
    const terminal = terminals?.find(item => item.id === request.terminalId)
    if (!terminal || terminal.workspaceId !== request.workspaceId || terminal.cwd !== request.worktree) return
    const key = designSessionKey(request, terminal.id)
    if (request.source) setDesignSession(key, { open: true, page: 'preview', source: request.source })
    else void showDesignHome(key)
  }), [])
  useEffect(() => {
    const open = () => {
      if (!design.scope.workspaceId) return
      useWorkbenchNavigation.getState().navigate('workspace')
      setDesignSession(design.key, { open: true })
    }
    window.addEventListener('janusx:design-open', open)
    return () => window.removeEventListener('janusx:design-open', open)
  }, [design.key, design.scope.workspaceId])
  return design
}

interface Resident { key: string; scope: DesignScope; terminalId?: string }

function ResidentPanel({ item, active, evict }: { item: Resident; active: boolean; evict: (key: string) => void }) {
  const session = useDesignSessions(s => s.sessions[item.key])
  const terminal = useWorkspaceStore(s => item.terminalId ? findTerminalInState(s, item.terminalId) : null)
  const available = Boolean(session?.open && (!item.terminalId || terminal))
  useEffect(() => {
    if (!available) { evict(item.key); return }
    if (active) return
    const timer = setTimeout(() => evict(item.key), 60_000)
    return () => clearTimeout(timer)
  }, [active, available, evict, item.key])
  return available && session ? <DesignPanel owner={item.key} scope={item.scope} terminal={terminal ?? undefined}
    active={active} session={session} /> : null
}

export function DesignSlot() {
  const design = useDesignScope()
  return <DesignPanelHost design={design} visible />
}

export function DesignPanelHost({ visible, design }: { visible: boolean; design: ReturnType<typeof useDesignScope> }) {
  const { key, scope: { workspaceId, worktree }, terminal, session } = design
  const active = visible && session.open
  const terminalId = terminal?.id
  const [recent, setRecent] = useState<Resident[]>([])
  const evict = useCallback((id: string) => setRecent(old => old.filter(item => item.key !== id)), [])
  useLayoutEffect(() => {
    if (active) setRecent(old => [...old.filter(item => item.key !== key),
      { key, scope: { workspaceId, worktree }, terminalId }].slice(-2))
  }, [key, workspaceId, worktree, terminalId, active])
  // Moving an existing iframe's DOM ancestor reloads its document in Chromium.
  // LRU order controls eviction; the physical order stays stable across focus changes.
  return [...recent].sort((a, b) => a.key.localeCompare(b.key)).map(item => <Suspense key={item.key} fallback={null}>
    <ResidentPanel item={item} active={active && item.key === key} evict={evict} />
  </Suspense>)
}
