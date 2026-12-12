import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import type { DesignScope } from '../../../shared/ipc/design'
import { extensionRegistry } from '@/extensions/registry'
import { openExtensionView } from '@/extensions/workbench'
import type { ExtensionViewProps } from '@/extensions/types'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { designSessionKey, initialDesignSession, setDesignSession, useDesignScope, useDesignSessions } from './session'

import { DESIGN_VIEW as designViewId } from '../../../shared/design/plugin'
import PackagePanel from './PackagePanel'
import { useSuperAgentDesignTarget, superAgentDesignSessionKey, type SuperAgentDesignTarget } from './session-state'
import { returnToSuperAgent } from './open-preview'
import { invalidateDesignLibrary } from './library-cache'
import { readCanvas } from './canvas'
import { useTranslation } from 'react-i18next'
import { useGlobalToolsStore } from '@/stores/global-tools'

// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
export function useDesignRequests() {
  useEffect(() => window.electron?.design?.onCanvasQuery?.(readCanvas), [])
  useEffect(() => window.electron?.design?.onLibraryChanged?.(invalidateDesignLibrary), [])
  useEffect(() => window.electron?.design?.onRequested?.(request => {
    if (!extensionRegistry.getView(designViewId)) return
    const workspace = useWorkspaceStore.getState()
    const terminals = workspace.activeWorkspaceId === request.workspaceId
      ? workspace.terminals : workspace.terminalSnapshots[request.workspaceId]?.terminals
    const terminal = terminals?.find(item => item.id === request.terminalId)
    if (!terminal || terminal.workspaceId !== request.workspaceId || terminal.cwd !== request.worktree) return
    const key = designSessionKey(request, terminal.id)
    if (request.source) setDesignSession(key, { page: 'preview', source: request.source })
    else if (window.dispatchEvent(new CustomEvent('janusx:design-home', { detail: key, cancelable: true }))) setDesignSession(key, { page: 'home' })
    if (workspace.activeWorkspaceId === request.workspaceId && workspace.activeTerminalId === terminal.id
      && !(useSuperAgentDesignTarget.getState().target && useGlobalToolsStore.getState().focused)) {
      useSuperAgentDesignTarget.setState({ target: undefined })
      openExtensionView(designViewId)
    }
  }), [])
}

interface Resident { key: string; scope: DesignScope; terminalId?: string; worker?: SuperAgentDesignTarget; canvas: string }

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
  return available ? <PackagePanel owner={item.key} scope={item.scope} terminal={terminal ?? undefined}
    worker={item.worker} active={active} session={session} mountedSource={item.canvas === session.source ? item.canvas : ''} /> : null
}

export function DesignSlot({ active: visible }: ExtensionViewProps) {
  const { t } = useTranslation('terminal')
  const scope = useDesignScope()
  const currentWorkspace = useWorkspaceStore(s => s.activeWorkspaceId)
  const worker = useSuperAgentDesignTarget(s => s.target?.workspaceId === currentWorkspace ? s.target : undefined)
  const { workspaceId, worktree } = worker ?? scope.scope
  const key = worker ? superAgentDesignSessionKey(worker) : scope.key
  const available = Boolean(worker || scope.available)
  const active = visible
  const terminalId = available && !worker ? scope.terminal?.id : undefined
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
      const current = { key, scope: available ? { workspaceId, worktree } : { workspaceId: '', worktree: '' }, terminalId, canvas, worker }
      const items = [...other, current]
      // Lightweight forms keep their drafts without displacing a live canvas.
      return [...items.filter(hasCanvas).slice(-2), ...items.filter(item => !hasCanvas(item)).slice(-2)]
    })
  }, [key, workspaceId, worktree, terminalId, worker, active, available, source, previewing])
  // Moving an existing iframe's DOM ancestor reloads its document in Chromium.
  // LRU order controls eviction; the physical order stays stable across focus changes.
  return <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%' }}>
    {worker && <div className="flex items-center gap-2 px-3 py-1">
      <button type="button" data-companion-return="" onClick={returnToSuperAgent}>{t('conversation.capabilities.returnToChat')}</button>
      <span className="truncate">{[worker.title, worker.branch].filter(Boolean).join(' · ')}</span>
    </div>}
    <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
      {[...recent].sort((a, b) => a.key.localeCompare(b.key)).map(item => <ResidentPanel key={item.key} item={item} active={active && item.key === key} evict={evict} />)}
    </div>
  </div>
}
