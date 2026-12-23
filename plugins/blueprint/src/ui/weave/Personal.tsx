// weave:blueprint-knowledge-to-delivery
import { Button, Input, Textarea } from '@janusx/ui'
import type { JsonValue, PluginStoredValue } from '@janusx/plugin-sdk'
import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { acceptPreview, library, libraryKey, prepareView, replaceView, type Library, type Position, type Scene, type ViewSpec } from '../../shared/personal-view'
import { plugin } from '../client'
import { t } from '../i18n'
import { Select } from '../Select'
import { X } from '../WorkbenchIcons'
import { weave } from './api'
import { Add, Mark, Pencil } from './icons'
import { Ideas, Dependencies, type MapSpec } from './Maps'
import { SceneView } from './Scene'
import type { Item, Project, Selection } from './model'

function message(e: unknown) {
  const reason = String(e)
  if (/VIEW_STALE|VIEW_CONFLICT|STORAGE_CONFLICT/.test(reason)) return t('视图或依据已更新，请重新核对预览。')
  if (/VIEW_LIMIT|QUOTA/.test(reason)) return t('本地视图空间不足，请精简定义。')
  return t('无法载入视图') + ' · ' + reason.slice(0, 220)
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <p role="alert">{t('无法载入视图')}</p> : this.props.children }
}

function newId() { return 'view-' + crypto.randomUUID() }
function starter(item: Item, model: Project): Scene {
  const topic = item.topic ?? model.items.get(item.parent ?? '')?.topic ?? model.first?.topic
  const source = { topic: topic?.id ?? 'topic' }
  const steps = (topic?.checks ?? []).slice(0, 16).map(c => ({
    id: c.key, label: c.key.toUpperCase(), source: { ...source, check: c.key },
  }))
  return { version: 1, id: newId(), title: (topic?.title ?? t('我的视图')).slice(0, 100), kind: 'scene', steps,
    nodes: [{ id: 'subject', x: 12, y: 50, icon: 'file', source, field: 'title' },
      ...(steps.length ? steps : [{ id: 'state', source }]).map(s => ({
        id: 'state-' + s.id, x: 88, y: 50, icon: 'check' as const, source: s.source, field: 'status' as const,
        tone: 'green' as const, when: steps.length ? [s.id] : undefined,
      }))],
    edges: (steps.length ? steps : [{ id: 'state' }]).map(s => ({
      from: 'subject', to: 'state-' + s.id, style: 'flow', tone: 'green',
    })) }
}

