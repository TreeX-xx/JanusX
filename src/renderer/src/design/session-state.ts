import { create } from 'zustand'
import type { DesignScope } from '../../../shared/ipc/design'

export type DesignPage = 'home' | 'preview' | 'create' | 'import'
export type PreviewMode = 'design' | 'interaction'
export interface DesignSession { open: boolean; source: string; width: number; page: DesignPage; thumbnail?: string; mode?: PreviewMode }
export const initialDesignSession: DesignSession = { open: false, source: '', width: 50, page: 'home' }
export const useDesignSessions = create<{ sessions: Record<string, DesignSession> }>(() => ({ sessions: {} }))
export function setDesignSession(key: string, patch: Partial<DesignSession>) {
  useDesignSessions.setState(({ sessions }) => {
    const previous = sessions[key] ?? initialDesignSession
    const next = { ...previous, ...patch }
    if (next.source !== previous.source) { delete next.thumbnail; next.mode = 'interaction' }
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

export async function showDesignHome(key: string) {
  const previous = useDesignSessions.getState().sessions[key]
  const patch = { open: true, page: 'home' } as const
  if (!previous?.open || previous.page !== 'preview') {
    setDesignSession(key, patch)
    return
  }
  const thumbnail = await window.electron.design?.thumbnail?.(key).catch(() => null)
  // A late image must not reopen a closed panel or replace a more recent selection.
  if (useDesignSessions.getState().sessions[key] !== previous) return
  setDesignSession(key, { ...patch, thumbnail: thumbnail ?? previous.thumbnail })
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
