import { groupTerminalsByWorktree, selectWorkspaceTerminal } from '@/lib/select-workspace-terminal'
import { prepareSessionHistory } from '@/lib/preload-session-history'
import { Button, ScrollArea } from '@janusx/ui'
import { isExternalWorkspaceRuntime } from '../../../shared/workspace-runtime'
// weave:workbench-navigation
// Workspace row icons: weave:workspace-worktrees-scope
import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { createPortal } from 'react-dom'
import { History, SquarePen, Folder, FolderOpen, Plus, GitFork, Star } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspace'
import { EMPTY_PENDING_LIST, EMPTY_STRING_LIST, EMPTY_WORKTREE_LIST, useWorktreeStore } from '@/stores/worktree'
import { useAppStore } from '@/stores/app'
import { useOnboardingStore } from '@/stores/onboarding'
import { useI18n } from '@/i18n/useI18n'
import { openLocalIntegrations } from './local-integrations-navigation'
import { WorkspaceUnavailableNotice, relocateWorkspaceData } from './WorkspaceDataPanel'
import { WorktreeComposer, WorktreeDeleteDialog, WorktreeShipDialog } from './WorktreeDialogs'
import { BranchIcon } from './ui/BranchIcon'
import { useExtensionViews } from '@/extensions/react'
import { openExtensionView } from '@/extensions/workbench'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openSuperAgent, splitSuperAgent, SUPERAGENT_DRAG_TYPE } from '@/lib/superagent-navigation'
import { JanusIcon } from './ui/JanusIcon'
import { useWorkContext } from './janus/SuperAgentWork'
import { boardState, workerRequest } from './janus/workerBoard'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { WorkbenchIcon } from './ui/WorkbenchIcon'
import { WorkspaceHostedMenuItem } from './WorkspaceHostedMenuItem'
import { HostedLoginDialog } from './HostedLoginDialog'
import { PromptDialog } from './common/PromptDialog'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { SidebarWorkspaceGroup } from './SidebarWorkspaceGroup'
import type { WorkspaceSidebarLayout } from '@/hooks/useWorkspaceSidebar'
import { SidebarActionMenu, handleSidebarMenuShortcut } from './SidebarActionMenu'
import { TerminalStatusLight } from './ui/TerminalStatusLight'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { TeamFooter } from './team/TeamFooter'
import type { Workspace, WorkspaceSidebarGroup, Terminal } from '@/types'
import type { WorktreeInfo } from '../../../shared/ipc/worktree'
import { clearTerminalDragData, getActiveTerminalDragId, hasTerminalDrag, readTerminalDragData, setTerminalDragData } from '@/lib/terminal-file-reference'
import { getVisibleSplitTerminalIds, hasSelectedExtension, WORKSPACE_BLUEPRINT } from '@/lib/workspace-pane'
import { activateWorkspaceScope, chooseAndCreateWorkspace, getActiveScopePath, getScopePathForWorkspace, loadWorkspaceFileTree, refreshScopeFileTree } from '@/features/workspace/actions'
import { invalidateEditorFileCache } from '@/stores/editor'
import { getTerminalStatusVisual, summarizeTerminalActivity } from '@/lib/terminal-sidebar-visual'
import {
  clearWorkspaceSidebarGroup,
  groupWorkspaceInSidebar,
  moveWorkspaceInSidebar,
  moveWorkspaceToSidebarBoundary,
  nextWorkspaceSidebarGroupName,
  normalizeWorkspaceSidebarLayout,
  removeWorkspaceFromSidebarGroup,
  renameWorkspaceSidebarGroup,
  sortWorkspaceSidebar,
  workspaceSidebarLayoutsEqual,
  type WorkspaceSidebarBoundary,
  type WorkspaceSidebarDropPosition,
} from '../../../shared/workspace-sidebar'
import {
  JANUS_PROJECT_CANDIDATE_EVENT,
  type JanusProjectCandidate,
} from './janus/janusProjectCandidate'
import { openSessionLauncher } from '@/lib/session-launcher'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { terminalRecentKey, useRecentSessions } from '@/stores/recent-sessions'
import { SidebarRecentSessions, SidebarSessionPreview, useSidebarForkGuides, useSidebarSession } from './SidebarRecentSessions'
import { orderedSidebarSessions, sidebarSessionLabel, type ForkGuide } from '@/lib/sidebar-session'
import { providerLabel } from '@/lib/terminal-labels'
import styles from './Sidebar.module.css'

function showProjectWorkspace() {
  useWorkbenchNavigation.getState().navigate('workspace')
  useWorkbenchNavigation.setState({ superAgent: false, superAgentSide: null })
}

const WORKSPACE_DRAG_TYPE = 'application/x-janus-workspace'
const GROUP_HOVER_DELAY = 300

type WorkspaceDropIntent =
  | { mode: WorkspaceSidebarDropPosition | 'group-pending' | 'group'; targetId: string }
  | { mode: WorkspaceSidebarBoundary; targetId: null }