type Editing = { spec: ViewSpec; revision: number; asMap?: boolean }
function Definition({ edit, cancel, submit }: { edit: Editing; cancel(): void; submit(spec: unknown): Promise<void> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [raw, setRaw] = useState(() => edit.asMap ? edit.spec.title : JSON.stringify(edit.spec, null, 2))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  async function apply() {
    setBusy(true)
    try { await submit(edit.asMap ? { ...edit.spec, title: raw.trim() } : JSON.parse(raw)) }
    catch (e) { setError(message(e)); setBusy(false) }
  }
  return <dialog className="wv-editor pv-definition" ref={dialog} onCancel={cancel}>
    <header><strong>{edit.asMap ? t('保存为专属视图') : t('视图定义')}</strong>
      <Button variant="plain" title={t('关闭')} onClick={cancel}><X/></Button></header>
    {edit.asMap ? <Input aria-label={t('视图名称')} value={raw} maxLength={100} onChange={e => setRaw(e.target.value)}/> :
      <Textarea aria-label="ViewSpec" spellCheck={false} value={raw} maxLength={24000} rows={16} onChange={e => setRaw(e.target.value)}/>}
    <small>{t('仅保存在本机当前工作树，原文保持不变。')}</small>
    {error && <div role="alert">{error}</div>}
    <footer><Button variant="plain" onClick={cancel}>{t('取消')}</Button>
      <Button variant="plain" className="wv-primary" disabled={busy || !raw.trim()} onClick={() => void apply()}>
        {edit.asMap ? t('保存') : t('预览视图')}</Button></footer>
  </dialog>
}

// Watch once per worktree. The sidebar and editor must present the same revision.
export function usePersonalViews() {
  const [storage, setStorage] = useState<{ revision: number; book: Library }>()
  const [error, setError] = useState('')
  useEffect(() => {
    const life = new AbortController()
    const receive = (values: Record<string, PluginStoredValue>) => {
      const result = values[libraryKey]
      if (life.signal.aborted || !result) return
      try {
        const book = library(result.value)
        setStorage(old => old && old.revision >= result.revision ? old : { revision: result.revision, book })
      } catch (e) { setError(message(e)) }
    }
    void plugin().storage.watch({ keys: [libraryKey] }, receive, { signal: life.signal })
      .then(r => receive(r.values)).catch(e => { if (!life.signal.aborted) setError(message(e)) })
    return () => life.abort()
  }, [])
  return { storage, setStorage, error }
}

type Props = {
  views: ReturnType<typeof usePersonalViews>
  create: boolean; created(): void
  model: Project; active: Item; selection: Selection; stars: string[]
  open(ref: string, check?: string): void
  choose(next: Selection, replace?: boolean): void
}

export function Personal({ model, active, selection, stars, open, choose, views, create, created }: Props) {
  const index = useMemo(() => new Map(model.topics.map(t => [t.id, t])), [model])
  const [editing, setEditing] = useState<Editing>()
  const [moving, setMoving] = useState<{ id: string; revision: number; positions: Position[] }>()
  const [busy, setBusy] = useState(false)
  const { storage, setStorage, error: loadError } = views
  const [error, setError] = useState('')
  const live = useRef<AbortController>()
  useEffect(() => {
    const request = new AbortController()
    live.current = request
    return () => request.abort()
  }, [])
  const book = storage?.book ?? { saved: [] }, revision = storage?.revision ?? 0
  const personal = selection.mode === 'personal'
  const pending = book.preview
  useEffect(() => {
    if (!create || !personal || !storage) return
    if (!pending) setEditing({ spec: starter(active, model), revision })
    created()
  }, [create, personal, storage, pending, active, model, revision, created])
  const selected = selection.personal ?? (pending ? '*' : book.saved[0]?.spec.id)
  const preview = personal && pending && selected === '*'
  const current = personal ? (preview ? pending.view : book.saved.find(v => v.spec.id === selected) ?? book.saved[0]) : undefined
  const spec = current?.spec ?? (personal ? undefined : selection.mode === 'ideas'
    ? { version: 1 as const, kind: 'ideas' as const, title: t('想法地图'), id: 'ideas' }
    : { version: 1 as const, kind: 'dependencies' as const, title: t('工程依赖'), id: 'dependencies' })
  const show = (id?: string) => {
    setMoving(undefined)
    choose({ mode: 'personal', ref: active.ref, personal: id })
  }
  async function store(next: Library, expected: number) {
    const signal = live.current!.signal
    signal.throwIfAborted()
    if (expected !== revision) throw Error('VIEW_CONFLICT')
    const checked = library(next)
    const result = await plugin().storage.set({ key: libraryKey, value: JSON.parse(JSON.stringify(checked)) as JsonValue,
      expectedRevision: expected }, { signal })
    signal.throwIfAborted()
    setStorage(old => old && old.revision > result.revision ? old : { book: checked, revision: result.revision })
  }
  async function update(work: () => Promise<void>) {
    setBusy(true); setError('')
    try { await work() } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  async function submit(raw: unknown, edit: Editing) {
    if (edit.revision !== revision) throw Error('VIEW_CONFLICT')
    const previous = book.saved.find(v => v.spec.id === (raw as ViewSpec)?.id)
    const view = await prepareView(index, raw, previous)
    if (edit.asMap) {
      await store(replaceView(book, view), edit.revision)
      show(view.spec.id)
    } else {
      if (pending && pending.view.spec.id !== view.spec.id) throw Error(t('先保存或放弃现有预览。'))
      await store({ ...book, preview: { token: crypto.randomUUID(), view } }, edit.revision)
      show('*')
    }
    setEditing(undefined)
  }
  const map: MapSpec | undefined = spec && spec.kind !== 'scene' ? { ...spec, ...selection.map } : undefined
  const mapProps = { model, active: active.ref, stars, open, change: (s: MapSpec, focus?: string) => {
    const filters = s.kind === 'ideas' ? { module: s.module, query: s.query } : { module: s.module }
    choose({ ...selection, map: filters, ref: focus ?? selection.ref, check: undefined }, !focus)
  } }
  const positions = moving && moving.id === current?.spec.id ? moving.positions : undefined
  const move = (position: Position) => setMoving(m => m && ({ ...m, positions: [...m.positions.filter(p => p.id !== position.id), position] }))
  const previous = book.previous
  const options = [...(pending ? [{ value: '*', label: t('待保存') + ' · ' + pending.view.spec.title }] : []),
    ...book.saved.map(v => ({ value: v.spec.id, label: v.spec.title }))]
  return <div className="pv">
    <div className="pv-toolbar">
      {personal && !!options.length && <Select ariaLabel={t('我的视图')} disabled={!!positions}
        options={options} value={preview ? '*' : current?.spec.id ?? ''} onChange={show}/>}
      {!personal && <small>{selection.mode === 'ideas' ? t('按所属模块整理') : t('箭头指向被依赖的模块')}</small>}
      <div className="wv-space"/>
      {!!storage && !busy && !personal && map && <Button variant="plain" onClick={() => setEditing({
        spec: { ...map, id: newId(), title: (map.module ? model.items.get(map.module)?.title + ' · ' : '') + map.title },
        revision, asMap: true })}><Add size={14}/>{t('保存为专属视图')}</Button>}
      {!!storage && !busy && personal && (positions && current ? <>
        <Button variant="plain" onClick={() => setMoving(undefined)}>{t('取消')}</Button>
        <Button variant="plain" onClick={() => setMoving({ ...moving!, positions: [] })}>{t('还原布局')}</Button>
        <Button variant="plain" className="wv-primary" onClick={() => void update(async () => {
          await store(replaceView(book, { ...current, positions }), moving!.revision)
          setMoving(undefined)
        })}>{t('保存布局')}</Button></> : <>
        {previous && !pending && <Button variant="plain" title={previous.spec.title} onClick={() => void update(async () => {
          await store(replaceView({ ...book, previous: undefined }, previous), revision); show(previous.spec.id)
        })}>{t('恢复上一版')}</Button>}
        {current && !pending && <Button variant="plain" onClick={() => setEditing({ spec: current.spec, revision })}><Pencil size={14}/>{t('编辑定义')}</Button>}
        {current?.spec.kind === 'scene' && !pending && <Button variant="plain" onClick={() =>
          setMoving({ id: current.spec.id, positions: current.positions, revision })}>{t('调整布局')}</Button>}
        {!pending && <Button variant="plain" onClick={() => setEditing({ spec: starter(active, model), revision })}>
          <Add size={14}/>{t('新建视图')}</Button>}
        {current && !pending && <Button variant="plain" title={t('移除视图')} onClick={() => void update(async () => {
          await store({ saved: book.saved.filter(v => v !== current), previous: current }, revision); show()
        })}><X size={14}/></Button>}
        {pending && !preview && <Button variant="plain" className="wv-primary" onClick={() => show('*')}>{t('定位到预览')}</Button>}
        {preview && <>
          <Button variant="plain" onClick={() => setEditing({ spec: pending.view.spec, revision })}>{t('编辑定义')}</Button>
          <Button variant="plain" onClick={() => void update(async () => {
            await store({ ...book, preview: undefined }, revision); show()
          })}>{t('放弃预览')}</Button>
          <Button variant="plain" className="wv-primary" onClick={() => void update(async () => {
            const snapshot = await weave<{ state: string }>({ op: 'snapshot', revision: model.revision }, live.current!.signal)
            if (snapshot.state !== 'current') throw Error('VIEW_STALE')
            await store(await acceptPreview(index, book, pending.token), revision); show(pending.view.spec.id)
          })}>{t('保存视图')}</Button>
        </>}
      </>)}
    </div>
    {(error || loadError) && <p role="alert">{error || loadError}</p>}
    {positions && <small>{t('拖动节点或用方向键移动，保存后保留布局。')}</small>}
    {preview && book.saved.some(v => v.spec.id === current?.spec.id) && <p className="pv-warning">{t('保存将更新同一标识的个人视图。')}</p>}
    {personal && !current && !!storage && <div className="wv-empty"><Mark size={30}/><h2>{t('创建你的第一张视图')}</h2>
      <p>{t('在项目对话中描述你想看的内容，或从想法和依赖页保存当前范围。')}</p>
      <Button variant="plain" className="wv-primary" disabled={busy} onClick={() => void update(async () => {
        const spec = starter(active, model)
        await submit(spec, { spec, revision })
      })}>{t('从当前文档创建')}</Button></div>}
    <Boundary key={spec?.id ?? ''}>
      {map?.kind === 'ideas' && <Ideas {...mapProps} spec={map}/>}
      {map?.kind === 'dependencies' && <Dependencies {...mapProps} spec={map}/>}
      {current?.spec.kind === 'scene' && <SceneView index={index} view={current} spec={current.spec} open={open}
        positions={positions ?? current.positions} move={positions ? move : undefined}/>}
    </Boundary>
    {editing && <Definition edit={editing} cancel={() => setEditing(undefined)} submit={raw => submit(raw, editing)}/>}
  </div>
}
