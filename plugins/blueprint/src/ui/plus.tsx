// Note: .agents/notes/blueprint/blueprint-official-plugin.md
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PluginApi, PluginContext } from '@janusx/plugin-sdk'
import { mountBlueprint } from './bootstrap'
import { call, plugin } from './client'
import { Draft } from './draft'
import { t } from './i18n'
import { Select } from './Select'
import { ArrowLeft, ArrowRight, ChevronRight, RefreshCw, Search, X } from './WorkbenchIcons'
import { Canvas } from './weave/Canvas'
import { Editor, type Edit } from './weave/Editor'
import { Reader } from './weave/Reader'
import { Add, Focus, Glyph, Mark, Overview, Panel, Star, Trace } from './weave/icons'
import { initialScope, isModule, kindName, project, statusName, type Project, type Selection, type Snapshot } from './weave/model'
import { weave } from './weave/api'
import './weave/plus.css'

const modes = {
  overview: { icon: Overview, tab: '总览', title: '模块总览' },
  focus: { icon: Focus, tab: '聚焦', title: '关联聚焦' },
  trace: { icon: Trace, tab: '追溯', title: '文档追溯' },
}
type Mode = keyof typeof modes
const filters = ['all', 'requirement', 'architecture', 'decision', 'idea', 'asset', 'untested', 'stale', 'blocked', 'fail', 'retired'] as const
const labels = { ...kindName, ...statusName, all: '全部' }

function Finder({ model, stars, select }: { model: Project; stars: string[]; select(ref: string): void }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState(false)
  const [filter, setFilter] = useState<typeof filters[number]>('all')
  const field = useRef<HTMLInputElement>(null)
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function dismiss(e: PointerEvent) { if (!area.current?.contains(e.target as Node)) setOpen(false) }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') { setOpen(false); field.current?.blur() }
      if ((e.metaKey || e.ctrlKey) && e.key === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault(); setOpen(true); field.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', dismiss) }
  }, [])
  const needle = query.toLowerCase().trim()
  const matches = open ? model.all.filter(i =>
    (!saved || stars.includes(i.ref)) &&
    (filter === 'all' || i.kind === filter || i.status === filter || i.topic?.checks.some(c => c.status === filter)) &&
    (filter === 'retired' || saved || i.status !== 'retired') &&
    [i.title, i.path, i.ref, ...(i.topic?.checks.map(c => c.expect) ?? [])].some(s => s.toLowerCase().includes(needle))) : []
  function visit(ref: string) { select(ref); setOpen(false); field.current?.blur() }
  return <div className="wv-finder" ref={area}>
    <label><Search size={15}/><input type="search" ref={field} value={query} placeholder={t('搜索模块或文档')}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={e => { setQuery(e.target.value); setOpen(true) }}
      onKeyDown={e => { if (e.key === 'Enter' && matches.length) visit(matches[0].ref) }}/></label>
    <button aria-pressed={open && saved} title={t('收藏')} onClick={() => {
      setOpen(!saved || !open); setSaved(!saved || !open); setFilter('all'); setQuery('')
    }}><Star/><span>{t('收藏')}</span></button>
    {open && <div className="wv-pop">
      <div>{filters.map(k => <button key={k} aria-pressed={filter === k && !saved} onClick={() => { setFilter(k); setSaved(false) }}>{t(labels[k])}</button>)}</div>
      <div className="wv-results">
        {matches.map(i => <button key={i.ref} title={i.path} onClick={() => visit(i.ref)}>
          <Glyph kind={i.kind}/><span>{i.title}</span><small>{i.module && model.items.get(i.module)?.title}　{t(kindName[i.kind])}</small>
        </button>)}
        {!matches.length && <p>{saved ? t('暂无收藏') : t('未找到匹配内容')}</p>}
      </div>
    </div>}
  </div>
}

