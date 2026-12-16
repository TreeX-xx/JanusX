// Note: .agents/notes/workbench/appearance/first-run-learning.md
import { Button, ScrollArea } from '@janusx/ui'
import { Check, ChevronDown, ChevronUp, FolderOpen, GitBranch, History, PanelLeft, SquarePen, Columns2, Files, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { INTRO_STEPS, isIntroStepSatisfied, liveIntroTerminals, type IntroFacts } from '@/features/onboarding/model'
import { activateWorkspaceScope, chooseAndCreateWorkspace } from '@/features/workspace/actions'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useI18n } from '@/i18n/useI18n'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { openSessionLauncher } from '@/lib/session-launcher'
import { findTerminalPane, getLeafPanes } from '@/lib/workspace-pane'
import { useAppStore } from '@/stores/app'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { useEditorStore } from '@/stores/editor'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useOnboardingStore } from '@/stores/onboarding'
import { useRightToolStore } from '@/stores/right-tools'
import { useWorkbenchNavigation, useSessionLauncherRequest } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { sameScopePath, useWorktreeStore } from '@/stores/worktree'
import { useTourAnchor } from './useTourAnchor'
import styles from './Onboarding.module.css'

const targets = {
  workspace: ['[data-session-launcher] [data-onboarding="add-workspace"]', '[data-onboarding="add-workspace"]'],
  launcher: ['[data-onboarding="launcher"]', '[data-new-session-entry]'],
  files: ['[data-onboarding="files"]', '.workbench-dock-trigger'],
  tree: ['[data-onboarding="file-tree"]', '[data-onboarding="files"]'],
  history: ['nav [data-session-history-entry]', '.workbench-sidebar-trigger'],
} as const

function useIntroFacts() {
  const workspace = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeWorkspaceId))
  const workspaceId = workspace?.id ?? null
  const worktreePath = useWorktreeStore(s => workspaceId ? s.activePaths[workspaceId] : undefined)
  const trees = useWorktreeStore(s => workspaceId ? s.worktreesByWorkspace[workspaceId] : undefined)
  const scopePath = worktreePath ?? workspace?.path ?? null
  const branch = scopePath && trees?.find(tree => sameScopePath(tree.path, scopePath))?.branch
  const terminals = useWorkspaceStore(s => s.terminals)
  const paneTree = useWorkspaceStore(s => s.paneTree)
  const file = useEditorStore(s => s.openFiles.find(f => f.id === s.activeFileId))
  const editorSelected = useGlobalToolsStore(s => !s.collapsed && getLeafPanes(s.paneTree).some(pane => pane.activeTabId === 'file-preview'))
  const toolsCompact = useAuxiliaryPanelsStore(s => s.toolsCompact)
  const historyVisible = useWorkbenchNavigation(s => s.page === 'history' && !s.settings && !s.runConfig && !s.sessionReader)
  const [viewedFile, setViewedFile] = useState<IntroFacts['viewedFile']>(null)
  useEffect(() => window.electron.window.onEditorViewed(setViewedFile), [])
  return { workspaceId, scopePath, name: workspace?.name, branch, worktreePaths: trees?.map(tree => tree.path), terminals, paneTree, file,
    editorVisible: editorSelected && !toolsCompact, viewedFile, historyVisible }
}

// The keyboard alternative uses the same pane operations as dragging a sidebar row.
// Reuse distinct panes when both sessions are already there but another tab is selected.
function arrangeSessions(first: string, second: string) {
  const store = useWorkspaceStore.getState()
  store.setActiveTerminal(first)
  const tree = useWorkspaceStore.getState().paneTree
  const base = findTerminalPane(tree, first).paneId
  const other = findTerminalPane(tree, second).paneId
  if (other && other !== base) store.setActiveTerminal(second)
  else if (base) store.splitPaneWithTerminal(second, base, 'right')
}

async function chooseProject() {
  const workspace = await chooseAndCreateWorkspace()
  if (!workspace) return
  const store = useWorkspaceStore.getState()
  if (!store.workspaces.some(w => w.id === workspace.id)) store.addWorkspace(workspace)
  await activateWorkspaceScope(workspace.id)
}

