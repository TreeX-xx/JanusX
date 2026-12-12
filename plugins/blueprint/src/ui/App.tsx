import { Button, ScrollArea } from '@janusx/ui'
import { t } from './i18n'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { PluginApi, PluginContext } from '@janusx/plugin-sdk'
import type { Blueprint } from '../shared/janus/types'
import type { BlueprintReviewView, BlueprintReviewActivityUpdate } from '../shared/ipc/blueprint-review'
import type { BlueprintReviewSettings } from '../shared/blueprint-review-settings'
import type { NoteRepairInput, NoteRepairPlan, NoteRepairUpdate, NoteRepairDiff } from '../shared/note-repair'
import type { HarnessWorkspaceStatus, HarnessInitPreview } from '../shared/workspace'
import { Graph } from './Graph'
import type { CardReview } from './BlueprintNodeCard'
import { Markdown } from './Markdown'
import { BlueprintSettingsPage, type Models } from './Settings'
import { Maintenance } from './Maintenance'
import { BlueprintAttention } from './BlueprintAttention'
import { NoteReader } from './NoteReader'
import { NoteReadIssues } from './NoteReadIssues'
import type { ReaderVisit } from './NoteReviewPanel'
import type { NoteSource } from './note-body'
import type { NoteReadResult, NoteVersion } from '../shared/blueprint-attention'
import { attentionNode, rowDestination, type AttentionRow, type AttentionMode } from './graph/attention-model'
import { call, job, plugin } from './client'
import { loadGraph } from './load-graph'
import type { BlueprintHome } from '../shared/graph-opening'
import { blueprintText as bt } from './blueprint-text'
import { Select } from './Select'
import { cardIndexStyle, useReducedMotion, useWorkbenchPhase } from './CardFrame'
import { WorkbenchLoading } from './WorkbenchLoading'
import './note-wiki.css'
import './workbench-surface.css'
import { ToolbarMore } from './ToolbarMore'
import { LegacyImport } from './LegacyImport'
import { WorkbenchPopover } from './WorkbenchPopover'
import { FileText, Filter, Folder, MessageSquare, RefreshCw, Search, SettingsIcon } from './WorkbenchIcons'
import { blueprintStatusOptions } from './blueprintStatus'
import { blueprintStatusFilter } from '../shared/blueprint-note-status'
import { projectArchitecture } from './graph/architecture-view'
import { navigateNote, pushNavigation, rememberViewport, type NavigationHistory } from './graph/navigation-history'

const phase: Record<string, string> = {
  resolved: '已修复并验证',
  unresolved: '仍有待处理问题',
  discussed: '讨论完成',
  failed: '处理失败',
  cancelled: '已停止',
  'review-incomplete': '已修改，复审未完成',
  reverted: '已撤销',
  unchanged: '未修改文件',
  reading: '正在读取',
  editing: '正在修复',
  reviewing: '正在复审',
}

