// weave:blueprint-install
import { Button } from '@janusx/ui'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Viewport } from '@xyflow/react'
import type { PluginApi, PluginContext } from '@janusx/plugin-sdk'
import { mountBlueprint } from './bootstrap'
import { call, plugin } from './client'
import { Draft } from './draft'
import { t } from './i18n'
import { Select } from './Select'
import { ArrowLeft, ArrowRight, ChevronRight, RefreshCw, X } from './WorkbenchIcons'
import { Personal, usePersonalViews } from './weave/Personal'
import { Scenarios } from './weave/Scenarios'
import { useScenarios } from './weave/scenario-store'
import { Sidebar } from './weave/Sidebar'
import { Assets } from './weave/Assets'
import { Board } from './weave/Board'
import { Finder } from './weave/Finder'
import { TraceView } from './weave/TraceView'
import { Canvas } from './weave/Canvas'
import { Directory, overviewFor } from './weave/Overview'
import { Editor, type Edit } from './weave/Editor'
import { Reader } from './weave/Reader'
import { Add, Focus, Glyph, Mark, Overview, Panel } from './weave/icons'
import { initialScope, inLibrary, isModule, onBoard, project, sameSelection, type AssetFilter, type BoardFilter, type Project, type Selection, type Snapshot } from './weave/model'
import { openSource, weave } from './weave/api'
import './weave/plus.css'
import './weave/views.css'
import './weave/assets.css'
import './weave/personal.css'
import './weave/scenarios.css'