export function IntroTour() {
  const { t } = useI18n('common')
  const { step, outcomes } = useOnboardingStore(s => s.record.intro)
  const facts = useIntroFacts()
  const activeId = useWorkspaceStore(s => s.activeTerminalId)
  const launcher = useSessionLauncherRequest(facts.workspaceId)
  const detailOpen = useWorkbenchNavigation(s => !!(s.settings || s.runConfig || s.sessionReader))
  const filePanel = useRightToolStore(s => s.activeToolId === 'files')
  const collapsed = useAppStore(s => s.panelCollapsed)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [folded, setFolded] = useState(false)
  const [draggingRow, setDraggingRow] = useState(false)
  const draggingTab = useWorkspaceStore(s => s.tabDragInFlight)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const live = liveIntroTerminals(facts)
  const filesOpen = filePanel && !collapsed
  const needsWorkspace = !facts.workspaceId && step !== 'workspace' && step !== 'history'
  const away = facts.historyVisible && step !== 'history'
  const satisfied = !away && isIntroStepSatisfied(step, facts)
  const needsSession = step === 'terminal' || (step === 'split' && live.length < 2)
  const current = live.find(item => item.id === activeId) ?? live.at(-1)
  const other = live.find(item => item.id !== current?.id)
  const splitTargets = current ? [
    `[data-sidebar-terminal="${CSS.escape(current.id)}"]`,
    `[data-pane-drag-handle="terminal:${CSS.escape(current.id)}"]`,
  ] : []
  function targetSelectors() {
    if (satisfied || away || detailOpen || busy) return []
    if (needsWorkspace || step === 'workspace') return targets.workspace
    if (needsSession) return targets.launcher
    if (step === 'split') return splitTargets
    if (step === 'files' && filesOpen) return targets.tree
    return targets[step]
  }
  const selectors = targetSelectors()
  const { anchor, modalOpen } = useTourAnchor(selectors[0] ?? '', selectors[1])
  const formVisible = anchor?.kind === 'launcher'
  const hidden = modalOpen || detailOpen
  useBrowserOcclusion(!hidden)

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
    setError(false)
  }, [step])

  useEffect(() => {
    const start = (event: DragEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-sidebar-terminal]')) setDraggingRow(true)
    }
    const end = () => setDraggingRow(false)
    window.addEventListener('dragstart', start, true)
    window.addEventListener('dragend', end, true)
    window.addEventListener('drop', end, true)
    return () => {
      window.removeEventListener('dragstart', start, true)
      window.removeEventListener('dragend', end, true)
      window.removeEventListener('drop', end, true)
    }
  }, [])

  // Let the newly opened preview show through an unpinned file tree.
  useEffect(() => {
    const tools = useRightToolStore.getState()
    if (step === 'files' && satisfied && facts.editorVisible && tools.activeToolId === 'files' && !tools.pinned) tools.hidePanel()
  }, [step, satisfied, facts.editorVisible])

  if (hidden) return null

  const finishStep = (outcome: 'done' | 'skipped') => {
    if (step === 'history' && facts.historyVisible) useWorkbenchNavigation.getState().closeHistory()
    useOnboardingStore.getState().advance(outcome)
  }
  const addProject = async () => {
    if (busy) return
    setBusy(true)
    setError(false)
    try { await chooseProject() } catch { setError(true) } finally { setBusy(false) }
  }

  function action() {
    if (away) return { label: t('common:navigation.back'), Icon: PanelLeft, run: focusWorkspaceFront }
    if (needsWorkspace) return { label: t('common:learning.chooseProject'), Icon: FolderOpen, run: () => useOnboardingStore.getState().goTo('workspace') }
    if (step === 'workspace') return { label: t('common:learning.chooseFolder'), Icon: FolderOpen, run: addProject }
    if (needsSession && !formVisible) return { label: t('common:navigation.newSession'), Icon: SquarePen, run: () => openSessionLauncher() }
    if (step === 'split' && current && other) return { label: t('common:learning.arrange'), Icon: Columns2, run: () => arrangeSessions(other.id, current.id) }
    if (step === 'files' && !filesOpen) return { label: t('common:learning.openFiles'), Icon: Files, run: () => useRightToolStore.getState().openTool('files') }
    if (step === 'history') return { label: t('common:learning.openHistory'), Icon: History, run: () => useWorkbenchNavigation.getState().navigate('history') }
  }

  const shortcut = !satisfied && action()
  const progress = INTRO_STEPS.indexOf(step) + 1
  const inline = !launcher?.compact && (formVisible || anchor?.kind === 'add-workspace')
  const left = !away && (step === 'files' || step === 'workspace' || step === 'terminal' || inline)
    && !launcher?.compact && !(inline && anchor && anchor.left < 345)
  const below = inline && anchor && !left && window.innerWidth - anchor.left - anchor.width < 355
  function instruction() {
    if (away) return t('common:learning.away')
    if (needsWorkspace) return t('common:learning.projectMissing')
    if (satisfied) return t(`common:learning.steps.${step}.result`)
    if (needsSession) {
      if (formVisible) return t('common:learning.launch')
      return t(step === 'split' && current ? 'common:learning.second' : 'common:learning.first')
    }
    if (step === 'files' && filesOpen) return t('common:learning.chooseFile')
    return t(`common:learning.steps.${step}.body`)
  }
  const title = t(`common:learning.steps.${step}.title`)
  const close = () => useOnboardingStore.getState().close()

  return createPortal(
    <>
      {anchor && !folded && !satisfied && <div className={styles.highlight} data-guide-target={anchor.kind} aria-hidden="true"
        style={{ left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height }} />}
      <section role="region" aria-label={t('common:learning.introTitle')} className={styles.tour}
        data-onboarding-step={step} data-side={left ? 'left' : 'right'} data-folded={folded}
        data-below={below || undefined} data-dragging={draggingRow || draggingTab || undefined}
        style={below && anchor ? { maxHeight: `calc(100dvh - ${anchor.top + anchor.height + 44}px)` } : undefined}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}>
        <header className={styles.header}>
          <span className={styles.counter}>{t('common:learning.stepCount', { current: progress, total: INTRO_STEPS.length })}</span>
          <div className={styles.track} aria-hidden="true">{INTRO_STEPS.map(item =>
            <span key={item} data-state={item === step ? 'current' : outcomes[item]} />)}</div>
          <Button variant="plain" aria-label={t(folded ? 'common:learning.expand' : 'common:learning.collapse')}
            aria-expanded={!folded} onClick={() => setFolded(!folded)}>
            {folded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </Button>
          <Button variant="plain" aria-label={t('common:learning.exit')} onClick={close}><X size={15} /></Button>
        </header>
        {!folded && <>
          <ScrollArea axis="y" className={styles.content}>
            <h2 ref={headingRef} tabIndex={-1}>{title}</h2>
            <p role="status" className={styles.description}>{instruction()}</p>
            {facts.scopePath && !formVisible && !away && step !== 'history' && <p className={styles.path} title={facts.scopePath}>
              <FolderOpen size={13} /><bdi>{facts.name}</bdi>
              {facts.branch && <><GitBranch size={13} /><bdi>{facts.branch}</bdi></>}
            </p>}
            {error && <p className={styles.error} role="alert">{t('common:learning.actionError')}</p>}
          </ScrollArea>
          <footer className={styles.tourFooter}>
            <Button variant="ghost" size="small" disabled={busy} onClick={() => finishStep('skipped')}>{t('common:learning.skipStep')}</Button>
            {shortcut ? <Button variant="primary" size="small" disabled={busy} onClick={shortcut.run}>
              <shortcut.Icon size={14} />{busy ? t('common:status.loading') : shortcut.label}
            </Button> : <Button variant={satisfied ? 'primary' : 'secondary'} size="small" disabled={!satisfied || busy}
              onClick={() => finishStep('done')}>
              {satisfied && <Check size={14} />}{step === 'history' ? t('common:learning.finish') : t('common:learning.next')}
            </Button>}
          </footer>
        </>}
      </section>
    </>, document.body,
  )
}