function Workbench({ context }: { context: PluginContext }) {
  const name = context.project!.name
  const [frame, setFrame] = useState<Awaited<ReturnType<PluginApi['views']['getFrame']>>>()
  const [model, setModel] = useState<Project>()
  const [issue, setIssue] = useState('')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [editing, setEditing] = useState<{ edit: Edit; base: Project }>()
  const setEdit = (edit?: Edit) => setEditing(edit && model ? { edit, base: model } : undefined)
  const [reader, setReader] = useState(!matchMedia('(max-width: 820px)').matches)
  const [stars, setStars] = useState<string[]>()
  const [history, setHistory] = useState<{ entries: Selection[]; at: number }>({ entries: [], at: -1 })
  const [diagnostics, setDiagnostics] = useState(false)
  const favorites = useMemo(() => new Draft(plugin().storage, 'weave-favorites'), [])
  const request = useRef<AbortController>()
  const version = useRef<string>()
  const failed = (e: unknown) => setError(String(e))
  const refresh = useCallback(async (manual = false, target?: string) => {
    if (!manual && (document.hidden || request.current)) return
    request.current?.abort()
    const current = new AbortController()
    request.current = current
    if (manual) { setRefreshing(true); setError('') }
    try {
      const result = await weave<Snapshot | { state: 'current' }>({ op: 'snapshot', revision: manual ? undefined : version.current }, current.signal)
      if (current.signal.aborted || result.state === 'current') return
      const next = project(result)
      version.current = next.revision
      setModel(next); setIssue('')
      setHistory(previous => {
        const last = previous.entries[previous.at]
        if (!target && last && next.items.has(last.ref) && (!last.scope || next.items.has(last.scope))) return previous
        const item = next.items.get(target ?? '') ?? next.first
        return { entries: item ? [{ mode: 'overview', ref: item.ref, scope: initialScope(next, item) }] : [], at: item ? 0 : -1 }
      })
    } catch (e) {
      if (!current.signal.aborted) { version.current = undefined; setIssue(String(e).replace(/^Error: /, '')); setModel(undefined) }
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
  function navigate(selection: Selection) {
    if (selection.ref === view.ref && selection.mode === view.mode && selection.scope === view.scope) return
    const entries = [...history.entries.slice(0, history.at + 1), selection].slice(-80)
    setHistory({ entries, at: entries.length - 1 })
  }
  function select(ref: string, search = false) {
    const item = model?.items.get(ref)
    if (!item || !model) return
    const scope = item.module === view.scope || item.module && model.items.get(item.module)?.module === view.scope
      ? view.scope : initialScope(model, item)
    navigate({ ...view, ref, scope: search || view.mode === 'overview' ? scope : view.scope })
    setReader(true)
  }
  function enter(ref: string) {
    navigate({ mode: 'overview', ref, scope: ref })
  }
  function mode(mode: Mode) {
    if (mode !== view.mode) navigate({ ...view, mode, scope: mode === 'overview' ? initialScope(model!, active) : view.scope })
    if (matchMedia('(max-width: 820px)').matches) setReader(false)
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
  const props = model && active ? { model, active, selection: view, select, enter } : undefined
  const trail = model?.trail(view?.scope) ?? []
  const by = (direction: number) => {
    let at = history.at + direction
    for (; history.entries[at]; at += direction) {
      const { ref, scope } = history.entries[at]
      if (model?.items.has(ref) && (!scope || model.items.has(scope))) return at
    }
    return -1
  }
  const create = () => setEdit({ type: 'new', module: isModule(active) ? active!.ref : active?.module ?? view?.scope })
  return <main className="wv">
    <header className="wv-top">
      <Mark size={18}/><strong>{t('蓝图 Plus')}</strong><span>/</span><strong title={name}>{name}</strong>
      {frame?.worktrees?.length && (frame.worktrees.length > 1 || frame.worktrees[0].branch) ? <Select ariaLabel={t('切换工作树')} value={frame.worktreeId ?? ''}
        options={frame.worktrees.map(w => ({ value: w.id, label: w.branch || w.name }))} disabled={frame.worktrees.length < 2}
        onChange={worktreeId => { void plugin().views.requestFrame({ action: 'selectWorktree', worktreeId }).catch(failed) }}/> : null}
      <div className="wv-space"/>
      {model && <Finder model={model} stars={stars ?? []} select={ref => select(ref, true)}/>}
      {model?.writable && !!model.first && <button title={t('新建文档')} onClick={create}><Add size={18}/></button>}
      <button title={t('刷新')} disabled={refreshing} onClick={() => void refresh(true)}><RefreshCw size={15}/></button>
      {active && <button title={t('阅读面板')} aria-pressed={reader} onClick={() => setReader(!reader)}><Panel/></button>}
      {context.workbenchFrame && <button title={t('关闭')} onClick={() => void plugin().views.requestFrame({ action: 'close' }).catch(failed)}><X/></button>}
    </header>
    {error && <div role="alert">{error}<button onClick={() => setError('')}><X size={14}/></button></div>}
    {!!model?.issues.length && <div className="wv-issues">
      <button onClick={() => setDiagnostics(!diagnostics)}>{t('{0} 个索引问题', { 0: model.issues.length })}<ChevronRight size={13}/></button>
      {diagnostics && model.issues.map((issue, i) => <p key={i}>{issue.path} · {issue.error}</p>)}
    </div>}
    {!props || !model || !active ? <div className="wv-empty">
      <Mark size={32}/><h2>{issue || (model ? t('当前工作树还没有可用的脉络文档') : t('正在连接脉络…'))}</h2>
      {issue && <button onClick={() => void call('workflowx.open').catch(failed)}>{t('管理 Weave')}</button>}
      {model?.writable && !model.issues.length && <><p>{t('在当前工作树创建 .weave/module.md，作为项目知识入口。')}</p>
        <button className="wv-primary" onClick={() => setEdit({ type: 'init', name })}>{t('初始化脉络')}</button></>}
    </div> : <div className="wv-main">
      <div className="wv-map">
        <header>
          <div className="wv-head">
            {[-1, 1].map((d, i) => <button key={d} disabled={by(d) < 0} title={t(i ? '前进' : '后退')}
              onClick={() => setHistory({ ...history, at: by(d) })}>{i ? <ArrowRight/> : <ArrowLeft/>}</button>)}
            <h1>{t(modes[view.mode].title)}</h1>
            <div className="wv-space"/>
            {(Object.keys(modes) as Mode[]).map(key => {
              const { icon: Icon, tab } = modes[key]
              return <button className="wv-tab" key={key} aria-pressed={view.mode === key} title={t(tab)} onClick={() => mode(key)}><Icon size={15}/><span>{t(tab)}</span></button>
            })}
          </div>
          <div className="wv-trail">
            {view.mode !== 'overview' ? active.title : !trail.length ? t('{0} 个模块 · {1} 篇文档 · {2} 份资料',
              { 0: model.modules.length, 1: model.topics.length - model.modules.length, 2: model.assets.length }) :
              <><button onClick={() => navigate({ ...view, scope: undefined, ref: trail[0].ref })}>{name}</button>{trail.map(m =>
                <button key={m.ref} onClick={() => enter(m.ref)}><ChevronRight size={12}/>{m.title}</button>)}</>}
          </div>
        </header>
        <div className="wv-surface"><Canvas {...props}/></div>
      </div>
      {reader && <Reader key={active.ref} {...props} starred={!!stars?.includes(active.ref)} star={star} mode={mode}
        edit={original => setEdit({ type: 'edit', original })} hide={() => setReader(false)}/>}
    </div>}
    {editing && <Editor edit={editing.edit} model={model ?? editing.base} unavailable={model ? '' : issue} close={() => setEdit(undefined)}
      saved={ref => { setEdit(undefined); setReader(true); void refresh(true, ref) }}/>}
  </main>
}
mountBlueprint((context, transitioning) => context.project && !transitioning
  ? <Workbench key={context.project.rootId} context={context}/>
  : <main className="empty">{t('请选择项目')}</main>)
