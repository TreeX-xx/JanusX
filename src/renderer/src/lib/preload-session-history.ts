import { preloadHistoryPage } from '@/stores/session'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useThemeStore } from '@/stores/theme'
import { EXTERNAL_SESSION_SYNC_MS } from './external-session-sync'

export const loadSessionPanel = () => import('@/components/SessionPanel')

export function prepareSessionHistory(all = false) {
  if (useThemeStore.getState().preferences.memorySaver) return
  void loadSessionPanel().catch(() => {})
  if (all) return preloadHistoryPage({}, EXTERNAL_SESSION_SYNC_MS)
  const { activeWorkspaceId, workspaces } = useWorkspaceStore.getState()
  if (!activeWorkspaceId) return
  const cwd = useWorktreeStore.getState().activePaths[activeWorkspaceId] ?? workspaces.find(ws => ws.id === activeWorkspaceId)?.path
  preloadHistoryPage(cwd ? { cwd } : { workspaceId: activeWorkspaceId }, EXTERNAL_SESSION_SYNC_MS)
}
