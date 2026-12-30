// weave:workbench-overview
import { useLayoutEffect, useRef, useState } from 'react'
import { Columns2, Grid2X2 } from 'lucide-react'
import { Button } from '@janusx/ui'
import type { WorkspaceSidebarLayout } from '@/hooks/useWorkspaceSidebar'
import { useI18n } from '@/i18n/useI18n'
import { groupTerminalsByWorktree } from '@/lib/select-workspace-terminal'
import { orderedSidebarSessions } from '@/lib/sidebar-session'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { canRestoreQuickSplit, useWorkspaceStore } from '@/stores/workspace'
import { EMPTY_WORKTREE_LIST, useWorktreeStore } from '@/stores/worktree'
import styles from './QuickSplit.module.css'

function projectWidth() {
  return document.querySelector<HTMLElement>('[data-pane-region="project"] [data-pane-host]')?.clientWidth ?? 0
}

export function QuickSplit({ layout }: { layout: WorkspaceSidebarLayout }) {
  const { t } = useI18n()
  const workspaceId = useWorkspaceStore(s => s.activeWorkspaceId)
  const multiple = useWorkspaceStore(s => s.terminals.length > 1)
  const restore = useWorkspaceStore(canRestoreQuickSplit)
  const project = useWorkbenchNavigation(s => s.page === 'workspace' && !s.superAgent && !s.settings && !s.runConfig && !s.sessionReader)
  const launcher = useSessionLauncherRequest(workspaceId)
  if (!project || !workspaceId || !multiple || launcher) return null

  const label = t(restore ? 'common:quickSplit.restore' : 'common:quickSplit.title')
  const [sessionOrder] = layout.sessionOrder
  const toggle = () => {
    const state = useWorkspaceStore.getState()
    if (restore) {
      state.restoreQuickSplit(workspaceId)
      return
    }
    const trees = useWorktreeStore.getState().worktreesByWorkspace[workspaceId] ?? EMPTY_WORKTREE_LIST
    const ids = groupTerminalsByWorktree(trees, state.terminals).flatMap(({ worktree, terminals }) => {
      const scope = worktree && !worktree.isMain ? workspaceId + '/' + worktree.path : workspaceId
      return orderedSidebarSessions(terminals, sessionOrder.get(scope)).map(term => term.id)
    })
    state.applyQuickSplit(workspaceId, ids, projectWidth())
  }

  return (
    <Button variant="plain" className={'workbench-title-action ' + styles.toggle} data-quick-split=""
      aria-label={label} aria-pressed={restore} onClick={toggle}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round">
        <path d="M8 2H4Q2 2 2 4V8M16 2H20Q22 2 22 4V8M2 16V20Q2 22 4 22H8M16 22H20Q22 22 22 20V16" />
        <g fill="currentColor" stroke="none">
          <rect x="6" y="6" width="5.3" height="5.3" rx="1.2" />
          <rect x="12.7" y="6" width="5.3" height="5.3" rx="1.2" />
          <rect x="12.7" y="12.7" width="5.3" height="5.3" rx="1.2" />
          <rect x="6" y="12.7" width="5.3" height="5.3" rx="1.2" />
        </g>
      </svg>
    </Button>
  )
}

function SixGrid() {
  return <svg aria-hidden="true" width="15" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.4">
    <rect x="1" y="1" width="16" height="12" rx="1" />
    <path d="M6.33 1v12M11.67 1v12M1 7h16" />
  </svg>
}

export function QuickSplitSizes() {
  const { t } = useI18n()
  const count = useWorkspaceStore(s => s.terminals.length)
  const size = useWorkspaceStore(s => s.previousLayout?.size)
  return (
    <div role="group" aria-label={t('common:quickSplit.layout')} className={styles.sizes}>
      {([[2, 'pair', Columns2], [4, 'quad', Grid2X2], [6, 'six', SixGrid]] as const).map(([value, label, Icon]) =>
        <Button key={value} variant="plain" data-quick-size={value} aria-pressed={size === value}
          disabled={value > count + 1} aria-label={t(`common:quickSplit.${label}`)}
          onClick={() => useWorkspaceStore.getState().resizeQuickSplit(projectWidth(), value)}>
          <Icon size={14} aria-hidden="true" />
        </Button>)}
    </div>
  )
}

// Keep every pane's title, status and position in the grid. Only the costly
// conversation/PTY view waits for its first visit, then stays mounted for edits.
export function useQuickSplitContent(defer: boolean, focused: boolean) {
  const ref = useRef<HTMLElement>(null)
  const [visited, setVisited] = useState(!defer)
  useLayoutEffect(() => {
    if (visited) return
    const pane = ref.current
    const grid = pane?.closest<HTMLElement>('[data-quick-split-layout]')
    if (!defer || focused || !grid || !pane ||
        (pane.offsetTop < grid.scrollTop + grid.clientHeight && pane.offsetTop + pane.offsetHeight > grid.scrollTop)) {
      setVisited(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setVisited(true)
    }, { root: grid, rootMargin: '96px 0px' })
    observer.observe(pane)
    return () => observer.disconnect()
  }, [defer, focused, visited])
  return { ref, ready: !defer || focused || visited }
}
