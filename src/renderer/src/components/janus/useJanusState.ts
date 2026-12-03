import { useEffect, useState } from 'react'
import { useRunningStore } from '@/stores/running'
import { useWorkspaceStore } from '@/stores/workspace'
import { sortWorkspaceSidebar } from '../../../../shared/workspace-sidebar'
import type { JanusMode } from './JanusEye'
import type { Workspace } from '@/types'

/* ════════════════════════════════════════════════════════════
   useJanusState — mode 推导 + 工作区切换动画
   单一数据源：所有 Janus 视觉状态从此导出
   Run-Orb 后：mode 回归 sleep/order/analytics 三态，运行表达外移到卫星球；
   后台运行仅通过 hasRunning/runningCount 暴露，不再覆盖本体。
   ════════════════════════════════════════════════════════════ */

// Note: .agents/notes/workbench/island-hifi-optimized-alignment.md
const WORKSPACE_GLANCE_HOLD_MS = 820
type WorkspaceGlance = 'up' | 'down'

interface JanusState {
  mode: JanusMode
  workspaceGlance?: WorkspaceGlance
  activeWorkspace: Workspace | undefined
  /** 是否有任意工作区在运行（驱动 body.has-running） */
  hasRunning: boolean
  runningCount: number
}

export function useJanusState(): JanusState {
  const [workspaceGlance, setWorkspaceGlance] = useState<WorkspaceGlance>()
  const runningCount = useRunningStore((s) => Object.keys(s.runningByWorkspace).length)
  const activeWorkspace = useWorkspaceStore((s) => s.workspaces.find(w => w.id === s.activeWorkspaceId))

  /*-- mode 推导 — 运转外移到运行球，本体仅：休眠 / 秩序 --*/
  const mode: JanusMode = !activeWorkspace ? 'sleep' : 'order'

  useEffect(() => {
    let settleTimer: number | undefined
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const settle = () => {
      window.clearTimeout(settleTimer)
      setWorkspaceGlance(undefined)
    }
    const unsubscribe = useWorkspaceStore.subscribe((next, previous) => {
      const from = previous.activeWorkspaceId
      const to = next.activeWorkspaceId
      if (from === to) return

      const pair = sortWorkspaceSidebar(next.workspaces.filter(w => w.id === from || w.id === to))
      if (pair.length !== 2 || reducedMotion.matches) {
        settle()
        return
      }
      // Same-direction steps extend the look. A reversal retargets the running CSS transitions.
      setWorkspaceGlance(pair[0].id === from ? 'down' : 'up')
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(settle, WORKSPACE_GLANCE_HOLD_MS)
    })
    reducedMotion.addEventListener('change', settle)
    return () => {
      unsubscribe()
      reducedMotion.removeEventListener('change', settle)
      window.clearTimeout(settleTimer)
    }
  }, [])

  return { mode, workspaceGlance, activeWorkspace, hasRunning: runningCount > 0, runningCount }
}