const modes = {
  overview: '模块总览', work: '需求看板', ideas: '想法地图', assets: '项目资料',
  scenarios: '推演', dependencies: '工程依赖', personal: '专属视图', focus: '聚焦关联', trace: '追溯路径',
}
type Mode = keyof typeof modes
const compactWidth = matchMedia('(max-width: 1100px)')
function watchWidth(update: () => void) {
  compactWidth.addEventListener('change', update)
  return () => compactWidth.removeEventListener('change', update)
}
const narrow = () => matchMedia('(max-width: 820px)').matches
function Workbench({ context }: { context: PluginContext }) {
  const name = context.project!.name
  const views = usePersonalViews()
  const scenarios = useScenarios()
  const [newView, setNewView] = useState(false)
  const autoCompact = useSyncExternalStore(watchWidth, () => compactWidth.matches)
  const [compactOverride, setCompact] = useState<boolean>()
  const compact = compactOverride ?? autoCompact
  function closeOverlay() { if (narrow()) setCompact(undefined) }
  const [frame, setFrame] = useState<Awaited<ReturnType<PluginApi['views']['getFrame']>>>()
  const [model, setModel] = useState<Project>()
  const [issue, setIssue] = useState('')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState<{ edit: Edit; base: Project }>()
  const setEdit = (edit?: Edit) => setEditing(edit && model ? { edit, base: model } : undefined)
  const [reader, setReader] = useState(!narrow())
  const surface = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>()).current
  const cameras = useRef(new Map<string, Viewport>()).current
  const returnTo = useRef<HTMLElement>()
  const [stars, setStars] = useState<string[]>()
  const [history, setHistory] = useState<{ entries: Selection[]; at: number }>({ entries: [], at: -1 })
  const [diagnostics, setDiagnostics] = useState(false)
  const favorites = useMemo(() => new Draft(plugin().storage, 'weave-favorites'), [])
  const request = useRef<AbortController>()
  const loaded = useRef<Project>()
  const failed = (e: unknown) => setError(String(e))
  const refresh = useCallback(async (manual = false, target?: string) => {
    if (!manual && (document.hidden || request.current)) return
    request.current?.abort()
    const current = new AbortController()
    request.current = current
    if (manual) { setRefreshing(true); setError('') }
    try {
      const prior = loaded.current
      const result = await weave<Snapshot | { state: 'current' }>({ op: 'snapshot', revision: manual ? undefined : prior?.revision }, current.signal)
      if (current.signal.aborted || result.state === 'current') return
      const next = project(result)
      loaded.current = next
      setModel(next); setIssue('')
      setHistory(previous => {
        const last = previous.entries[previous.at]
        const selected = last && next.items.get(last.ref)
        if (last && selected && (!target || last.ref === target) && (last.mode !== 'assets' || inLibrary(next, selected, last.assets))
          && (!last.scope || next.items.has(last.scope)) && (!last.anchor || next.items.has(last.anchor))) {
          // Follow a selected card moved by another writer, leaving deliberately empty filters alone.
          const lane = selected.stage
          if (last.mode === 'work' && last.filter?.lane && lane && lane !== last.filter.lane &&
              prior?.items.get(last.ref)?.stage === last.filter.lane) {
            const entries = previous.entries.slice()
            entries[previous.at] = { ...last, filter: { ...last.filter, lane } }
            return { ...previous, entries }
          }
          return previous
        }
        const item = next.items.get(target ?? '') ?? next.first
        if (!item) return { entries: [], at: -1 }
        if (!target && last?.mode === 'assets') {
          const replacement = next.materials.find(i => inLibrary(next, i, last.assets))
          const entries = previous.entries.slice()
          entries[previous.at] = { ...last, ref: replacement?.ref ?? item.ref, related: false }
          return { entries, at: previous.at }
        }
        // A personal view can outlive its selected source. Retain the missing binding.
        if (!target && last && (last.mode === 'personal' || last.mode === 'ideas' || last.mode === 'dependencies')) {
          const entries = previous.entries.slice()
          entries[previous.at] = { ...last, ref: item.ref, check: undefined, related: false }
          return { entries, at: previous.at }
        }
        const entries = target ? previous.entries.slice(0, previous.at + 1) : []
        entries.push(item.kind === 'asset' ? { mode: 'assets', ref: item.ref } :
          { mode: 'overview', ref: item.ref, scope: initialScope(next, item) })
        return { entries, at: entries.length - 1 }
      })
    } catch (e) {
      if (!current.signal.aborted) { loaded.current = undefined; setIssue(String(e).replace(/^Error: /, '')); setModel(undefined) }
    } finally {
      if (request.current === current) { request.current = undefined; setRefreshing(false) }
    }
  }, [])
  useEffect(() => {
    const updateFrame = () => {
      if (context.workbenchFrame) void plugin().views.getFrame().then(setFrame).catch(failed)
    }
    updateFrame()
    void favorites.read().then(value => setStars(Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])).catch(failed)
    const update = () => { void refresh() }
    update()
    const timer = window.setInterval(update, 5000)
    window.addEventListener('focus', updateFrame)
    window.addEventListener('focus', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      request.current?.abort(); window.clearInterval(timer)
      window.removeEventListener('focus', updateFrame)
      window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update)
    }
  }, [favorites, refresh, context.workbenchFrame])
  const view = history.entries[history.at]
  const active = model?.items.get(view?.ref)
  const origin = model?.items.get(view?.anchor ?? '') ?? active
  const library = view?.mode === 'assets'
  const files = library && model ? model.materials.filter(item => inLibrary(model, item, view.assets)) : []
  const inspectable = model && active && (!library || inLibrary(model, active, view.assets))
  const isMap = view?.mode === 'scenarios' || view?.mode === 'ideas' || view?.mode === 'dependencies' || view?.mode === 'personal'
  const surfaceKey = JSON.stringify([view?.mode, view?.mode === 'overview' ? view.scope :
    view?.mode === 'work' ? view.filter : library ? view.assets : isMap ? view?.personal : origin?.ref])
  useLayoutEffect(() => {
    const el = surface.current
    if (!el) return
    el.scrollTop = positions.get(surfaceKey) ?? 0
    if (!positions.has(surfaceKey)) el.querySelector('[data-ref][aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }, [surfaceKey, positions, !!model])
  function navigate(selection: Selection) {
    if (sameSelection(selection, view)) return
    const entries = [...history.entries.slice(0, history.at + 1), selection].slice(-80)
    setHistory({ entries, at: entries.length - 1 })
  }
  function layout(next: Pick<Selection, 'graph' | 'page' | 'map'>) {
    const entries = history.entries.slice()
    entries[history.at] = { ...view, ...next }
    setHistory({ ...history, entries })
  }
  function showReader() {
    if (!reader && document.activeElement instanceof HTMLElement) returnTo.current = document.activeElement
    setReader(true)
  }
  function hideReader() {
    setReader(false)
    if (returnTo.current?.isConnected) returnTo.current.focus({ preventScroll: true })
    returnTo.current = undefined
  }
  function inspectFile(ref: string, related: boolean) {
    if (document.activeElement instanceof HTMLElement) returnTo.current = document.activeElement
    navigate({ mode: 'assets', ref, assets: view.assets, related })
    showReader()
  }
  function select(ref: string, search = false) {
    const item = model?.items.get(ref)
    if (!item || !model) return
    if (item.kind === 'asset' && (search || library)) {
      navigate({ mode: 'assets', ref, assets: !search && inLibrary(model, item, view.assets) ? view.assets : undefined })
      showReader()
      if (search) requestAnimationFrame(() => surface.current?.querySelector('[data-ref][aria-pressed=true]')?.scrollIntoView({ block: 'center' }))
      return
    }
    if (isMap && !search) {
      navigate({ ...view, ref, related: false, check: undefined })
      showReader()
      return
    }
    let mode = view.mode
    if (search) mode = item.status === 'retired' || item.kind === 'input' ? 'focus' : 'overview'
    else if (library || view.mode === 'work' && item.kind !== 'requirement') mode = 'focus'
    const nearby = ref === view.scope || item.module === view.scope ||
      (!!item.module && model.items.get(item.module)?.module === view.scope)
    const scope = search ? (isModule(item) ? ref : item.module ?? initialScope(model, item)) :
      mode === 'overview' && !nearby ? initialScope(model, item) : view.scope
    const filter = mode === 'work' && !onBoard(model, item, view.filter) ? undefined : view.filter
    navigate({ mode, ref, scope, anchor: mode === 'trace' ? view.anchor : undefined, branch: mode === 'trace' ? view.branch : undefined, filter,
      graph: mode === 'overview' && scope === view.scope && !search ? view.graph : undefined })
    showReader()
    if (search) requestAnimationFrame(() => surface.current?.querySelector('[data-ref][aria-pressed=true]')?.scrollIntoView({ block: 'center' }))
  }
  function enter(ref: string) {
    navigate({ mode: 'overview', ref, scope: ref, filter: view.filter })
    if (narrow()) setReader(false)
  }
  function trace(ref: string, check?: string) {
    const fromAsset = check && view.mode === 'trace' && origin?.kind === 'asset'
    navigate({ mode: 'trace', ref, anchor: fromAsset ? origin.ref : ref, branch: fromAsset ? ref : undefined,
      scope: view.scope, check, filter: view.filter })
    if (check) showReader()
    else if (narrow()) setReader(false)
  }
  function filterBoard(filter: BoardFilter) {
    if (!model || !active) return
    const selected = onBoard(model, active, filter) ? active : model.requirements.find(i => onBoard(model, i, filter))
    navigate({ mode: 'work', ref: selected?.ref ?? active.ref, scope: view.scope, filter })
  }
  function materials(assets?: AssetFilter) {
    if (!active || !model) return
    const selected = inLibrary(model, active, assets) ? active : model.materials.find(i => inLibrary(model, i, assets))
    navigate({ mode: 'assets', ref: selected?.ref ?? active.ref, assets,
      related: library && selected === active && view.related })
    if (narrow()) setReader(false)
  }
  function scenario(file?: number) {
    if (!active) return
    closeOverlay()
    setReader(false)
    navigate({ mode: 'scenarios', ref: active.ref, check: view.check, personal: file ? String(file) : undefined })
  }
  function personal(id?: string, create = false) {
    if (!active) return
    closeOverlay()
    setNewView(create)
    navigate({ mode: 'personal', ref: active.ref, personal: id })
    if (narrow()) setReader(false)
  }
  function mode(mode: Mode) {
    if (!model || !active) return
    closeOverlay()
    if (mode === 'trace') return trace(active.ref)
    if (exploring && page?.mode === mode && model.items.has(page.ref)) return restore(parentPage)
    if (mode === 'assets') {
      return materials(library ? view.assets : undefined)
    }
    if (mode === 'dependencies' && mode !== view.mode) {
      const member = model.items.get(active.parent ?? '') ?? active
      const module = isModule(member) ? member : model.items.get(member.module ?? '')
      const selected = module && module !== model.root && isModule(module) ? module.ref : undefined
      navigate({ mode, ref: selected ?? active.ref, map: { module: selected } })
    } else if (mode === 'work' && mode !== view.mode) {
      const parent = model.items.get(active.parent ?? '')
      const subject = [active, parent, origin].find(i => i && onBoard(model, i))
      const filter = subject && !onBoard(model, subject, view.filter) ? undefined : view.filter
      const previous = history.entries.slice(0, history.at).reverse().find(e => e.mode === 'work' && model.items.has(e.ref))
      const last = previous && model.items.get(previous.ref)
      const item = subject ?? (last && onBoard(model, last, filter) ? last : model.requirements.find(i => onBoard(model, i, filter)))
      navigate({ mode, ref: item?.ref ?? active.ref, scope: view.scope, filter })
    } else if (mode !== view.mode) {
      navigate({ mode, ref: active.ref, scope: mode === 'overview' ? initialScope(model, active) : view.scope, filter: view.filter })
    }
    if (narrow()) setReader(false)
  }
  function star() {
    if (!stars || !active) return
    const next = stars.includes(active.ref) ? stars.filter(s => s !== active.ref) : [...stars, active.ref]
    setStars(next)
    void favorites.write(next).catch(async e => {
      failed(e)
      const saved = await favorites.read().catch(() => null)
      setStars(Array.isArray(saved) ? saved.filter((v): v is string => typeof v === 'string') : [])
    })
  }
  const props = model && active ? { model, active, selection: view, select, enter, trace } : undefined
  const overview = props && view.mode === 'overview' ? overviewFor(props) : undefined
  const trail = model?.trail(view?.scope).filter(i => i !== model.root) ?? []
  const by = (direction: number) => {
    let at = history.at + direction
    for (; history.entries[at]; at += direction) {
      const { ref, scope, anchor } = history.entries[at]
      if (model?.items.has(ref) && (!scope || model.items.has(scope)) && (!anchor || model.items.has(anchor))) return at
    }
    return -1
  }
  const exploring = view?.mode === 'focus' || view?.mode === 'trace'
  let parentPage = history.at
  while (parentPage >= 0 && ['focus', 'trace'].includes(history.entries[parentPage].mode)) parentPage--
  const page = history.entries[parentPage]
  function restore(at: number) {
    setHistory({ ...history, at })
    if (narrow()) setReader(false)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || editing || !active || document.querySelector('.wv-pop,dialog[open]')) return
      if (e.key === 'Escape' && narrow() && !compact) { e.preventDefault(); closeOverlay() }
      else if (e.key === 'Escape' && reader && (narrow() || library)) { e.preventDefault(); hideReader() }
      else if (e.key === 'Escape' && exploring && page && model?.items.has(page.ref)) { e.preventDefault(); restore(parentPage) }
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault()
        const at = by(e.key === 'ArrowLeft' ? -1 : 1)
        if (at >= 0) restore(at)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const create = () => setEdit({ type: 'new', module: isModule(active) ? active!.ref : active?.module ?? view?.scope })
  return <main className="wv">
    <header className="wv-top">
      <Mark size={18}/><strong>{t('蓝图 Plus')}</strong><span>/</span><strong title={name}>{name}</strong>
      {frame?.worktrees?.length && (frame.worktrees.length > 1 || frame.worktrees[0].branch) ? <Select ariaLabel={t('切换工作树')} value={frame.worktreeId ?? ''}
        options={frame.worktrees.map(w => ({ value: w.id, label: w.branch || w.name }))} disabled={frame.worktrees.length < 2}
        onChange={worktreeId => { void plugin().views.requestFrame({ action: 'selectWorktree', worktreeId }).catch(failed) }}/> : null}
      <div className="wv-space"/>
      {model && <Finder model={model} stars={stars ?? []} select={ref => select(ref, true)}/>}
      {model?.writable && !!model.first && <Button variant="plain" title={t('新建文档')} onClick={create}><Add size={18}/></Button>}
      <Button variant="plain" title={t('刷新')} disabled={refreshing} onClick={() => void refresh(true)}><RefreshCw size={15}/></Button>
      {inspectable && <Button variant="plain" title={t('阅读面板')} aria-pressed={reader} onClick={reader ? hideReader : showReader}><Panel/></Button>}
      {context.workbenchFrame && <Button variant="plain" title={t('关闭')} onClick={() => void plugin().views.requestFrame({ action: 'close' }).catch(failed)}><X/></Button>}
    </header>
    {error && <div role="alert">{error}<Button variant="plain" onClick={() => setError('')}><X size={14}/></Button></div>}
    {scenarios.error && <div role="alert">{scenarios.error}<Button variant="plain" onClick={scenarios.clear}><X size={14}/></Button></div>}
    {!!model?.issues.length && <div className="wv-issues">
      <Button variant="plain" onClick={() => setDiagnostics(!diagnostics)}>{t('{0} 个索引问题', { 0: model.issues.length })}<ChevronRight size={13}/></Button>
      {diagnostics && model.issues.map((issue, i) => <p key={i}>{issue.path} · {issue.error}</p>)}
    </div>}
    {!props || !model || !active ? <div className="wv-empty">
      <Mark size={32}/><h2>{issue || (model ? t('当前工作树还没有可用的脉络文档') : t('正在连接脉络…'))}</h2>
      {issue && <Button variant="plain" onClick={() => void call('weave.open').catch(failed)}>{t('管理 Weave')}</Button>}
      {model?.writable && !model.issues.length && <><p>{t('在当前工作树创建 .weave/module.md，作为项目知识入口。')}</p>
        <Button variant="plain" className="wv-primary" onClick={() => setEdit({ type: 'init', name })}>{t('初始化脉络')}</Button></>}
    </div> : <div className="wv-main">
      <Sidebar current={page ?? view} scenario={scenario} scenarios={scenarios.entries} compact={compact} mode={mode} personal={personal} book={views.storage?.book}
        toggle={() => setCompact(!compact)}/>
      <div className="wv-map" data-mode={view.mode}>
        <header>
          <div className="wv-head">
            {[-1, 1].map((d, i) => <Button variant="plain" key={d} disabled={by(d) < 0} title={t(i ? '前进' : '后退')}
              onClick={() => restore(by(d))}>{i ? <ArrowRight/> : <ArrowLeft/>}</Button>)}
            {exploring && page && model.items.has(page.ref) && <Button variant="plain" className="wv-back" onClick={() => restore(parentPage)}>
              <span>{t(modes[page.mode])}</span><ChevronRight size={14}/>
            </Button>}
            <h1>{t(modes[view.mode])}</h1>
            {library && <small aria-live="polite">{t('{0} 份资料', { 0: files.length === model.materials.length
              ? files.length : files.length + ' / ' + model.materials.length })}</small>}
            <div className="wv-space"/>
            {overview && <Button variant="plain" title={t('依赖')} onClick={() => mode('dependencies')}>
              <Glyph kind="architecture"/>{t('工程依赖')}
            </Button>}
            {library && model.writable && !!model.modules.length && <Button variant="plain" className="wv-primary"
              onClick={() => setEdit({ type: 'import', module: view.assets?.module ?? active.module })}><Add size={15}/>{t('导入资料')}</Button>}
          </div>
          {!library && view.mode !== 'scenarios' && <div className="wv-pathbar">
            <div className="wv-trail">
              {isMap ? t('当前文档') + ' · ' + active.title : view.mode === 'work' ? t('按工程进度分组') :
                view.mode !== 'overview' ? origin?.title : !trail.length ? t('{0} 个模块 · {1} 篇文档 · {2} 份资料',
                { 0: model.modules.length - Number(!!model.root), 1: model.topics.length - model.modules.length, 2: model.assets.length }) :
                <><Button variant="plain" onClick={() => navigate({ ...view, scope: model.root?.ref, ref: model.first!.ref })}>{model.root?.title ?? name}</Button>{trail.map(m =>
                  <Button variant="plain" key={m.ref} onClick={() => enter(m.ref)}><ChevronRight size={12}/>{m.title}</Button>)}</>}
            </div>
            {overview?.dense && overview.connected && <Button variant="plain" className="wv-switch"
              onClick={() => layout({ graph: !view.graph })}>
              {view.graph ? <Overview size={14}/> : <Focus size={14}/>}
              {view.graph ? t('按模块浏览') : t('显示模块连线')}
            </Button>}
          </div>}
        </header>
        <div className="wv-surface" key={surfaceKey} ref={surface} onScroll={e => positions.set(surfaceKey, e.currentTarget.scrollTop)}>
          {library ? <Assets {...props} rows={files} reading={reader} inspect={inspectFile}
            open={item => void openSource(item).catch(failed)} change={materials}/> :
            view.mode === 'scenarios' ? <Scenarios store={scenarios} model={model} slot={Number(view.personal)} select={scenario}
              anchor={active.topic || active.parent ? active.ref + (view.check && active.topic ? '#' + view.check : '') : active.module}
              edit={setEdit} open={(ref, check) => { navigate({ ...view, ref, check, related: false }); showReader() }}/> :
            isMap ? <Personal views={views} create={newView} created={() => setNewView(false)}
              model={model} active={active} selection={view} stars={stars ?? []}
              open={(ref, check) => { navigate({ ...view, ref, check, related: false }); showReader() }}
              choose={(next, replace) => replace ? layout({ map: next.map }) : navigate(next)}/> :
            view.mode === 'work' ? <Board {...props} filter={view.filter ?? {}} change={filterBoard}/> :
            view.mode === 'trace' ? <TraceView {...props} branch={branch => navigate({ ...view, ref: origin!.ref, branch, related: false, check: undefined })}/> :
            overview && (!overview.connected || overview.dense && !view.graph) ? <Directory groups={overview.groups} view={props}/> :
            <Canvas {...props} overview={overview} cameras={cameras} layout={layout}/>}
        </div>
      </div>
      {inspectable && reader && <Reader key={active.ref} {...props} starred={!!stars?.includes(active.ref)} star={star} mode={mode}
        positions={positions} related={!!view.related} setRelated={related => navigate({ ...view, related, check: undefined })}
        edit={original => setEdit({ type: 'edit', original })} hide={hideReader}/>}
    </div>}
    {editing && <Editor edit={editing.edit} model={model ?? editing.base} unavailable={model ? '' : issue} close={() => setEdit(undefined)}
      saved={ref => { setEdit(undefined); setReader(true); void refresh(true, ref) }}/>}
  </main>
}
mountBlueprint((context, transitioning) => context.project && !transitioning
  ? <Workbench key={context.project.rootId} context={context}/>
  : <main className="empty">{t('请选择项目')}</main>)
