import { useEffect, useState } from 'react'
import { useAppStore } from '@/stores/app'
import { invalidateEditorFileCache, useEditorStore } from '@/stores/editor'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useThemeStore } from '@/stores/theme'
import { useGitStore } from '@/stores/git'
import { warmupIndex } from '@/services/harness'
import { getActiveScopePath, getScopePathForWorkspace, loadWorkspaceFileTree, refreshScopeFileTree } from './actions'
import { collectShellRestore, restoreShells } from '@/lib/shell-restore'
import { createWorkspaceRefreshQueue } from './refresh-queue'

function scheduleIndexWarmup(run: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 8000 })
    return () => cancelIdleCallback(id)
  }
  const id = window.setTimeout(run, 2500)
  return () => window.clearTimeout(id)
}

export function useWorkspaceBootstrap(): boolean {
  const [workspaceReady, setWorkspaceReady] = useState(false)
  useEffect(() => {
    let activeScopePath: string | null = null
    const warmed = new Set<string>()
    let pending = Promise.resolve()
    let cancelWarmup: (() => void) | undefined
    const scheduleWarmup = () => {
      cancelWarmup?.()
      const nextPath = activeScopePath
      if (!nextPath || warmed.has(nextPath) || useThemeStore.getState().preferences.memorySaver) return
      cancelWarmup = scheduleIndexWarmup(() => {
        // Finish an in-flight scan before warming the most recently selected checkout.
        pending = pending.then(async () => {
          if (activeScopePath !== nextPath || warmed.has(nextPath) || useThemeStore.getState().preferences.memorySaver) return
          await warmupIndex(nextPath)
          warmed.add(nextPath)
        }).catch(() => {})
      })
    }
    const refreshActiveWorkspace = () => {
      const { activeWorkspaceId, workspaces } = useWorkspaceStore.getState()
      const workspace = workspaces.find((item) => item.id === activeWorkspaceId)
      const nextPath = workspace ? getScopePathForWorkspace(workspace.id, workspace.path) : null
      if (nextPath === activeScopePath) return
      activeScopePath = nextPath
      if (nextPath) void useGitStore.getState().fetchStatus(nextPath)
      scheduleWarmup()
    }
    refreshActiveWorkspace()
    const unsubscribeWorkspace = useWorkspaceStore.subscribe(refreshActiveWorkspace)
    const unsubscribeWorktree = useWorktreeStore.subscribe(refreshActiveWorkspace)
    const unsubscribeTheme = useThemeStore.subscribe((state, previous) => {
      if (state.preferences.memorySaver !== previous.preferences.memorySaver) scheduleWarmup()
    })
    return () => {
      activeScopePath = null
      cancelWarmup?.()
      unsubscribeWorkspace()
      unsubscribeWorktree()
      unsubscribeTheme()
    }
  }, [])

  useEffect(() => {
    let disposed = false
    void window.electron.workspace.initialize().then(async (state) => {
      if (disposed) return
      useWorkspaceStore.setState({ workspaces: state.workspaces, activeWorkspaceId: state.activeWorkspaceId })
      useAppStore.getState().pruneSidebarPreferences(state.workspaces)
      setWorkspaceReady(true)
      if (state.workspaces.length === 0) {
        useAppStore.setState({ loadState: 'no-workspace' })
        return
      }
      useAppStore.setState({ loadState: 'no-terminal' })
      const activeWorkspace = state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId)
      if (activeWorkspace) await loadWorkspaceFileTree(activeWorkspace.path).catch(() => {})
      if (disposed) return
      // One-shot cold restore of pre-quit shells; agents never auto-run.
      void restoreShells().catch(() => undefined)
    }).catch(() => { if (!disposed) useAppStore.setState({ loadState: 'no-workspace' }) })
    return () => { disposed = true }
  }, [])

  useEffect(() => window.electron.system.onPrepareQuit(async () => {
    try {
      await window.electron.session.saveLayout(collectShellRestore())
    } catch {
      // Quit must never block on a failed snapshot.
    }
  }), [])

  // Note: 外部 `git worktree add/remove` 由主进程 watch + 轮询推送，左侧无需手动刷新
  useEffect(() => window.electron.worktree.onChanged((payload) => {
    const prevScope = useWorktreeStore.getState().activePaths[payload.workspaceId] ?? payload.workspacePath
    useWorktreeStore.getState().applyExternalWorktrees(payload.workspaceId, payload.workspacePath, payload.worktrees)
    const nextScope = useWorktreeStore.getState().activePaths[payload.workspaceId] ?? payload.workspacePath
    if (prevScope === nextScope) return
    // 外部删除命中活动盘时回落到主盘并重刷文件树；新增从不抢占当前 scope
    if (useWorkspaceStore.getState().activeWorkspaceId !== payload.workspaceId) return
    void refreshScopeFileTree(nextScope, true).catch(() => {})
  }), [])

  useEffect(() => {
    const queue = createWorkspaceRefreshQueue(async (workspacePath, changedFilePath) => {
      if (getActiveScopePath() !== workspacePath) return
      await Promise.allSettled([
        useGitStore.getState().fetchStatus(workspacePath),
        loadWorkspaceFileTree(workspacePath, () => getActiveScopePath() === workspacePath),
        useEditorStore.getState().reloadOpenFiles(workspacePath, changedFilePath),
      ])
    })
    const unsubscribe = window.electron.fileTree.onChanged((payload) => {
      const workspacePath = payload.workspacePath
      const scopePath = getActiveScopePath()
      if (!scopePath || scopePath !== workspacePath) return
      invalidateEditorFileCache(workspacePath)
      queue.enqueue(workspacePath, payload.changedFilePath ?? null)
    })
    return () => { queue.dispose(); unsubscribe() }
  }, [])
  return workspaceReady
}
