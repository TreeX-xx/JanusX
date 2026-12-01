import { create } from 'zustand'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import type { DesignScope } from '../../../shared/ipc/design'

export interface DesignSession { open: boolean; source: string; width: number }
const initial: DesignSession = { open: false, source: '', width: 50 }
export const useDesignSessions = create<{ sessions: Record<string, DesignSession> }>(() => ({ sessions: {} }))
export function setDesignSession(key: string, patch: Partial<DesignSession>) {
  useDesignSessions.setState(({ sessions }) => ({ sessions: { ...sessions, [key]: { ...initial, ...sessions[key], ...patch } } }))
}
export const designSessionKey = (scope: DesignScope, terminalId: string | null) => JSON.stringify([scope.workspaceId, scope.worktree, terminalId])
export function useDesignScope() {
  const workspace = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeWorkspaceId))
  const terminal = useWorkspaceStore(s => s.terminals.find(item => item.id === s.activeTerminalId))
  const activePath = useWorktreeStore(s => workspace && s.activePaths[workspace.id])
  const workspaceId = terminal?.workspaceId ?? workspace?.id ?? ''
  const worktree = terminal?.cwd ?? activePath ?? workspace?.path ?? ''
  const scope = { workspaceId, worktree }
  const key = designSessionKey(scope, terminal?.id ?? null)
  const session = useDesignSessions(s => s.sessions[key] ?? initial)
  return { scope, key, session, terminal }
}