export function App({ context, transitioning = false }: { context: PluginContext; transitioning?: boolean }) {
  const scopeKey = context.project?.rootId ?? 'application'
  const [frameContext, setFrameContext] = useState<Awaited<ReturnType<PluginApi['views']['getFrame']>>>()
  useEffect(() => {
    let disposed = false
    if (context.workbenchFrame && !transitioning) void plugin().views.getFrame().then(frame => { if (!disposed) setFrameContext(frame) }).catch(error => { if (!disposed) setError(String(error)) })
    return () => { disposed = true }
  }, [context.workbenchFrame, scopeKey, transitioning])
  const [inspector, setInspector] = useState<'detail' | 'chat' | null>('detail')
  const detailOpen = inspector === 'detail', discussion = inspector === 'chat'
  const [readerVisit, setReaderVisit] = useState<{ nodeId: string; visit: ReaderVisit }>()
  const filters = useRef<HTMLDivElement>(null)
  const filterContainer = () => filters.current?.closest<HTMLElement>('[popover]') ?? null
  const fitRef = useRef<(() => void) | null>(null)
  const [status, setStatus] = useState<HarnessWorkspaceStatus>(),
    [blueprint, setBlueprint] = useState<Blueprint>(),
    [review, setReview] = useState<BlueprintReviewView>()
  const [models, setModels] = useState<Models>([]),
    [model, setModel] = useState({ providerId: '', modelId: '' })
  const [selection, setSelection] = useState<NavigationHistory>({ entries: [], index: -1 }),
    [source, setSource] = useState<NoteSource>()
  const [query, setQuery] = useState(''),
    [kind, setKind] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [undoLayout, setUndoLayout] = useState<Blueprint['canvasLayout']>()
  const [busy, setBusy] = useState(''),
    [error, setError] = useState('')
  const [init, setInit] = useState<HarnessInitPreview>(),
    [initDone, setInitDone] = useState(false),
    [confirmForeign, setConfirmForeign] = useState(false)
  const [repair, setRepair] = useState<{ plan: NoteRepairPlan; update?: NoteRepairUpdate; text?: string; diff?: NoteRepairDiff }>()
  const [readUndo, setReadUndo] = useState<{ token: string; expiresAt: number }>(),
    [refreshVersion, setRefreshVersion] = useState(0)
  const rememberReading = (result: { undoToken?: string; expiresAt?: number }) => {
    setReadUndo(result.undoToken && result.expiresAt ? { token: result.undoToken, expiresAt: result.expiresAt } : undefined)
  }
  useEffect(() => {
    if (!readUndo) return
    const timer = setTimeout(() => setReadUndo(undefined), Math.max(0, readUndo.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [readUndo])
  const generation = useRef(0),
    controller = useRef<AbortController>(),
    mounted = useRef(true)
  const scopeGeneration = useRef(0)
  const readController = useRef<AbortController>()
  const triedHome = useRef(false)
  const [home, setHome] = useState<BlueprintHome>()
  const reloadInFlight = useRef(false)
  const reloadAgain = useRef(false)
  const reducedMotion = useReducedMotion()
  const cardCount = 2 + Number(detailOpen) + Number(discussion)
  const closeFrame = useCallback(() => { void plugin().views.requestFrame({ action: 'close' }).catch(error => setError(String(error))) }, [])
  const { isClosing, requestClose } = useWorkbenchPhase(true, { exitMs: reducedMotion ? 0 : 260 + (cardCount - 1) * 60 + 60, onClose: closeFrame })
  const discussionOpened = useRef(false)
  const scopeViews = useRef(new Map<string, { selection: NavigationHistory; inspector: typeof inspector }>())
  const displayedScope = useRef<string>()
  if (discussion) discussionOpened.current = true
  useLayoutEffect(() => {
    if (displayedScope.current && blueprint && selection.index >= 0) {
      scopeViews.current.set(displayedScope.current, { selection, inspector })
    }
    displayedScope.current = transitioning ? undefined : scopeKey
    const saved = transitioning ? undefined : scopeViews.current.get(scopeKey)
    scopeGeneration.current++
    generation.current++
    controller.current?.abort(); controller.current = undefined
    readController.current?.abort(); readController.current = undefined
    reloadInFlight.current = false; reloadAgain.current = false
    triedHome.current = false; setHome(undefined)
    setStatus(undefined); setBlueprint(undefined); setReview(undefined); setSource(undefined)
    setSelection(saved?.selection ?? { entries: [], index: -1 }); setReaderVisit(undefined)
    setRepair(undefined); setInit(undefined); setInitDone(false); setConfirmForeign(false); setReadUndo(undefined); setUndoLayout(undefined)
    setQuery(''); setKind(''); setStatusFilter(''); setInspector(saved ? saved.inspector : 'detail'); discussionOpened.current = false
    setBusy(''); setError('')
  }, [scopeKey, transitioning])
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[popover]:popover-open, [data-select-dropdown]')) return
      event.preventDefault()
      if (discussion) setInspector('detail')
      else if (context.workbenchFrame) requestClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [discussion, context.workbenchFrame, requestClose])
  const architecture = useMemo(() => blueprint && projectArchitecture(blueprint), [blueprint])
  const navigation = selection.entries[selection.index] ?? { nodeId: null, scopeId: null }
  const selected = navigation.nodeId,
    node = selected ? blueprint?.nodes[selected] : undefined
  const navigate = useCallback(
    (id: string) =>
      blueprint && setSelection(previous => navigateNote(previous, blueprint, id, architecture)),
    [blueprint, architecture],
  )
  const refresh = useCallback(() => setRefreshVersion((value) => value + 1), [])
  const reload = useCallback(async (signal: AbortSignal) => {
    if (!context.project || transitioning) return
    const version = ++generation.current
    const current = () => mounted.current && !signal.aborted && version === generation.current
    const display = (graph: Blueprint) => {
      setBlueprint(graph)
      setSelection(previous => {
        if (graph.nodes[previous.entries[previous.index]?.nodeId ?? '']) return previous
        const id = graph.nodeIds.find(id => graph.nodes[id].note?.metadata?.role === 'project') ?? graph.rootNodeId
        return id ? navigateNote({ entries: [], index: -1 }, graph, id) : { entries: [], index: -1 }
      })
    }
    if (!triedHome.current) {
      triedHome.current = true
      const opening = await loadGraph('home', signal).catch(() => null)
      if (!current()) return
      const history = scopeViews.current.get(scopeKey)?.selection
      const saved = history?.entries[history.index]
      if (opening && (!saved?.nodeId || opening.blueprint.nodes[saved.nodeId]) && (!saved?.scopeId || opening.blueprint.nodes[saved.scopeId])) {
        setHome(opening); display(opening.blueprint)
      }
    }
    const nextStatus = await call<HarnessWorkspaceStatus>('workspace.activate', 'status', signal)
    if (!current()) return
    setStatus(nextStatus)
    if (nextStatus.state !== 'ok') {
      setHome(undefined); setBlueprint(undefined); setReview(undefined); setError('')
      return
    }
    const graph = await loadGraph('gzip', signal)
    if (!current()) return
    display(graph.blueprint)
    setHome(undefined)
    setError('')
    const review = await call<BlueprintReviewView>('review.read', null, signal)
    if (current()) setReview(review)
  }, [scopeKey, transitioning])
  useEffect(() => {
    if (transitioning) return
    mounted.current = true
    let timer: ReturnType<typeof setTimeout>,
      stop: (() => void) | undefined,
      disposed = false
    void plugin()
      .native.watch((event) => {
        if (disposed) return
        if (event.name === 'notes.changed' || event.name === 'review.results' || event.name === 'reading.changed') {
          clearTimeout(timer)
          timer = setTimeout(refresh, 180)
        }
        if (event.name === 'repair.changed')
          setRepair((current) =>
            current?.plan.id === (event.value as unknown as NoteRepairUpdate).id
              ? { ...current, update: event.value as unknown as NoteRepairUpdate }
              : current,
          )
        if (event.name === 'review.activity') {
          const activity = event.value as unknown as BlueprintReviewActivityUpdate
          setReview((current) =>
            current && activity.revision >= (current.activityRevision ?? 0)
              ? { ...current, activities: activity.activities, automatic: activity.automatic, activityRevision: activity.revision }
              : current,
          )
        }
      })
      .then((unsubscribe) => {
        if (disposed) unsubscribe()
        else stop = unsubscribe
      })
      .catch((error) => { if (!disposed) setError(String(error)) })
    void Promise.all([call<Models>('models.catalog'), call<BlueprintReviewSettings>('settings.read')])
      .then(([models, settings]) => {
        if (!disposed) {
          setModels(models)
          setModel(settings.generation)
        }
      })
      .catch((error) => {
        if (!disposed) setError(String(error))
      })
    return () => {
      disposed = true
      mounted.current = false
      generation.current++
      stop?.()
      clearTimeout(timer)
      controller.current?.abort()
      readController.current?.abort()
    }
  }, [scopeKey, transitioning])
  useEffect(() => {
    // Coalesce watcher and review notifications while a snapshot is being
    // transferred. Cancelling/restarting every notification can starve large
    // graphs and fill the page's request queue with abandoned reads.
    if (reloadInFlight.current) { reloadAgain.current = true; return }
    const abort = new AbortController()
    readController.current = abort
    reloadInFlight.current = true
    void reload(abort.signal).catch((error) => {
      if (mounted.current && !abort.signal.aborted) setError(String(error))
    }).finally(() => {
      if (readController.current !== abort) return
      reloadInFlight.current = false
      if (mounted.current && reloadAgain.current) { reloadAgain.current = false; refresh() }
    })
  }, [reload, refreshVersion, refresh])
  useEffect(() => {
    const abort = new AbortController()
    if (home) { setSource(node ? home.sources[node.id] : undefined); return }
    setSource(current => current?.note.meta.id === node?.note?.id && current?.sha256 === node?.sourceHash ? current : undefined)
    if (node?.sourceUri)
      void call<NoteSource>('notes.read', node.sourceUri, abort.signal)
        .then(source => { if (!abort.signal.aborted) setSource(source) })
        .catch((error) => {
          if (!abort.signal.aborted) setError(String(error))
        })
    return () => abort.abort()
  }, [home, node?.sourceUri, node?.sourceHash, refreshVersion, scopeKey, transitioning])
  const action = async (label: string, work: (signal: AbortSignal) => Promise<void>) => {
    if (controller.current) return
    const abort = new AbortController()
    controller.current = abort
    setBusy(label)
    setError('')
    try {
      await work(abort.signal)
    } catch (error) {
      if (mounted.current && !abort.signal.aborted) setError(String(error))
    } finally {
      if (mounted.current && controller.current === abort) {
        controller.current = undefined
        setBusy('')
      }
    }
  }
  const startRepair = (input: NoteRepairInput) =>
    void action(input.intent === 'repair' ? t('正在修复 Note') : t('正在讨论问题'), async (signal) => {
      if (!model.providerId || !model.modelId) throw new Error(t('请先在蓝图设置中选择模型'))
      const plan = await call<NoteRepairPlan>('repair.prepare', input, signal)
      setRepair({ plan })
      const result = await job<{ text: string; update: NoteRepairUpdate }>(
        'repair.run',
        {
          ...model,
          id: plan.id,
          conversationId: crypto.randomUUID(),
          messages: [
            {
              role: 'user',
              content:
                input.intent === 'repair' ? t('修复所选问题，保留身份、原有要求和无关内容。') : t('解释所选问题及可选方案，不修改文件。'),
            },
          ],
        },
        signal,
      )
      setRepair({ plan, ...result })
      refresh()
    })
  // Stable filter and review inputs keep the first viewport fit and late review results from rebuilding the layout.
  const { reviews, suggestionCounts } = useMemo(() => {
    const items = new Map(review?.items.map(item => [item.noteId, item]))
    const targets = new Map(review?.automatic?.targets?.map(target => [target.noteId, target.state]))
    const active = new Set(review?.activities.map(activity => activity.noteId))
    const unread = new Set(review?.updates?.entries.filter(entry => entry.unread).map(entry => entry.noteId))
    const reviews: Record<string, CardReview> = {}
    const suggestionCounts: Record<string, number> = {}
    if (!blueprint) return { reviews, suggestionCounts }
    for (const id of blueprint.nodeIds) {
      const node = blueprint.nodes[id]
      const noteId = node.note?.id ?? node.sourceUri?.split('/').at(-1) ?? ''
      const item = items.get(noteId)
      const suggestions = item?.report?.findings.length ?? 0
      suggestionCounts[id] = suggestions
      reviews[id] = {
        state: active.has(noteId) ? 'reviewing' : item?.awaitingReview && item.error ? 'failed' : targets.get(noteId),
        suggestions, awaitingReview: Boolean(item?.awaitingReview), unread: unread.has(noteId),
      }
    }
    return { reviews, suggestionCounts }
  }, [blueprint, review])
  const matches = useMemo(() => blueprint?.nodeIds.filter(id => {
    const node = blueprint.nodes[id]
    return node && (!kind || node.kind === kind)
      && (!statusFilter || blueprintStatusFilter(node) === statusFilter)
      && (!query || (node.title + ' ' + (node.sourceUri ?? '')).toLowerCase().includes(query.toLowerCase()))
  }), [blueprint, query, kind, statusFilter])
  const saveLayout = (patch: { canvasLayout?: Blueprint['canvasLayout']; collapsedNodeIds?: string[] | null }) => {
    if (!blueprint || home) return
    const version = scopeGeneration.current
    setBlueprint({ ...blueprint, ...patch })
    void call('blueprint.layout', patch).catch((error) => {
      if (!mounted.current || scopeGeneration.current !== version) return
      setError(String(error))
      refresh()
    })
  }
  const acceptRead = (result: NoteReadResult) => {
    rememberReading(result)
    setReview(current => current && current.context.repoId === result.context.repoId && current.context.branch === result.context.branch ? { ...current, updates: result.updates } : current)
    refresh()
  }
  const markVersions = async (versions: NoteVersion[], bulk: boolean) => {
    if (!review) return
    acceptRead(await call<NoteReadResult>('reading.mark', { context: review.context, versions, bulk }))
  }
  const undoReading = async () => {
    if (!readUndo) return
    acceptRead(await call<NoteReadResult>('reading.undo', readUndo.token))
    setReadUndo(undefined)
  }
  const openFile = async (path: string, expectedVersion?: string) => {
    const hash = expectedVersion ?? blueprint?.noteSnapshot?.entries.find(entry => entry.relPath === path)?.sourceHash ?? review?.structure?.issues.find(issue => issue.path === path)?.hash
    if (!hash) throw new Error(bt('reader.sourceUnavailable'))
    await plugin().workspace.openDocument({ path, expectedVersion: hash })
  }
  const visitAttention = (row: AttentionRow, mode: AttentionMode, findingId?: string) => {
    if (!blueprint) return
    const id = attentionNode(blueprint, row.root, row.noteId)
    if (!id) return
    navigate(id); setInspector('detail'); setQuery(''); setKind(''); setStatusFilter('')
    setReaderVisit(previous => ({ nodeId: id, visit: { ...rowDestination(row, mode), ...(findingId ? { intent: 'finding', findingId } : {}), sequence: (previous?.visit.sequence ?? 0) + 1 } }))
  }
  const reviewActivity = review?.activities.find(activity => activity.trigger !== 'automatic') ?? review?.activities[0]
  const automaticEnabled = review?.automatic && review.automatic.phase !== 'disabled'
  const reviewRunning = Boolean(reviewActivity || ['checking', 'reviewing'].includes(review?.automatic?.phase ?? ''))
  const reviewTitle = reviewActivity && reviewActivity.trigger !== 'automatic' ? 'review.activity.manual'
    : reviewRunning ? 'review.activity.running'
    : review?.automatic?.phase === 'failed' ? 'review.auto_failed'
    : automaticEnabled && review?.automatic?.phase !== 'unavailable' ? 'review.activity.enabled' : 'review.activity.results'
  const headerActions = <div className="blueprint-workbench-actions">
    <BlueprintAttention key={scopeKey} blueprint={blueprint} review={review} busy={Boolean(busy) || transitioning} select={visitAttention} repair={startRepair}
      refresh={async () => { await call('notes.rescan'); refresh() }} mark={versions => markVersions(versions, true)}
      undoRead={readUndo ? undoReading : undefined} openFile={openFile}
      activityTrigger={home ? <span role="status">{bt('workspace.indexing')}</span> : blueprint ? <><FileText size={15} /><span className="bp-review-title">{bt(reviewTitle)}</span>
        {reviewRunning && <span className="bp-review-track" aria-hidden="true"><span /></span>}</> : undefined} />
  </div>
  const readIssues = status && <NoteReadIssues diagnostics={status.diagnostics} />
  const readFailed = status?.state === 'invalid' || status?.state === 'error'
  const opening = !blueprint && (!status || status.state === 'ok' || transitioning) && !error
  if (!context.project) return <BlueprintSettingsPage />
  return (
    <main className="blueprint-plugin blueprint-workbench-shell bp-project-workspace" data-blueprint-review={review ? 'ready' : 'loading'} data-blueprint-graph={home ? 'home' : blueprint ? 'complete' : 'loading'}
      data-closing={isClosing ? 'true' : undefined} data-card-count={cardCount}
      style={{ '--card-count': cardCount, '--card-enter-stagger': '180ms', '--card-enter-duration': '260ms', '--card-exit-stagger': '60ms' } as CSSProperties}>
      <header className="blueprint-workbench-topbar" style={cardIndexStyle(0)}>
        <div className="blueprint-workbench-switch" onFocusCapture={() => {
          const version = scopeGeneration.current
          if (context.workbenchFrame && !transitioning) void plugin().views.getFrame()
            .then(frame => { if (scopeGeneration.current === version) setFrameContext(frame) })
            .catch(error => { if (scopeGeneration.current === version) setError(String(error)) })
        }}>
          <span className="bp-workspace-project"><Folder size={16} /><strong>{context.project.name}</strong></span>
          {frameContext?.worktrees?.length ? <Select className="blueprint-select blueprint-workbench-switch__select" ariaLabel={t('切换工作树')}
            value={frameContext.worktreeId ?? ''} options={frameContext.worktrees.map(worktree => ({ value: worktree.id,
              label: worktree.branch || `${t('分离 HEAD')} · ${worktree.name}` }))}
            disabled={isClosing || transitioning || frameContext.worktrees.length < 2}
            onChange={worktreeId => { void plugin().views.requestFrame({ action: 'selectWorktree', worktreeId }).catch(error => setError(String(error))) }} /> : null}
        </div>
        {headerActions}
        {opening && <div className="blueprint-workbench-toolbar blueprint-workbench-toolbar--loading" aria-hidden="true"><span /><span /><span /></div>}
        {blueprint && (
          <div className="blueprint-workbench-toolbar">
            <label className="blueprint-toolbar__search-wrap">
              <Search size={15} />
              <input className="blueprint-toolbar__search" type="search" aria-label={t('搜索 Note')}
                value={query} onChange={event => setQuery(event.target.value)} placeholder={t('搜索 Note…')} />
            </label>
            <WorkbenchPopover className="bp-filter-trigger" label={bt('workbench.filters')} triggerContent={<Filter size={16} aria-hidden="true" />}>
              <div className="bp-map-filters" ref={filters}>
                <Select getPortalContainer={filterContainer} ariaLabel={bt('detailPanel.status')} value={statusFilter} onChange={setStatusFilter}
                  className="blueprint-select blueprint-select--status-filter"
                  options={[{ value: '', label: bt('search.statusAll') }, ...blueprintStatusOptions(Object.values(blueprint.nodes), bt)]} />
                <Select getPortalContainer={filterContainer} ariaLabel={t('文档类型')} value={kind} onChange={setKind}
                  className="blueprint-select blueprint-select--kind-filter"
                  options={[{ value: '', label: t('所有类型') }, ...[...new Set(blueprint.nodeIds.map(id => blueprint.nodes[id]?.kind).filter((value): value is string => Boolean(value)))].map(value => ({ value, label: bt('noteKind.' + value) }))]} />
              </div>
            </WorkbenchPopover>
            {!inspector && <button className="blueprint-btn" onClick={() => setInspector('detail')}>{bt('action.nodeDetail')}</button>}
            <ToolbarMore>
              {readIssues}
              <LegacyImport changed={refresh} />
              <Button variant="ghost" size="small" className="blueprint-btn" disabled={selection.index <= 0} onClick={() => setSelection(value => ({ ...value, index: value.index - 1 }))}>{t('← 返回')}</Button>
              <Button variant="ghost" size="small" className="blueprint-btn" disabled={selection.index >= selection.entries.length - 1} onClick={() => setSelection(value => ({ ...value, index: value.index + 1 }))}>{t('前进 →')}</Button>
              <button className="blueprint-btn blueprint-workbench-icon" aria-label={t('设置')} title={t('设置')} onClick={() => void plugin().views.open({ view: 'settings' }).catch(error => setError(String(error)))}><SettingsIcon /></button>
              <button className="blueprint-btn blueprint-workbench-icon" aria-label={bt('action.refresh')} title={bt('action.refresh')} disabled={Boolean(busy)} onClick={refresh}><RefreshCw /></button>
              <button className="blueprint-btn" disabled={Object.keys(architecture!.roles).length > 0}
                onClick={() => { setUndoLayout(blueprint.canvasLayout); saveLayout({ canvasLayout: {} }) }}>{bt('action.restoreDefaultLayout')}</button>
              {undoLayout && <button className="blueprint-btn" onClick={() => { saveLayout({ canvasLayout: undoLayout }); setUndoLayout(undefined) }}>{bt('action.undoRestore')}</button>}
            </ToolbarMore>
          </div>
        )}
        {context.workbenchFrame && <button type="button" className="blueprint-workbench-close" onClick={requestClose}
          aria-label={bt('workbench.closeAria')} title={bt('workbench.closeTitle')} />}
      </header>
      {error && (
        <div className="error" role="alert">
          {error}
          {!blueprint && status?.state === 'ok' && readIssues}
          <button
            onClick={() => {
              setError('')
              refresh()
            }}
          >
            {t('重试')}
          </button>
        </div>
      )}
      {busy && (
        <div className="progress" role="status">
          {busy}
          <button onClick={() => controller.current?.abort()}>{t('停止')}</button>
        </div>
      )}
      {context.project && (
        <div className="workspace-page" key={scopeKey} data-worktree-scope={scopeKey}>
          {!transitioning && status && status.state !== 'ok' && (
            <ScrollArea as="section" className="empty blueprint-workbench-card blueprint-workspace-empty" style={cardIndexStyle(1)}>
              <h1>{t(readFailed ? '暂时无法读取蓝图 Note' : '未检测到蓝图 Note')}</h1>
              <p>{readFailed ? bt('workspace.description.' + status.state) : t('当前工作区或工作树中未检测到蓝图 Note。可以切换到其他工作区或工作树。')}</p>
              {readIssues}
              {readFailed && <button type="button" onClick={refresh}>{bt('workspace.retry')}</button>}
              {['not-found', 'foreign'].includes(status.state) && <>
              <p>{t('初始化会创建项目身份和根模块。已有文件保留，确认前可以查看完整内容。')}</p>
              <button
                disabled={Boolean(busy)}
                onClick={() =>
                  void action(t('准备初始化'), async (signal) => {
                    setInit(await call('workspace.init-preview', context.project!.name, signal))
                    setInitDone(false)
                  })
                }
              >
                {t('预览初始化')}
              </button>
              </>}
            </ScrollArea>
          )}
          {init && (
            <ScrollArea as="section" className="init-preview">
              <h2>{initDone ? t('初始化已完成') : t('确认初始化文件')}</h2>
              {init.files.map((file) => (
                <details key={file.path}>
                  <summary>{file.path}</summary>
                  <ScrollArea as="pre">{file.content}</ScrollArea>
                </details>
              ))}
              {init.foreign && !initDone && (
                <label>
                  <input type="checkbox" checked={confirmForeign} onChange={(event) => setConfirmForeign(event.target.checked)} />
                  {t('确认保留现有 .agents 文件并接入 Notes')}
                </label>
              )}
              <button
                disabled={Boolean(busy) || (!initDone && init.foreign && !confirmForeign)}
                onClick={() =>
                  void action(initDone ? t('撤销初始化') : t('初始化'), async (signal) => {
                    if (initDone) {
                      await call('workspace.init-undo', init.id, signal)
                      setInit(undefined)
                    } else {
                      await call('workspace.init-apply', { id: init.id, confirmForeign }, signal)
                      setInitDone(true)
                    }
                    refresh()
                  })
                }
              >
                {initDone ? t('撤销本次初始化') : t('确认创建')}
              </button>
              <button onClick={() => setInit(undefined)}>{t('收起')}</button>
            </ScrollArea>
          )}
          {/* Keep the inspector and canvas in the same tracks throughout opening. See .agents/notes/blueprint/navigation/module.md */}
          {(opening || blueprint) && (
            <div className="blueprint-workbench-body" data-detail-open={detailOpen ? 'true' : 'false'} data-janus-open={discussion ? 'true' : 'false'} aria-busy={opening || undefined}>
              {inspector && <div className="bp-inspector-switch">
                <button type="button" disabled={opening} aria-pressed={detailOpen} onClick={() => setInspector('detail')}><FileText size={14} />{bt('action.nodeDetail')}</button>
                <button type="button" disabled={opening} aria-pressed={discussion} onClick={() => setInspector('chat')}><MessageSquare size={14} />{bt('workbench.copilotName')}</button>
              </div>}
              {!blueprint ? <WorkbenchLoading inspector={inspector} /> : <>
                <div hidden={!detailOpen} className="blueprint-workbench-detail-slot" data-open={detailOpen ? 'true' : 'false'} style={cardIndexStyle(1)}>{node && <NoteReader key={node.id} blueprint={blueprint} projection={architecture!} node={node} visible={detailOpen} source={home ? home.sources[node.id] : source} review={review} indexing={Boolean(home)} busy={Boolean(busy)} visit={readerVisit?.nodeId === node.id ? readerVisit.visit : undefined}
                  select={(id, anchor) => {
                    navigate(id)
                    setReaderVisit(previous => ({ nodeId: id, visit: { intent: 'body', anchor, sequence: (previous?.visit.sequence ?? 0) + 1 } }))
                  }} close={() => setInspector(null)} read={version => markVersions([version], false)} repair={startRepair}
                  runReview={async () => { await job('review.run', node.note!.id, new AbortController().signal); refresh() }}
                  cancelReview={async () => { await call('review.cancel', node.note!.id) }}
                  closeFindings={async findingIds => {
                    const item = review?.items.find(item => item.noteId === node.note?.id)
                    if (item && review) await call('review.close', { context: review.context, noteId: item.noteId, revision: item.reportRevision, findingIds })
                    refresh()
                  }} refresh={refresh} openFile={openFile}>
                  {repair && (
                    <section className="repair-result">
                      <h3>
                        {t(phase[repair.update?.phase ?? 'reading'] ?? repair.update?.phase ?? '')}· {repair.plan.title}
                      </h3>
                      {repair.text && <Markdown text={repair.text} />}
                      <p role="status">{repair.update?.error}</p>
                      {repair.update?.changed && (
                        <button
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void action(t('读取差异'), async (signal) =>
                              setRepair({ ...repair, diff: await call('repair.diff', repair.plan.id, signal) }),
                            )
                          }
                        >
                          {t('查看修改')}
                        </button>
                      )}
                      {repair.diff && (
                        <details open>
                          <summary>{repair.diff.path}</summary>
                          <h4>{t('修改前')}</h4>
                          <ScrollArea as="pre">{repair.diff.before}</ScrollArea>
                          <h4>{t('修改后')}</h4>
                          <ScrollArea as="pre">{repair.diff.after}</ScrollArea>
                          <button
                            disabled={Boolean(busy) || repair.diff.reverted}
                            onClick={() =>
                              void action(t('撤销修复'), async (signal) => {
                                const update = await job<NoteRepairUpdate>('repair.undo', repair.plan.id, signal)
                                setRepair({ ...repair, update, diff: { ...repair.diff!, reverted: true } })
                                refresh()
                              })
                            }
                          >
                            {t('确认撤销修复')}
                          </button>
                        </details>
                      )}
                      {repair.update?.phase === 'review-incomplete' && (
                        <button
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void action(t('重试复审'), async (signal) => {
                              setRepair({ ...repair, update: await job('repair.retry', repair.plan.id, signal) })
                              refresh()
                            })
                          }
                        >
                          {t('仅重试审核')}
                        </button>
                      )}
                    </section>
                  )}
                </NoteReader>}</div>
                <section className="canvas blueprint-workbench-card blueprint-workbench-card--canvas blueprint-view blueprint-view--workbench" style={cardIndexStyle(detailOpen ? 2 : 1)} aria-label={t('蓝图画布')}>
                  <Graph
                    blueprint={blueprint}
                    projection={architecture!}
                    indexing={Boolean(home)}
                    navigation={navigation}
                    navigationKey={selection.index}
                    select={id => {
                      navigate(id); setInspector('detail')
                      setReaderVisit(previous => ({ nodeId: id, visit: { intent: 'body', sequence: (previous?.visit.sequence ?? 0) + 1 } }))
                    }}
                    save={saveLayout}
                    enter={(scopeId, nodeId) => {
                      setSelection(previous => pushNavigation(previous, { scopeId, nodeId }))
                      if (nodeId) {
                        setInspector('detail')
                        setReaderVisit(previous => ({ nodeId, visit: { intent: 'body', sequence: (previous?.visit.sequence ?? 0) + 1 } }))
                      }
                    }}
                    remember={viewport => setSelection(previous => rememberViewport(previous, viewport))}
                    suggestions={suggestionCounts}
                    openSuggestions={id => { navigate(id); setInspector('detail'); setReaderVisit(previous => ({ nodeId: id, visit: { intent: 'suggestions', sequence: (previous?.visit.sequence ?? 0) + 1 } })) }}
                    query={query}
                    matches={matches}
                    canGoBack={selection.index > 0}
                    back={() => setSelection(value => ({ ...value, index: Math.max(0, value.index - 1) }))}
                    fitRef={fitRef}
                    reviews={reviews}
                  />
                </section>
                {discussionOpened.current && (
                  <div className="blueprint-workbench-janus-slot" hidden={!discussion} data-visible={discussion ? 'true' : 'false'}><aside className="blueprint-workbench-card blueprint-workbench-card--janus" style={cardIndexStyle(detailOpen ? 3 : 2)}>
                  <Maintenance
                    visible={discussion}
                    models={models}
                    model={model}
                    setModel={setModel}
                    node={node}
                    nodes={blueprint.nodes}
                    refresh={refresh}
                    close={() => setInspector('detail')}
                  /></aside></div>
                )}
              </>}
            </div>
          )}
        </div>
      )}
    </main>
  )
}
