import { create } from 'zustand'
import type { DesignScope } from '../../../shared/ipc/design'

import type { DesignSession } from '../../../shared/design/panel'
export type { DesignPage, PreviewMode, DesignElement, DesignSession } from '../../../shared/design/panel'

export interface SuperAgentDesignTarget extends DesignScope { conversationId: string; workId?: string; title: string; branch?: string }
export const superAgentDesignSessionKey = (target: SuperAgentDesignTarget) => designSessionKey(target, `superagent:${target.conversationId}:${target.workId ?? 'project'}`)
export const useSuperAgentDesignTarget = create<{ target?: SuperAgentDesignTarget }>(() => ({}))

export const initialDesignSession: DesignSession = { source: '', page: 'home', recent: [] }
export const useDesignSessions = create<{ sessions: Record<string, DesignSession> }>(() => ({ sessions: {} }))
export function setDesignSession(key: string, patch: Partial<DesignSession>) {
  useDesignSessions.setState(({ sessions }) => {
    const previous = sessions[key] ?? initialDesignSession
    const next = { ...previous, ...patch }
    if (next.source !== previous.source) { delete next.thumbnail; delete next.selection; delete next.viewport; next.mode = 'interaction' }
    const result = { ...sessions }
    delete result[key]
    result[key] = next
    if (patch.thumbnail) {
      // Capture data URLs are ASCII. Keep at most 1 MiB of thumbnails, most recently used first.
      let remaining = 1024 * 1024
      for (const id of Object.keys(result).reverse()) {
        const item = result[id]
        if (!item.thumbnail) continue
        if (item.thumbnail.length <= remaining) remaining -= item.thumbnail.length
        else { result[id] = { ...item }; delete result[id].thumbnail }
      }
    }
    return { sessions: result }
  })
}

export function recordDesignPreview(key: string, source: string) {
  const session = useDesignSessions.getState().sessions[key]
  if (session?.page !== 'preview' || session.source !== source || session.recent[0] === source) return
  setDesignSession(key, { recent: [source, ...session.recent.filter(path => path !== source)].slice(0, 8) })
}

export async function showDesignHome(key: string) {
  const previous = useDesignSessions.getState().sessions[key]
  const patch = { page: 'home' } as const
  if (previous?.page !== 'preview') {
    setDesignSession(key, patch)
    return
  }
  // Selection and history updates may arrive during capture. Only navigation supersedes this request.
  let stillOnPreview = true
  const unsubscribe = useDesignSessions.subscribe(({ sessions }) => {
    const current = sessions[key]
    if (current?.page !== 'preview' || current.source !== previous.source) stillOnPreview = false
  })
  try {
    const thumbnail = await window.electron.design?.thumbnail?.(key).catch(() => null)
    if (stillOnPreview) setDesignSession(key, thumbnail ? { ...patch, thumbnail } : patch)
  } finally { unsubscribe() }
}
export const designSessionKey = (scope: DesignScope, terminalId: string | null) => JSON.stringify([scope.workspaceId, scope.worktree, terminalId])

export function discardDesignSessions(owner: { terminalId: string } | { workspaceId: string }) {
  useDesignSessions.setState(state => {
    const sessions = { ...state.sessions }
    let changed = false
    for (const key of Object.keys(sessions)) {
      const [workspaceId, , terminalId] = JSON.parse(key)
      if ('terminalId' in owner ? terminalId === owner.terminalId : workspaceId === owner.workspaceId) {
        delete sessions[key]
        changed = true
      }
    }
    return changed ? { sessions } : state
  })
}