function createWorkspaceSidebarGroupId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `workspace-group-${crypto.randomUUID()}`
  }
  return `workspace-group-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function worktreeDisplayName(path: string, branch: string | null): string {
  if (branch) return branch
  const parts = path.split(/[/\\]/).filter(Boolean)
  return parts.at(-1) ?? path
}

/** Display-only base ref: `origin/main` reads as `main`. */
function displayBaseRef(ref: string): string {
  return ref.startsWith('origin/') ? ref.slice(7) : ref
}

type SessionDrop = { id: string; position: WorkspaceSidebarDropPosition }

const TerminalRow = memo(function TerminalRow({
  terminal,
  workspaceExpanded,
  focused,
  inSplit,
  index,
  group,
  guide,
  dropPosition,
  setDrop,
  onReorder,
  onSelect,
}: {
  terminal: Terminal
  workspaceExpanded: boolean
  focused: boolean
  inSplit: boolean
  index: number
  group: readonly string[]
  guide: readonly ForkGuide[]
  dropPosition?: WorkspaceSidebarDropPosition
  setDrop: (drop: SessionDrop | null) => void
  onReorder: (ids: string[]) => void
  onSelect: (terminal: Terminal) => void
}) {
  const { t } = useI18n()
  const { session, visible } = useSidebarSession(terminal, workspaceExpanded)
  const presetLabel = providerLabel(terminal.preset, t)
  const displayName = sidebarSessionLabel(terminal, presetLabel, session?.fork ? { title: session.fork.name, firstPrompt: session.firstPrompt } : session)
  const forkHint = session?.fork && t('terminal:fork.sourceHint', { name: session.fork.parentLabel })
  const ordinal = String(index + 1).padStart(2, '0')

  function handleSessionDrop(event: React.DragEvent<HTMLDivElement>) {
    const source = getActiveTerminalDragId()
    if (!source || source === terminal.id || !hasTerminalDrag(event.dataTransfer)) return
    const from = group.indexOf(source)
    if (from < 0) return
    event.preventDefault()
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    const before = event.clientY < rect.top + rect.height / 2
    if (event.type === 'dragover') {
      event.dataTransfer.dropEffect = 'move'
      const position = before ? 'before' : 'after'
      if (position !== dropPosition) setDrop({ id: terminal.id, position })
      return
    }
    setDrop(null)
    if (readTerminalDragData(event.dataTransfer) !== source) return
    clearTerminalDragData(source)
    const target = index + (before ? 0 : 1)
    const insertion = from < target ? target - 1 : target
    if (insertion === from) return
    const ids = [...group]
    ids.splice(from, 1)
    ids.splice(insertion, 0, source)
    onReorder(ids)
  }

  const status = t(terminal.status === 'needs-approval' ? 'terminal:status.needs-approval'
    : terminal.status === 'needs-input' ? 'terminal:status.needs-input' : getTerminalStatusVisual(terminal.status).labelKey)
  const splitDescription = inSplit ? t('common:navigation.inSplit') : undefined
  const excerpt = session?.conversationPreview || session?.firstPrompt
  const details = [forkHint, session?.mainline && t('terminal:fork.preferred'), presetLabel !== displayName && presetLabel, status, session?.recentFile || terminal.cwd, splitDescription].filter(Boolean).join(' · ')
  return (
    <ThemedTooltip variant="sessionPreview" delayMs={200} disabled={!visible} label={
      <SidebarSessionPreview name={displayName} excerpt={excerpt} details={details} updatedAt={session?.updatedAt ?? terminal.updatedAt} />
    }>
    <div
      draggable
      role="button"
      tabIndex={0}
      aria-current={focused ? 'true' : undefined}
      aria-label={ordinal + ' ' + displayName}
      aria-description={excerpt ? excerpt + '\n' + details : forkHint || session?.mainline ? details : splitDescription}
      data-sidebar-terminal={terminal.id}
      data-fork-depth={forkHint ? guide.length : undefined}
      data-in-split={inSplit || undefined}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onSelect(terminal)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        event.stopPropagation()
        onSelect(terminal)
      }}
      data-drop-position={dropPosition}
      onDragStart={event => {
        event.stopPropagation()
        setTerminalDragData(event.dataTransfer, terminal.id)
        const row = event.currentTarget
        const image = document.createElement('div')
        image.className = styles.sessionDragImage
        image.setAttribute('aria-hidden', 'true')
        const icon = row.querySelector('[data-session-icon]')
        if (icon) image.append(icon.cloneNode(true))
        const label = document.createElement('span')
        label.className = styles.terminalName
        label.textContent = displayName
        image.append(label)
        document.body.append(image)
        event.dataTransfer.setDragImage(image, 12, 12)
        row.dataset.draggingSession = ''
        requestAnimationFrame(() => image.remove())
      }}
      onDragOver={handleSessionDrop}
      onDragLeave={event => {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
        if (dropPosition) setDrop(null)
      }}
      onDrop={handleSessionDrop}
      onDragEnd={event => {
        delete event.currentTarget.dataset.draggingSession
        clearTerminalDragData(terminal.id)
        setDrop(null)
      }}
      className={styles.terminalRow}
    >
      {guide.length > 0 ? <span className={styles.forkGuide} aria-hidden="true">
        {guide.map((segment, i) => <span key={i} data-segment={segment} />)}
      </span> : <span data-session-icon="" className="flex h-[18px] w-[18px] items-center justify-center">
        {forkHint ? <GitFork size={15} aria-hidden="true" /> : <TerminalPresetIcon
          preset={terminal.preset}
          alt={t('common:workspace.presetIconAlt', { preset: presetLabel })}
          className="h-4 w-4 shrink-0"
        />}
      </span>}
      <span aria-hidden="true" className={styles.terminalNumber}>{ordinal}</span>
      <span className={styles.terminalLabel}>
        <span className={styles.terminalName}>{displayName}</span>
        {session?.mainline && <Star className={styles.mainline} size={12} fill="currentColor" aria-hidden="true" />}
      </span>
      <span role="img" aria-label={t('common:workspace.terminalStatusTitle', { label: status })} className="flex">
        <TerminalStatusLight status={terminal.status} />
      </span>
      {forkHint && !guide.length && <span aria-hidden="true" className={styles.forkSource}>{forkHint}</span>}
    </div>
    </ThemedTooltip>
  )
})

function TerminalRows({ rows, workspaceExpanded, activeTerminalId, splitTerminalIds, scope, onReorder, onSelect }: {
  rows: Terminal[]
  workspaceExpanded: boolean
  activeTerminalId: string | null
  splitTerminalIds: ReadonlySet<string>
  scope: string
  onReorder: (scope: string, ids: string[]) => void
  onSelect: (terminal: Terminal) => void
}) {
  // The drag order only depends on IDs. A draft or status update should
  // replace the changed row without invalidating every other drag target.
  const selectIds = useShallow((list: Terminal[]) => list.map(row => row.id))
  const group = selectIds(rows)
  const guides = useSidebarForkGuides(group)
  const reorder = useCallback((ids: string[]) => onReorder(scope, ids), [scope, onReorder])
  const [drop, setDrop] = useState<SessionDrop | null>(null)
  return rows.map((terminal, index) => (
    <TerminalRow key={terminal.id} terminal={terminal} index={index} group={group} guide={guides[index]}
      dropPosition={drop?.id === terminal.id ? drop.position : undefined} setDrop={setDrop}
      workspaceExpanded={workspaceExpanded} focused={terminal.id === activeTerminalId}
      inSplit={splitTerminalIds.has(terminal.id)} onReorder={reorder} onSelect={onSelect} />
  ))
}

/** Quiet count; one summary indicator appears only when action is needed. */
function WorktreeTerminalBadge({ terminals }: { terminals: Terminal[] }) {
  const { t } = useI18n()
  if (terminals.length === 0) return null
  const activity = summarizeTerminalActivity(terminals)
  const attentionStatus = activity.needsApproval > 0 ? 'needs-approval'
    : activity.needsInput > 0 ? 'needs-input'
      : activity.errors > 0 ? 'error'
        : activity.degraded > 0 ? 'degraded' : null
  return (
    <ThemedTooltip
      label={t('common:workspace.terminalCountTitle', {
        total: activity.total,
        running: activity.running,
        attention: activity.needsAction > 0
          ? t('common:workspace.terminalCountAttentionSuffix', { count: activity.needsAction })
          : '',
        errors: activity.errors
          ? t('common:workspace.terminalCountErrorsSuffix', { count: activity.errors })
          : '',
      })}
    >
    <span
      className={styles.terminalCount}
    >
      <span>{activity.total}</span>
      {attentionStatus && <TerminalStatusLight status={attentionStatus} compact />}
    </span>
    </ThemedTooltip>
  )
}

function WorktreeSubList({
  workspaceId,
  workspaceExpanded,
  workspacePath,
  lastKeptBranch,
  terminals,
  activeTerminalId,
  splitTerminalIds,
  isActiveWorkspace,
  onDeleteRequest,
  onShipRequest,
  sessionOrders,
  onReorderSessions,
  onTerminalSelect,
}: {
  workspaceId: string
  workspacePath: string
  workspaceExpanded: boolean
  lastKeptBranch: string | null
  terminals: Terminal[]
  activeTerminalId: string | null
  splitTerminalIds: ReadonlySet<string>
  isActiveWorkspace: boolean
  onDeleteRequest: (worktree: WorktreeInfo) => void
  onShipRequest: (worktree: WorktreeInfo) => void
  sessionOrders: ReadonlyMap<string, string[]>
  onReorderSessions: (scope: string, ids: string[]) => void
  onTerminalSelect: (terminal: Terminal) => void
}) {
  const { t } = useI18n('terminal')
  const worktrees = useWorktreeStore((s) => s.worktreesByWorkspace[workspaceId] ?? EMPTY_WORKTREE_LIST)
  const activePath = useWorktreeStore((s) => s.activePaths[workspaceId] ?? workspacePath)
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const fetchWorktrees = useWorktreeStore((s) => s.fetchWorktrees)
  const preservedBranches = useWorktreeStore((s) => s.preservedBranches[workspaceId] ?? EMPTY_STRING_LIST)
  const deleteBranch = useWorktreeStore((s) => s.deleteBranch)
  const pendingCreations = useWorktreeStore((s) => s.pendingCreations[workspaceId] ?? EMPTY_PENDING_LIST)
  const retryCreation = useWorktreeStore((s) => s.retryCreation)
  const cancelCreation = useWorktreeStore((s) => s.cancelCreation)
  const [armingBranch, setArmingBranch] = useState<string | null>(null)
  const [branchError, setBranchError] = useState<string | null>(null)
  const [listedPath, setListedPath] = useState<string>()

  useEffect(() => {
    let watching = true
    void fetchWorktrees(workspaceId, workspacePath).then(() => {
      if (watching) setListedPath(workspacePath)
    })
    // Unmount (workspace removed) stops the main-side watch for this listing.
    // `list` re-arms it on every mount; external add/remove in between
    // arrives via the global `worktree.onChanged` subscription.
    return () => {
      watching = false
      void window.electron.worktree.unwatch(workspaceId, workspacePath).catch(() => {})
    }
  }, [fetchWorktrees, workspaceId, workspacePath])

  function renderSessions(list: Terminal[], worktree?: WorktreeInfo) {
    const scope = worktree && !worktree.isMain ? workspaceId + '/' + worktree.path : workspaceId
    return <TerminalRows rows={orderedSidebarSessions(list, sessionOrders.get(scope))} scope={scope}
      workspaceExpanded={workspaceExpanded} activeTerminalId={activeTerminalId} splitTerminalIds={splitTerminalIds}
      onReorder={onReorderSessions} onSelect={onTerminalSelect} />
  }

  // The main checkout stays visible even when alone so single-worktree
  // workspaces still show their branch/path row; the empty hint covers
  // non-git workspaces instead of hiding the whole section.
  if (worktrees.length === 0 && pendingCreations.length === 0 && preservedBranches.length === 0 && terminals.length > 0) {
    return <div>{renderSessions(terminals)}</div>
  }
  if (worktrees.length === 0 && pendingCreations.length === 0 && preservedBranches.length === 0) {
    if (worktrees === EMPTY_WORKTREE_LIST && listedPath !== workspacePath) {
      return <div className={styles.worktreeLoading} role="status">
        <span className="sr-only">{t('common:status.loading')}</span>
      </div>
    }
    return (
      <div>
        <div className="px-3 py-2 font-mono text-[11px] text-[var(--shell-dim)]">{t('common:workspace.terminal.empty')}</div>
      </div>
    )
  }

  const groups = groupTerminalsByWorktree(worktrees, terminals)

  const handleDeleteBranch = async (branch: string) => {
    if (armingBranch !== branch) {
      setArmingBranch(branch)
      setBranchError(null)
      return
    }
    setArmingBranch(null)
    try {
      await deleteBranch(workspaceId, workspacePath, branch, false)
    } catch {
      try {
        await deleteBranch(workspaceId, workspacePath, branch, true)
      } catch (err) {
        setBranchError(err instanceof Error ? err.message : String(err))
      }
    }
  }

  return (
    <div>
      {pendingCreations.map((pending) => (
        <div
          key={pending.id}
          className="mb-0.5 grid w-full grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-2 rounded-[3px] px-2 py-1.5"
          style={{ color: 'var(--shell-muted)' }}
        >
          <span className="flex h-[18px] w-[18px] items-center justify-center">
            <BranchIcon />
          </span>
          <span className="min-w-0">
            <span className="block truncate font-mono text-[11px]">{pending.name}</span>
            <span className="block truncate text-[9px]" style={{ color: pending.error ? 'var(--shell-diff-del)' : 'var(--shell-dim)' }}>
              {pending.error ?? t('terminal:worktree.creating')}
            </span>
          </span>
          {pending.error ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                void (async () => {
                  await retryCreation(workspaceId, workspacePath, pending.id)
                  const scopePath = useWorktreeStore.getState().activePaths[workspaceId] ?? workspacePath
                  if (useWorkspaceStore.getState().activeWorkspaceId === workspaceId) {
                    await refreshScopeFileTree(scopePath, true).catch(() => {})
                  }
                })()
              }}
              className="cursor-pointer"
              style={{ fontSize: 10, color: 'var(--shell-muted)', background: 'none', border: 'none', padding: 0 }}
            >
              {t('terminal:worktree.retry')}
            </button>
          ) : (
            <ThemedTooltip label={t('terminal:worktree.cancel')}>
            <button
              type="button"
              aria-label={t('terminal:worktree.cancel')}
              onClick={(event) => {
                event.stopPropagation()
                void cancelCreation(workspaceId, workspacePath, pending.id)
              }}
              className="cursor-pointer"
              style={{ fontSize: 12, color: 'var(--shell-dim)', background: 'none', border: 'none', padding: '0 2px' }}
            >
              ×
            </button>
            </ThemedTooltip>
          )}
        </div>
      ))}
      {groups.map(({ worktree, terminals: groupTerminals }) => {
        if (!worktree) return null
        const focused = activePath === worktree.path
        const expanded = folded[worktree.path] === undefined ? focused : !folded[worktree.path]
        const hasHiddenSplit = !expanded && groupTerminals.some(terminal => splitTerminalIds.has(terminal.id))
        const terminalsId = `branch-terminals-${workspaceId}-${encodeURIComponent(worktree.path)}`
        const count = <WorktreeTerminalBadge terminals={groupTerminals} />
        const selectBranch = () => {
          setFolded(state => ({ ...state, [worktree.path]: focused && expanded }))
          showProjectWorkspace()
          void activateWorkspaceScope(workspaceId, worktree.path)
        }
        return (
          <div key={worktree.id}>
            <ThemedTooltip label={`${worktreeDisplayName(worktree.path, worktree.branch)}${worktree.startFrom ? ` → ${displayBaseRef(worktree.startFrom)}` : ''} · ${worktree.path}`}>
            <div
              role="button"
              tabIndex={0}
              data-sidebar-action-row={!worktree.isMain || undefined}
              aria-label={worktree.path}
              aria-expanded={groupTerminals.length ? expanded : undefined}
              aria-current={focused && isActiveWorkspace ? 'true' : undefined}
              onClick={(event) => {
                event.stopPropagation()
                // worktree switch rescopes the file tree with a sweep — see weave:workspace-worktrees-scope
                selectBranch()
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                event.stopPropagation()
                selectBranch()
              }}
              className={`group/wt ${styles.worktreeRow}`}
            >
              <span className={styles.branchIcon}>
                {groupTerminals.length > 0 ? <button type="button" className={styles.disclosure} data-branch-disclosure={worktree.path}
                  aria-label={t('common:navigation.branchTerminals', { name: worktreeDisplayName(worktree.path, worktree.branch) })} aria-expanded={expanded}
                  data-split-descendant={hasHiddenSplit || undefined}
                  aria-description={hasHiddenSplit ? t('common:navigation.containsSplitTerminal') : undefined}
                  aria-controls={expanded ? terminalsId : undefined}
                  onClick={event => { event.stopPropagation(); setFolded(state => ({ ...state, [worktree.path]: expanded })) }}
                  onKeyDown={event => event.stopPropagation()}>
                  <BranchIcon />
                </button> : <BranchIcon />}
              </span>
              <span className="min-w-0">
                <span className={styles.worktreeName}>
                  {worktreeDisplayName(worktree.path, worktree.branch)}
                </span>
              </span>
              {worktree.isMain ? count : <SidebarActionMenu summary={count}
                label={`${worktreeDisplayName(worktree.path, worktree.branch)} · ${t('common:workspace.moreActions')}`}>
                {worktree.branch && <button type="button" onClick={() => onShipRequest(worktree)}>{t('terminal:worktree.shipAction')}</button>}
                <button type="button" data-danger="" onClick={() => onDeleteRequest(worktree)}>{t('terminal:worktree.deleteTitle')}</button>
              </SidebarActionMenu>}
            </div>
            </ThemedTooltip>
            {expanded && groupTerminals.length > 0 && (
              <div id={terminalsId} className={styles.terminalGroup}>
                {renderSessions(groupTerminals, worktree)}
              </div>
            )}
          </div>
        )
      })}
      {terminals.length === 0 && (
        <div className="px-3 py-2 font-mono text-[11px] text-[var(--shell-dim)]">{t('common:workspace.terminal.empty')}</div>
      )}
      {lastKeptBranch && (
        <div style={{ fontSize: 10, color: 'var(--shell-muted)', padding: '4px 8px', lineHeight: 1.6 }}>
          {t('terminal:worktree.branchKept', { branch: lastKeptBranch })}
        </div>
      )}
      {preservedBranches.length > 0 && (
        <div style={{ padding: '2px 8px 4px' }}>
          <div style={{ fontSize: 9.5, color: 'var(--shell-dim)', marginBottom: 3 }}>
            {t('terminal:worktree.preservedTitle')}
          </div>
          {preservedBranches.map((branch) => (
            <div key={branch} className="flex items-center" style={{ gap: 6, padding: '2px 0' }}>
              <span
                className="flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
                style={{ fontFamily: "'SF Mono', monospace", fontSize: 10, color: 'var(--shell-dim)' }}
              >
                {branch}
              </span>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  void handleDeleteBranch(branch)
                }}
                className="cursor-pointer"
                style={{ fontSize: 10, color: armingBranch === branch ? 'var(--shell-diff-del)' : 'var(--shell-dim)', background: 'none', border: 'none', padding: 0 }}
              >
                {t('terminal:worktree.deleteBranch')}
              </button>
            </div>
          ))}
          {branchError && (
            <div style={{ fontSize: 10, color: 'var(--shell-diff-del)', lineHeight: 1.6 }}>{branchError}</div>
          )}
        </div>
      )}
    </div>
  )
}

// Keep the scroll position and worktree watcher after the first disclosure.
function useSidebarContentMounted(open: boolean) {
  const [mounted, setMounted] = useState(open)
  useEffect(() => {
    if (open && !mounted) startTransition(() => setMounted(true))
  }, [mounted, open])
  return mounted
}

function WorkspaceChildren({ id, open, children }: { id: string; open: boolean; children: React.ReactNode }) {
  const mounted = useSidebarContentMounted(open)
  return <div id={id} className={styles.workspaceChildList} aria-hidden={!open}
    aria-busy={open && !mounted || undefined} {...(!open ? { inert: '' } : {})}>
    <div className="min-h-0 overflow-hidden">
      <div className={styles.workspaceChildren}>{mounted && children}</div>
    </div>
  </div>
}

// weave:agent-superagent-entry — keep work feed updates local to this row.
function SuperAgentEntry({ current, compact, onSelect }: { current: boolean; compact: boolean; onSelect?: () => void }) {
  const { t } = useI18n()
  const activeSession = useWorkspaceStore(s => !!s.activeTerminalId && !!s.paneTree)
  const paired = useWorkbenchNavigation(s => !!s.superAgentSide)
  const canSplit = activeSession && !paired && !current
  const work = useWorkContext()
  let pending = 0
  let running = false
  for (const view of work?.views ?? []) {
    const state = boardState(view)
    if (workerRequest({ state, view })) pending++
    if (state === 'running' || state === 'starting' || state === 'checking') running = true
  }
  const label = pending ? 'SuperAgent · ' + t('janus:board.awaiting', { count: pending }) : 'SuperAgent'
  return <ThemedTooltip label={canSplit ? t('terminal:tab.pairAgentHint') : label} placement="left" disabled={!compact && !canSplit}>
    <Button variant="plain" className={styles.navRow} data-superagent-entry="" aria-label={label}
      draggable={canSplit} data-in-split={paired || undefined}
      onDragStart={event => {
        if (!canSplit) return
        event.stopPropagation()
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(SUPERAGENT_DRAG_TYPE, 'superagent')
      }}
      data-state={pending ? 'pending' : running ? 'running' : 'idle'} aria-current={current ? 'page' : undefined}
      onClick={event => {
        if (canSplit && event.shiftKey) splitSuperAgent('right')
        else openSuperAgent()
        onSelect?.()
      }}>
      <JanusIcon /><span data-sidebar-label>SuperAgent</span>
      {pending > 0 && <span className={styles.agentCount} aria-hidden="true">{pending}</span>}
    </Button>
  </ThemedTooltip>
}

export function Sidebar({ layout }: { layout?: WorkspaceSidebarLayout }) {
  const visible = layout?.visible ?? true
  const compact = layout?.compact ?? false
  const hidden = !visible && !compact
  const closeOverlay = layout?.closeOverlay
  const treeMounted = useSidebarContentMounted(visible)
  const { t } = useI18n()
  // P5: useShallow 细粒度订阅，避免整 store 任意变化带动整个侧栏重渲染
  const { workspaces, activeWorkspaceId, terminals, activeTerminalId, terminalSnapshots, setWorkspaces, setActiveWorkspace, addWorkspace, removeWorkspace } =
    useWorkspaceStore(
      useShallow((s) => ({
        workspaces: s.workspaces,
        activeWorkspaceId: s.activeWorkspaceId,
        terminals: s.terminals,
        activeTerminalId: s.activeTerminalId,
        terminalSnapshots: s.terminalSnapshots,
        setWorkspaces: s.setWorkspaces,
        setActiveWorkspace: s.setActiveWorkspace,
        addWorkspace: s.addWorkspace,
        removeWorkspace: s.removeWorkspace,
      }))
    )
  const sidebarTerminals = useMemo(() => workspaces.flatMap(ws =>
    ws.id === activeWorkspaceId ? terminals : terminalSnapshots[ws.id]?.terminals ?? []
  ), [workspaces, activeWorkspaceId, terminals, terminalSnapshots])
  const orderedWorkspaces = useMemo(() => sortWorkspaceSidebar(workspaces), [workspaces])
  const tourActive = useOnboardingStore(s => s.view === 'tour')
  useEffect(() => {
    const refresh = () => {
      const path = getActiveScopePath()
      if (!path) return
      invalidateEditorFileCache(path)
      useWorkspaceStore.setState({ fileTree: [], activeFilePath: null })
      void loadWorkspaceFileTree(path, () => getActiveScopePath() === path, { visualTransition: true }).catch(() => {})
    }
    window.addEventListener('janusx:workspace-data-changed', refresh)
    return () => window.removeEventListener('janusx:workspace-data-changed', refresh)
  }, [])
  const setLoadState = useAppStore((s) => s.setLoadState)
  const page = useWorkbenchNavigation(s => s.page)
  const superAgentEnabled = useSuperAgentEnabled()
  const superAgent = useWorkbenchNavigation(s => s.superAgent) && superAgentEnabled
  const settingsOpen = useWorkbenchNavigation(s => s.settings !== null)
  const { navigate, openSettings, closeSettings } = useWorkbenchNavigation.getState()
  const launcher = useSessionLauncherRequest(activeWorkspaceId)
  const compactLauncher = launcher?.compact
  const hasWorkspacePanes = useWorkspaceStore(s => s.paneTree !== null)
  const paired = useWorkbenchNavigation(s => !!s.superAgentSide)
  const splitTerminalIds = useWorkspaceStore(useShallow(s =>
    paired && s.paneTree?.type === 'leaf' && s.activeTerminalId
      ? new Set([s.activeTerminalId]) : getVisibleSplitTerminalIds(s.paneTree)))
  const splitWorkspaceIds = useMemo(() => new Set(
    sidebarTerminals.filter(terminal => splitTerminalIds.has(terminal.id)).map(terminal => terminal.workspaceId)
  ), [sidebarTerminals, splitTerminalIds])
  const runConfigOpen = useWorkbenchNavigation(s => s.runConfig !== null)
  const readerOpen = useWorkbenchNavigation(s => s.sessionReader !== null)
  const blueprintAvailable = useExtensionViews().some(view => view.id === WORKSPACE_BLUEPRINT && view.location === 'workspace')
  const blueprintSelected = useGlobalToolsStore(state => !state.collapsed && hasSelectedExtension(state.paneTree, WORKSPACE_BLUEPRINT))
  const toolsCompact = useAuxiliaryPanelsStore(state => state.toolsCompact)
  const detailOpen = settingsOpen || runConfigOpen || readerOpen
  const visibleTerminalId = page === 'workspace' && !superAgent && !detailOpen && !launcher?.besideAgent ? activeTerminalId : null
  useEffect(() => {
    if (visibleTerminalId) useRecentSessions.getState().visit(terminalRecentKey(visibleTerminalId))
  }, [visibleTerminalId])

  const branchOf = (terminal: Terminal) => groupTerminalsByWorktree(
    useWorktreeStore.getState().worktreesByWorkspace[terminal.workspaceId] ?? EMPTY_WORKTREE_LIST, [terminal],
  ).find(group => group.terminals.length)?.worktree?.branch ?? undefined

  const expandedWorkspaceIds = useAppStore(s => s.expandedWorkspaceIds)
  const collapsedGroupIds = useAppStore(s => s.collapsedGroupIds)
  const setExpandedWorkspaceIds = useAppStore(s => s.setExpandedWorkspaceIds)
  const setCollapsedGroupIds = useAppStore(s => s.setCollapsedGroupIds)
  const [deleteTarget, setDeleteTarget] = useState<Workspace | null>(null)
  const [deleteStatus, setDeleteStatus] = useState<'pending' | 'failed' | null>(null)
  const [composerTarget, setComposerTarget] = useState<Workspace | null>(null)
  const [shipTarget, setShipTarget] = useState<{
    workspace: Workspace
    worktree: WorktreeInfo
  } | null>(null)
  const [worktreeDeleteTarget, setWorktreeDeleteTarget] = useState<{
    workspace: Workspace
    worktree: WorktreeInfo
  } | null>(null)
  const [lastKeptBranchByWorkspace, setLastKeptBranchByWorkspace] = useState<Record<string, string>>({})
  const [draggedWorkspaceId, setDraggedWorkspaceId] = useState<string | null>(null)
  const [dropIntent, setDropIntent] = useState<WorkspaceDropIntent | null>(null)
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [groupNameDraft, setGroupNameDraft] = useState('')
  const suppressClickRef = useRef<string | null>(null)
  const draggedWorkspaceIdRef = useRef<string | null>(null)
  const dropIntentRef = useRef<WorkspaceDropIntent | null>(null)
  const groupHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const groupHoverTargetRef = useRef<string | null>(null)
  const layoutSaveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const skipRenameBlurRef = useRef(false)

  const groupMembersById = useMemo(() => {
    const groups = new Map<string, Workspace[]>()
    for (const workspace of orderedWorkspaces) {
      const id = workspace.sidebarGroup?.id
      if (!id) continue
      const members = groups.get(id) ?? []
      members.push(workspace)
      groups.set(id, members)
    }
    return groups
  }, [orderedWorkspaces])

  useEffect(() => {
    const openCandidate = (event: Event) => {
      const detail = (event as CustomEvent<JanusProjectCandidate>).detail
      const workspace = workspaces.find((item) => item.id === detail?.workspaceId)
      if (!workspace || !detail) return
      useWorkbenchNavigation.getState().openRunConfig({
        workspaceId: workspace.id, workspaceRoot: workspace.path, projectPath: detail.projectPath,
        projectRelativePath: detail.relativePath, candidateConfig: detail.config,
      })
    }
    window.addEventListener(JANUS_PROJECT_CANDIDATE_EVENT, openCandidate)
    return () => window.removeEventListener(JANUS_PROJECT_CANDIDATE_EVENT, openCandidate)
  }, [workspaces])

  useEffect(() => () => {
    if (groupHoverTimerRef.current) clearTimeout(groupHoverTimerRef.current)
  }, [])

  const fetchWorktreeIdentity = useWorktreeStore((s) => s.fetchIdentity)
  useEffect(() => {
    for (const workspace of orderedWorkspaces) {
      if (workspace.path) void fetchWorktreeIdentity(workspace.path)
    }
  }, [orderedWorkspaces, fetchWorktreeIdentity])

  // Creation submits close the composer at once; the progress row must be
  // visible, so expand arriving workspaces automatically exactly once.
  const expandRequests = useWorktreeStore((s) => s.expandRequests)
  const expandRequestsRef = useRef<Record<string, number>>({})
  useEffect(() => {
    const seen = expandRequestsRef.current
    let changed = false
    for (const [workspaceId, count] of Object.entries(expandRequests)) {
      if ((seen[workspaceId] ?? 0) < count) {
        changed = true
        setExpandedWorkspaceIds((current) =>
          current.includes(workspaceId) ? current : [...current, workspaceId],
        )
      }
    }
    if (changed) expandRequestsRef.current = { ...expandRequests }
  }, [expandRequests, setExpandedWorkspaceIds])

  const handleAddWorkspace = useCallback(async () => {
    try {
      const workspace = await chooseAndCreateWorkspace()
      if (!workspace) return
      showProjectWorkspace()
      addWorkspace(workspace)
      setActiveWorkspace(workspace.id)
      setLoadState('no-terminal')
      await loadWorkspaceFileTree(workspace.path, () => getActiveScopePath() === workspace.path, { visualTransition: true }).catch(() => {})
    } catch (err) {
      console.error('Failed to create workspace:', err)
    }
  }, [addWorkspace, setActiveWorkspace, setLoadState])

  const persistWorkspaceLayout = useCallback((nextWorkspaces: Workspace[]) => {
    setWorkspaces(nextWorkspaces)
    layoutSaveQueueRef.current = layoutSaveQueueRef.current
      .then(async () => {
        await Promise.all(nextWorkspaces.map((workspace) => window.electron.workspace.update(workspace.id, {
          sidebarOrder: workspace.sidebarOrder,
          sidebarGroup: workspace.sidebarGroup,
        })))
      })
      .catch((error) => {
        console.error('Failed to persist workspace sidebar layout:', error)
      })
  }, [setWorkspaces])

  const updateWorkspaceLayout = useCallback((
    update: (current: Workspace[]) => Workspace[],
  ): boolean => {
    const current = sortWorkspaceSidebar(useWorkspaceStore.getState().workspaces)
    const next = normalizeWorkspaceSidebarLayout(update(current))
    if (workspaceSidebarLayoutsEqual(current, next)) return false
    persistWorkspaceLayout(next)
    return true
  }, [persistWorkspaceLayout])

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || deleteStatus === 'pending') return
    setDeleteStatus('pending')
    try {
      const result = await window.electron.workspace.delete(deleteTarget.id)
      if (!result.success) {
        setDeleteStatus('failed')
        return
      }
      removeWorkspace(deleteTarget.id)
      updateWorkspaceLayout((current) => current)
      if (useWorkspaceStore.getState().workspaces.length === 0) {
        setLoadState('no-workspace')
        useWorkspaceStore.setState({
          fileTree: [],
          terminals: [],
          activeTerminalId: null,
          paneTree: null,
          focusedPaneId: null,
          focusedTabId: null,
        })
      }
      setDeleteTarget(null)
      setDeleteStatus(null)
    } catch (err) {
      console.error('Failed to delete workspace:', err)
      setDeleteStatus('failed')
    }
  }, [deleteTarget, deleteStatus, removeWorkspace, setLoadState, updateWorkspaceLayout])

  const handleSelect = useCallback(
    async (id: string, revealChildren = false) => {
      if (suppressClickRef.current === id) {
        suppressClickRef.current = null
        return
      }
      showProjectWorkspace()
      if (revealChildren) setExpandedWorkspaceIds(current => current.includes(id) ? current : [...current, id])
      setActiveWorkspace(id)
      // 根据目标工作区是否有终端来设置状态
      const stateAfterSwitch = useWorkspaceStore.getState()
      setLoadState(stateAfterSwitch.terminals.length > 0 ? 'terminal-active' : 'no-terminal')
      // 加载文件树(统一入口,带工作区未再切换的竞态守卫;目标为 worktree scope)
      const ws = workspaces.find((w) => w.id === id)
      if (!ws) return
      const scopePath = getScopePathForWorkspace(id, ws.path)
      invalidateEditorFileCache(scopePath)
      await loadWorkspaceFileTree(scopePath, () => getActiveScopePath() === scopePath, { visualTransition: true }).catch((err) => {
        console.error('Failed to load file tree:', err)
      })
    },
    [setActiveWorkspace, setExpandedWorkspaceIds, setLoadState, workspaces]
  )

  const handleToggleWorkspaceExpand = useCallback((id: string) => {
    setExpandedWorkspaceIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    )
  }, [setExpandedWorkspaceIds])

  const handleTerminalSelect = useCallback((terminal: Terminal) => {
    closeOverlay?.()
    selectWorkspaceTerminal(terminal)
  }, [closeOverlay])

  // Keep manual order above collapsible branches, separate from pane tabs and recent visits.
  const localOrder = useState(() => new Map<string, string[]>())
  const [sessionOrders, setSessionOrders] = layout?.sessionOrder ?? localOrder
  const reorderSessions = useCallback((scope: string, ids: string[]) => {
    setSessionOrders(current => new Map(current).set(scope, ids))
  }, [setSessionOrders])

  const setDropIntentValue = useCallback((intent: WorkspaceDropIntent | null) => {
    dropIntentRef.current = intent
    setDropIntent(intent)
  }, [])

  const clearGroupHover = useCallback(() => {
    if (groupHoverTimerRef.current) {
      clearTimeout(groupHoverTimerRef.current)
      groupHoverTimerRef.current = null
    }
    groupHoverTargetRef.current = null
  }, [])

  const resetWorkspaceDrag = useCallback(() => {
    clearGroupHover()
    // A drop can remount the dragged row before it receives dragend.
    const sourceId = draggedWorkspaceIdRef.current
    if (sourceId) {
      window.setTimeout(() => {
        if (suppressClickRef.current === sourceId) suppressClickRef.current = null
      }, 0)
    }
    draggedWorkspaceIdRef.current = null
    setDraggedWorkspaceId(null)
    setDropIntentValue(null)
  }, [clearGroupHover, setDropIntentValue])

  const handleWorkspaceDragStart = useCallback((workspace: Workspace, event: React.DragEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest('button, input')) {
      event.preventDefault()
      return
    }
    clearGroupHover()
    draggedWorkspaceIdRef.current = workspace.id
    setDraggedWorkspaceId(workspace.id)
    suppressClickRef.current = workspace.id
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(WORKSPACE_DRAG_TYPE, workspace.id)
    event.dataTransfer.setData('text/plain', workspace.id)
    event.dataTransfer.setDragImage(event.currentTarget, 18, 14)
  }, [clearGroupHover])

  const handleWorkspaceDragOver = useCallback((target: Workspace, event: React.DragEvent<HTMLDivElement>) => {
    const sourceId = draggedWorkspaceIdRef.current || event.dataTransfer.getData(WORKSPACE_DRAG_TYPE)
    if (!sourceId) return
    if (sourceId === target.id) {
      clearGroupHover()
      setDropIntentValue(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'

    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientY - rect.top) / Math.max(rect.height, 1)
    if (ratio < 0.25 || ratio > 0.75) {
      clearGroupHover()
      setDropIntentValue({ mode: ratio < 0.25 ? 'before' : 'after', targetId: target.id })
      return
    }

    const currentIntent = dropIntentRef.current
    if (currentIntent?.targetId === target.id && (currentIntent.mode === 'group-pending' || currentIntent.mode === 'group')) return
    clearGroupHover()
    groupHoverTargetRef.current = target.id
    setDropIntentValue({ mode: 'group-pending', targetId: target.id })
    groupHoverTimerRef.current = setTimeout(() => {
      groupHoverTimerRef.current = null
      if (!draggedWorkspaceIdRef.current || groupHoverTargetRef.current !== target.id) return
      setDropIntentValue({ mode: 'group', targetId: target.id })
    }, GROUP_HOVER_DELAY)
  }, [clearGroupHover, setDropIntentValue])

  const handleGroupDragOver = useCallback((targetId: string, event: React.DragEvent<HTMLDivElement>) => {
    const sourceId = draggedWorkspaceIdRef.current || event.dataTransfer.getData(WORKSPACE_DRAG_TYPE)
    if (!sourceId) return
    if (sourceId === targetId) {
      clearGroupHover()
      setDropIntentValue(null)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    clearGroupHover()
    setDropIntentValue({ mode: 'group', targetId })
  }, [clearGroupHover, setDropIntentValue])

  const handleBoundaryDragOver = useCallback((boundary: WorkspaceSidebarBoundary, event: React.DragEvent<HTMLDivElement>) => {
    if (!draggedWorkspaceIdRef.current) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    clearGroupHover()
    setDropIntentValue({ mode: boundary, targetId: null })
  }, [clearGroupHover, setDropIntentValue])

  const handleWorkspaceDrop = useCallback((target: Workspace, event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const sourceId = draggedWorkspaceIdRef.current || event.dataTransfer.getData(WORKSPACE_DRAG_TYPE)
    const intent = dropIntentRef.current
    if (!sourceId || sourceId === target.id || !intent || intent.targetId !== target.id) {
      resetWorkspaceDrag()
      return
    }

    if (intent.mode === 'group') {
      const currentTarget = useWorkspaceStore.getState().workspaces.find((workspace) => workspace.id === target.id)
      if (currentTarget) {
        const group = currentTarget.sidebarGroup ?? {
          id: createWorkspaceSidebarGroupId(),
          name: nextWorkspaceSidebarGroupName(useWorkspaceStore.getState().workspaces),
        }
        updateWorkspaceLayout((current) => groupWorkspaceInSidebar(current, sourceId, target.id, group))
        if (!currentTarget.sidebarGroup) {
          setCollapsedGroupIds((current) => current.filter((id) => id !== group.id))
          setGroupNameDraft(group.name)
          setRenamingGroupId(group.id)
        }
      }
      resetWorkspaceDrag()
      return
    }

    const targetRect = event.currentTarget.getBoundingClientRect()
    const position: WorkspaceSidebarDropPosition = intent.mode === 'group-pending'
      ? event.clientY < targetRect.top + targetRect.height / 2
        ? 'before'
        : 'after'
      : intent.mode
    updateWorkspaceLayout((current) => moveWorkspaceInSidebar(current, sourceId, target.id, position))
    resetWorkspaceDrag()
  }, [resetWorkspaceDrag, updateWorkspaceLayout, setCollapsedGroupIds])

  const handleBoundaryDrop = useCallback((boundary: WorkspaceSidebarBoundary, event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const sourceId = draggedWorkspaceIdRef.current || event.dataTransfer.getData(WORKSPACE_DRAG_TYPE)
    if (sourceId) updateWorkspaceLayout((current) => moveWorkspaceToSidebarBoundary(current, sourceId, boundary))
    resetWorkspaceDrag()
  }, [resetWorkspaceDrag, updateWorkspaceLayout])

  const handleWorkspaceListDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!draggedWorkspaceIdRef.current && !getActiveTerminalDragId()) return
    const rect = event.currentTarget.getBoundingClientRect()
    const edge = 28
    if (event.clientY < rect.top + edge) event.currentTarget.scrollTop -= 12
    else if (event.clientY > rect.bottom - edge) event.currentTarget.scrollTop += 12
  }, [])

  const handleWorkspaceKeyDown = useCallback((workspace: Workspace, event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault()
      const expand = event.key === 'ArrowRight'
      setExpandedWorkspaceIds(current => {
        if (current.includes(workspace.id) === expand) return current
        return expand ? [...current, workspace.id] : current.filter(id => id !== workspace.id)
      })
      return
    }
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    void handleSelect(workspace.id, true)
  }, [handleSelect, setExpandedWorkspaceIds])

  const startRenamingGroup = useCallback((group: WorkspaceSidebarGroup) => {
    setCollapsedGroupIds((current) => current.filter((id) => id !== group.id))
    setGroupNameDraft(group.name)
    setRenamingGroupId(group.id)
  }, [setCollapsedGroupIds])

  const commitGroupRename = useCallback((groupId: string) => {
    if (skipRenameBlurRef.current) {
      skipRenameBlurRef.current = false
      return
    }
    const name = groupNameDraft.trim()
    setRenamingGroupId(null)
    setGroupNameDraft('')
    if (name) updateWorkspaceLayout((current) => renameWorkspaceSidebarGroup(current, groupId, name))
  }, [groupNameDraft, updateWorkspaceLayout])

  const handleGroupNameKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      event.currentTarget.blur()
      return
    }
    if (event.key !== 'Escape') return
    event.preventDefault()
    skipRenameBlurRef.current = true
    setRenamingGroupId(null)
    setGroupNameDraft('')
    event.currentTarget.blur()
  }, [])

  const handleRunConfiguration = useCallback((workspace: Workspace) => {
    useWorkbenchNavigation.getState().openRunConfig({
      workspaceId: workspace.id, workspaceRoot: workspace.path, projectPath: workspace.path,
    })
    closeOverlay?.()
  }, [closeOverlay])

  const handleRemoveFromGroup = useCallback((workspaceId: string) => {
    updateWorkspaceLayout((current) => removeWorkspaceFromSidebarGroup(current, workspaceId))
  }, [updateWorkspaceLayout])

  const handleClearGroup = useCallback((groupId: string) => {
    updateWorkspaceLayout((current) => clearWorkspaceSidebarGroup(current, groupId))
  }, [updateWorkspaceLayout])

  const handleRelocate = (workspace: Workspace) => {
    void window.electron.workspaceStorage?.data().then(async items => {
      const item = items.find(item => item.workspaceIds.includes(workspace.id))
      if (item) await relocateWorkspaceData(item, t('storage:maintenance.mismatch'), t('storage:maintenance.addNew'), t('storage:maintenance.cancel'))
    }).catch(error => { void window.electron.dialog.showMessageBox({ message: String(error), buttons: ['OK'] }) })
  }

  const dropTargetGroupId = dropIntent?.targetId
    ? orderedWorkspaces.find((workspace) => workspace.id === dropIntent.targetId)?.sidebarGroup?.id ?? null
    : null
  const activeWorkspace = orderedWorkspaces.find(workspace => workspace.id === activeWorkspaceId)

  function renderWorkspace(ws: Workspace) {
    const isActive = ws.id === activeWorkspaceId
    const blueprintCurrent = isActive && blueprintSelected && !toolsCompact && page === 'workspace' && !detailOpen
    const group = ws.sidebarGroup
    const workspaceTerminals = (isActive ? terminals : terminalSnapshots[ws.id]?.terminals ?? []).filter(
      (terminal) => terminal.workspaceId === ws.id
    )
    const isExpanded = expandedWorkspaceIds.includes(ws.id)
    const hasHiddenSplit = !isExpanded && splitWorkspaceIds.has(ws.id)
    const terminalCount = workspaceTerminals.length
    const isDragged = draggedWorkspaceId === ws.id
    const isDropBefore = dropIntent?.targetId === ws.id && dropIntent.mode === 'before'
    const isDropAfter = dropIntent?.targetId === ws.id && dropIntent.mode === 'after'
    const isGroupPending = dropIntent?.targetId === ws.id && dropIntent.mode === 'group-pending'
    const isGroupTarget = dropIntent?.targetId === ws.id && dropIntent.mode === 'group'
    return (
      <div key={ws.id} className={`relative mb-px${group ? ' ml-2 pl-1.5' : ''}`}>
        {group && (
          <div className="pointer-events-none absolute bottom-0 left-0 top-0 w-px bg-[color-mix(in_srgb,_var(--surface-tint)_7.5%,_transparent)]" />
        )}
        <div
          draggable
          data-sidebar-action-row=""
          tabIndex={0}
          role="button"
          aria-current={isActive ? 'true' : undefined}
          aria-label={t('common:workspace.wsAriaLabel', { name: ws.name })}
          aria-keyshortcuts="ArrowLeft ArrowRight Shift+F10"
          onClick={() => handleSelect(ws.id, true)}
          onKeyDown={(event) => handleWorkspaceKeyDown(ws, event)}
          onDragStart={(event) => handleWorkspaceDragStart(ws, event)}
          onDragOver={(event) => handleWorkspaceDragOver(ws, event)}
          onDrop={(event) => handleWorkspaceDrop(ws, event)}
          onDragEnd={resetWorkspaceDrag}
          className={`ws group/ws ${styles.workspaceRow}`}
          style={{
            background: isGroupTarget
              ? 'color-mix(in srgb, var(--interaction-accent) 10%, transparent)'
              : isGroupPending
                ? 'var(--shell-hover)'
                : undefined,
            opacity: isDragged ? 0.42 : 1,
            boxShadow: isGroupTarget
              ? 'inset 0 0 0 1px color-mix(in srgb, var(--interaction-accent) 48%, transparent), 0 0 12px color-mix(in srgb, var(--interaction-accent) 8%, transparent)'
              : isGroupPending
                ? 'inset 0 0 0 1px color-mix(in srgb, var(--surface-tint) 7%, transparent)'
                : 'none',
          }}
        >
          {isDropBefore && (
            <div className="pointer-events-none absolute -top-px inset-x-1 h-0.5 rounded bg-[var(--interaction-accent)] shadow-[0_0_7px_color-mix(in_srgb,_var(--interaction-accent)_70%,_transparent)]" />
          )}
          {isDropAfter && (
            <div className="pointer-events-none absolute -bottom-px inset-x-1 h-0.5 rounded bg-[var(--interaction-accent)] shadow-[0_0_7px_color-mix(in_srgb,_var(--interaction-accent)_70%,_transparent)]" />
          )}
          <ThemedTooltip label={t(isExpanded ? 'common:workspace.terminalListCollapseShort' : 'common:workspace.terminalListExpandShort')}>
            <button
              type="button"
              draggable={false}
              aria-label={isExpanded ? t('common:workspace.terminalListCollapse', { name: ws.name, count: terminalCount }) : t('common:workspace.terminalListExpand', { name: ws.name, count: terminalCount })}
              aria-expanded={isExpanded}
              data-split-descendant={hasHiddenSplit || undefined}
              aria-description={hasHiddenSplit ? t('common:navigation.containsSplitTerminal') : undefined}
              aria-controls={`workspace-terminals-${ws.id}`}
              onPointerDown={(event) => event.stopPropagation()}
              onDragStart={(event) => {
                event.preventDefault()
                event.stopPropagation()
              }}
              onClick={(event) => {
                event.stopPropagation()
                handleToggleWorkspaceExpand(ws.id)
              }}
              className={styles.workspaceDisclosure}
            >
              <Folder size={18} strokeWidth={1.6} className={styles.folderClosed} aria-hidden="true" />
              <FolderOpen size={18} strokeWidth={1.6} className={styles.folderOpen} aria-hidden="true" />
            </button>
          </ThemedTooltip>
          <ThemedTooltip label={t('common:workspace.wsTitle', { prefix: group ? `${group.name} · ` : '', name: ws.name })}>
            <span className={styles.workspaceName}>{ws.name}</span>
          </ThemedTooltip>
          {isExternalWorkspaceRuntime(ws.runtime) && <span
            data-runtime-kind={ws.runtime.kind}
            title={ws.runtime.kind === 'wsl' ? ws.runtime.distro : ws.runtime.host}
            className="shrink-0 text-[9px] font-mono"
            style={{ color: 'var(--shell-muted)' }}
          >{ws.runtime.kind.toUpperCase()}</span>}
          {blueprintAvailable && <ThemedTooltip label={t('common:workbench.blueprint')}>
            <button type="button" className={styles.blueprintButton} data-workspace-blueprint={ws.id}
              aria-label={`${t('common:workbench.blueprint')} · ${ws.name}`}
              aria-current={blueprintCurrent || undefined} draggable={false}
              onPointerDown={event => event.stopPropagation()} onDragStart={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation()
                closeOverlay?.()
                if (!isActive) setActiveWorkspace(ws.id)
                openGlobalTool(() => { openExtensionView(WORKSPACE_BLUEPRINT) })
              }}>
              <WorkbenchIcon id="blueprint" size={15} />
            </button>
          </ThemedTooltip>}
          <SidebarActionMenu label={t('common:workspace.moreActions')} onOpen={resetWorkspaceDrag}>
            <button type="button" onClick={() => handleRunConfiguration(ws)}>{t('common:workspace.runConfiguration')}</button>
            {!isExternalWorkspaceRuntime(ws.runtime) && <button type="button" onClick={() => openLocalIntegrations(ws.id)}>{t('integrations:title')}</button>}
            <button type="button" onClick={() => setComposerTarget(ws)}>{t('common:workspace.createWorktree')}</button>
            <WorkspaceHostedMenuItem workspacePath={ws.path} onSelect={() => { void handleSelect(ws.id) }} />
            <button type="button" onClick={() => handleRelocate(ws)}>{t('storage:maintenance.relocate')}</button>
            {group && <>
              <hr />
              <button type="button" onClick={() => startRenamingGroup(group)}>{t('common:workspace.renameGroup')}</button>
              <button type="button" onClick={() => handleRemoveFromGroup(ws.id)}>{t('common:workspace.removeFromGroup')}</button>
            </>}
            <hr />
            <button type="button" data-danger="" onClick={() => setDeleteTarget(ws)}>{t('common:workspace.deleteWorkspace')}</button>
          </SidebarActionMenu>
        </div>
        <WorkspaceChildren id={`workspace-terminals-${ws.id}`} open={isExpanded}>
          <WorktreeSubList
            workspaceExpanded={isExpanded}
            workspaceId={ws.id}
            workspacePath={ws.path}
            lastKeptBranch={lastKeptBranchByWorkspace[ws.id] ?? null}
            terminals={workspaceTerminals}
            activeTerminalId={visibleTerminalId}
            splitTerminalIds={splitTerminalIds}
            isActiveWorkspace={isActive}
            onDeleteRequest={(worktree) => setWorktreeDeleteTarget({ workspace: ws, worktree })}
            onShipRequest={(worktree) => setShipTarget({ workspace: ws, worktree })}
            sessionOrders={sessionOrders}
            onReorderSessions={reorderSessions}
            onTerminalSelect={handleTerminalSelect}
          />
        </WorkspaceChildren>
      </div>
    )
  }

  return (
    <aside
      className={`workspace-sidebar flex flex-col overflow-hidden ${styles.sidebar}`}
      id="workspace-sidebar-content"
      data-collapsed={!visible}
      data-compact={compact || undefined}
      data-floating={layout?.narrow || undefined}
      aria-hidden={hidden}
      {...(hidden ? { inert: '' } : {})}
      {...layout?.panelProps}
      onKeyDown={handleSidebarMenuShortcut}
      aria-label={t('common:workspace.ariaLabel')}
    >
      <nav className={styles.mainNav} aria-label={t('common:navigation.label')}>
        <ThemedTooltip label={t('common:navigation.newSession')} placement="left" disabled={!compact}>
          <button type="button" className={styles.navRow} aria-label={t('common:navigation.newSession')}
            data-new-session-entry="" data-onboarding="new-terminal" aria-haspopup={!superAgent && !paired && terminals.some(item => item.workspaceId === activeWorkspaceId) ? 'dialog' : undefined}
            aria-expanded={compactLauncher || launcher?.besideAgent || undefined}
            aria-current={!superAgent && !launcher?.besideAgent && !detailOpen && page === 'workspace' && !hasWorkspacePanes && (launcher || !blueprintSelected || toolsCompact) ? 'page' : undefined}
            onClick={() => {
              if (compactLauncher) navigate('workspace')
              else openSessionLauncher()
              closeOverlay?.()
            }}>
            <SquarePen aria-hidden="true" /><span data-sidebar-label>{t('common:navigation.newSession')}</span>
          </button>
        </ThemedTooltip>
        <ThemedTooltip label={t('common:navigation.history')} placement="left" disabled={!compact}>
          <button type="button" className={styles.navRow} data-session-history-entry="" aria-label={t('common:navigation.history')}
            aria-current={!settingsOpen && !runConfigOpen && page === 'history' ? 'page' : undefined}
            onPointerEnter={() => prepareSessionHistory()} onFocus={() => prepareSessionHistory()}
            onClick={() => {
              const { returnToSessionList, closeSessionReader } = useWorkbenchNavigation.getState()
              if (page === 'history' && readerOpen) closeSessionReader()
              else if (page === 'history' && returnToSessionList) returnToSessionList()
              else { prepareSessionHistory(); navigate('history') }
              closeOverlay?.()
            }}>
            <History aria-hidden="true" /><span data-sidebar-label>{t('common:navigation.history')}</span>
          </button>
        </ThemedTooltip>
        {superAgentEnabled && <SuperAgentEntry current={superAgent && !detailOpen && page === 'workspace'} compact={!!compact} onSelect={closeOverlay} />}
      </nav>
      <div className="workspace-sidebar__expanded" aria-hidden={!visible} aria-busy={visible && !treeMounted || undefined} {...(!visible ? { inert: '' } : {})}>
        {treeMounted && <>
          <div
            data-workspace-sidebar-header=""
            className={styles.header}
          >
            <span>{t('common:workspace.label')}</span>
            <div className="flex items-center gap-0.5">
              <ThemedTooltip label={t('common:workspace.add')}>
              <button
                data-onboarding="add-workspace"
                data-always-visible={orderedWorkspaces.length === 0 || tourActive || undefined}
                onClick={handleAddWorkspace}
                className={styles.headerAction}
                aria-label={t('common:workspace.add')}
              >
                <Plus size={15} strokeWidth={1.6} aria-hidden="true" />
              </button>
              </ThemedTooltip>
            </div>
          </div>
          <ScrollArea className="flex-1 min-h-0 px-2 pb-1" onDragOverCapture={handleWorkspaceListDragOver}>
            <SidebarRecentSessions visible={visible} workspaces={workspaces} terminals={sidebarTerminals}
              visibleTerminalId={visibleTerminalId}
              branchOf={branchOf} onSelectTerminal={handleTerminalSelect} onCloseSidebar={closeOverlay}>
            {orderedWorkspaces.length === 0 ? (
              <div className={styles.emptyState}>
                <p>{t('common:workspace.empty')}</p>
              </div>
            ) : (
              <>
                <div
                  className="relative h-1.5"
                  onDragOver={(event) => handleBoundaryDragOver('start', event)}
                  onDrop={(event) => handleBoundaryDrop('start', event)}
                >
                  {dropIntent?.mode === 'start' && (
                    <div className="pointer-events-none absolute inset-x-1 top-0 h-0.5 rounded bg-[var(--interaction-accent)] shadow-[0_0_7px_color-mix(in_srgb,_var(--interaction-accent)_70%,_transparent)]" />
                  )}
                </div>
                {orderedWorkspaces.map(ws => {
                  const group = ws.sidebarGroup
                  if (!group?.id) return renderWorkspace(ws)
                  const members = groupMembersById.get(group.id)!
                  if (ws !== members[0]) return null
                  const expanded = !collapsedGroupIds.includes(group.id)
                  return <SidebarWorkspaceGroup key={`group:${group.id}`} group={group} count={members.length}
                    expanded={expanded} active={activeWorkspace?.sidebarGroup?.id === group.id}
                    hasHiddenSplit={!expanded && members.some(member => splitWorkspaceIds.has(member.id))}
                    dropTarget={dropIntent?.mode === 'group' && dropTargetGroupId === group.id}
                    onOpenActions={resetWorkspaceDrag}
                    onRename={() => startRenamingGroup(group)}
                    onUngroup={() => handleClearGroup(group.id)}
                    onDragOver={event => handleGroupDragOver(ws.id, event)}
                    onDrop={event => handleWorkspaceDrop(ws, event)}
                    onToggle={() => setCollapsedGroupIds(current => current.includes(group.id)
                      ? current.filter(id => id !== group.id) : [...current, group.id])}
                    renameInput={renamingGroupId === group.id && (
                      <input
                        autoFocus
                        value={groupNameDraft}
                        onFocus={(event) => event.currentTarget.select()}
                        onChange={(event) => setGroupNameDraft(event.target.value)}
                        onKeyDown={handleGroupNameKeyDown}
                        onBlur={() => commitGroupRename(group.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="neutral-text-selection min-w-0 flex-1 rounded-sm border border-[color-mix(in_srgb,_var(--interaction-accent)_35%,_transparent)] bg-[color-mix(in_srgb,_var(--surface-shade)_28%,_transparent)] px-1.5 py-0.5 text-[11px] text-[var(--shell-text)] outline-none"
                        aria-label={t('common:workspace.groupNameAria')}
                      />
                    )}>
                    {() => members.map(renderWorkspace)}
                  </SidebarWorkspaceGroup>
                })}
                <div
                  className="relative h-2"
                  onDragOver={(event) => handleBoundaryDragOver('end', event)}
                  onDrop={(event) => handleBoundaryDrop('end', event)}
                >
                  {dropIntent?.mode === 'end' && (
                    <div className="pointer-events-none absolute inset-x-1 bottom-0 h-0.5 rounded bg-[var(--interaction-accent)] shadow-[0_0_7px_color-mix(in_srgb,_var(--interaction-accent)_70%,_transparent)]" />
                  )}
                </div>
              </>
            )}
            </SidebarRecentSessions>
          </ScrollArea>
          <TeamFooter />
        </>}
      </div>

      <footer className={styles.settingsFooter}>
        <ThemedTooltip label={t('common:titlebar.settings')} placement="left" disabled={!compact}>
          <button type="button" className={styles.settingsEntry} data-settings-trigger
            aria-label={t('common:titlebar.settings')} aria-keyshortcuts="Meta+, Control+,"
            aria-controls={settingsOpen ? 'workbench-settings' : undefined} aria-current={settingsOpen ? 'page' : undefined}
            onClick={() => { if (settingsOpen) closeSettings(); else openSettings(); closeOverlay?.() }}>
            <span className={styles.janusMark} role="img" aria-label="JanusX">
              <span className={styles.markStrokes} aria-hidden="true" />
            </span>
            <span data-sidebar-label>{t('common:titlebar.settings')}</span>
          </button>
        </ThemedTooltip>
      </footer>
      <HostedLoginDialog />
      {composerTarget && (
        <WorktreeComposer workspace={composerTarget} onClose={() => setComposerTarget(null)} />
      )}
      {shipTarget && (
        <WorktreeShipDialog
          workspaceId={shipTarget.workspace.id}
          workspacePath={shipTarget.workspace.path}
          worktree={shipTarget.worktree}
          onClose={() => setShipTarget(null)}
        />
      )}
      {worktreeDeleteTarget && (
        <WorktreeDeleteDialog
          workspaceId={worktreeDeleteTarget.workspace.id}
          workspacePath={worktreeDeleteTarget.workspace.path}
          worktree={worktreeDeleteTarget.worktree}
          onClose={(branchKept) => {
            if (branchKept) {
              setLastKeptBranchByWorkspace((current) => ({
                ...current,
                [worktreeDeleteTarget.workspace.id]: branchKept,
              }))
            }
            setWorktreeDeleteTarget(null)
          }}
        />
      )}
      {/* weave:workbench-navigation */}
      {deleteTarget && createPortal(
        <PromptDialog
          open
          confirmOnly
          requireExplicitConfirm
          tone="danger"
          busy={deleteStatus === 'pending'}
          title={t('common:workspace.delete.title')}
          description={<>
            <p className="break-words">{t('common:workspace.delete.confirm', { name: deleteTarget.name })}</p>
            {deleteStatus === 'failed' && <p role="alert" className="prompt-dialog__error">{t('storage:maintenance.removeFailed')}</p>}
          </>}
          confirmText={t(deleteStatus === 'pending' ? 'common:workspace.delete.deleting' : 'common:action.delete')}
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            setDeleteTarget(null)
            setDeleteStatus(null)
          }}
        />,
        document.body,
      )}
      {visible && <WorkspaceUnavailableNotice />}
    </aside>
  )
}
