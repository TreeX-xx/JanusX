// weave:blueprint-scenarios
import { Button, Input } from '@janusx/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { importScenario, reference, scenarioBasis, scenarioNote, type ScenarioVersion } from '../../shared/scenario'
import { resolveSource, type ViewIndex } from '../../shared/personal-view'
import { plugin } from '../client'
import { t } from '../i18n'
import { Select } from '../Select'
import { ArrowLeft, ArrowRight, FileText, Search, icon } from '../WorkbenchIcons'
import { CheckBox, Glyph, Pencil } from './icons'
import { statusName, type Project } from './model'
import type { Edit } from './Editor'
import type { ScenarioEntry, useScenarios } from './scenario-store'
import { weave } from './api'

const Play = icon('M6 3l14 9L6 21Z')
const Pause = icon('M8 4v16M16 4v16')
const Fork = icon('M5 6h5c6 0 3 12 9 12M5 18h5c6 0 3-12 9-12M16 3l3 3-3 3M16 15l3 3-3 3')
type Props = {
  store: ReturnType<typeof useScenarios>; model: Project; slot: number; anchor?: string
  select(slot?: number): void; edit(edit: Edit): void; open(ref: string, check?: string): void
}

function status(version: ScenarioVersion) {
  return t(version.adopted ? '已采纳' : version.saved ? '已保存' : '草稿')
}

async function propose(text: string, failed: (reason: string) => void) {
  failed('')
  try { await plugin().workspace.proposeTerminal({ text }) }
  catch { failed(t('无法打开项目对话，请稍后重试或在输入框使用 #推演。')) }
}

function Library({ store, select, anchor }: Props) {
  const [archived, setArchived] = useState(false)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const upload = useRef<HTMLInputElement>(null)
  const rows = store.entries.filter(({ file }) => file.archived === archived &&
    [file.title, ...file.versions.map(v => v.spec.question)].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  async function load(file: File) {
    setError('')
    if (!store.empty) return setError(t('推演库已满，请先导出并清理不再需要的文件。'))
    try {
      if (!file.size || file.size > 256 * 1024) throw Error()
      const next = importScenario(JSON.parse(await file.text()))
      if (await store.update(store.empty, next)) select(store.empty.slot)
    } catch { setError(t('推演文件格式不正确')) }
  }
  return <div className="pv sc">
    <div className="pv-tools sc-filters">
      <label><Search/><Input aria-label={t('搜索推演')} placeholder={t('搜索推演')} value={query} onChange={e => setQuery(e.target.value)}/></label>
      <Button variant="plain" aria-pressed={!archived} onClick={() => setArchived(false)}>{t('最近推演')}</Button>
      <Button variant="plain" aria-pressed={archived} onClick={() => setArchived(true)}>{t('已归档')}</Button>
      <div className="wv-space"/>
      <input type="file" hidden accept=".json" ref={upload} onChange={e => {
        const file = e.currentTarget.files?.[0]
        if (file) void load(file)
        e.currentTarget.value = ''
      }}/>
      <Button variant="plain" disabled={!store.ready || store.busy} onClick={() => upload.current?.click()}>{t('导入推演')}</Button>
      <Button variant="plain" className="wv-primary" onClick={() => void propose(anchor
        ? t('#推演 参考 {0}，', { 0: anchor }) : t('#推演 '), setError)}><Fork/>{t('发起推演')}</Button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!rows.length ? <div className="wv-empty"><Fork size={30}/>
      <h2>{t(archived || query ? '没有匹配的推演' : '从一个问题开始推演')}</h2>
      {!query && !archived && <p>{t('在项目对话输入 #推演，描述想比较的变化。')}</p>}
    </div> : rows.map(({ file, slot }) => {
      const last = file.versions.at(-1)!
      return <Button variant="plain" className="sc-row" key={slot} onClick={() => select(slot)}>
        <Fork size={18}/><span><strong>{file.title}</strong><small>{last.spec.question}</small></span>
        <small>V{file.versions.length} · {status(last)}</small>
        <time>{new Date(last.created).toLocaleDateString()}</time><ArrowRight size={14}/>
      </Button>
    })}
    <p className="sc-hint">{t('仅保存在本机当前工作树。可将推演导出到项目资料，或单独采纳结论。')}</p>
  </div>
}

function useEvidence(index: ViewIndex, version?: ScenarioVersion) {
  const [result, setResult] = useState<{ version: ScenarioVersion; index: ViewIndex; stale: boolean[] }>()
  useEffect(() => {
    if (!version) return
    let active = true
    void scenarioBasis(index, version.spec).catch(() => [] as string[]).then(values => {
      if (active) setResult({ version, index, stale: version.basis.map((v, i) => v !== values[i]) })
    })
    return () => { active = false }
  }, [index, version])
  return result && result.index === index && result.version === version ? result.stale : undefined
}

function Playback({ version, index, parent, open, stale }: {
  version: ScenarioVersion; index: ViewIndex; parent?: ScenarioVersion; open: Props['open']; stale?: boolean[]
}) {
  const { spec } = version
  const [at, choose] = useState(0)
  const [playing, play] = useState(false)
  const [compare, setCompare] = useState(false)
  const step = spec.steps[at]
  const target = resolveSource(index, step.source)
  const check = target?.check
  const priorStale = useEvidence(index, parent)
  const stopped = !stale || stale[at]
  const last = at === spec.steps.length - 1
  const jump = (i: number) => { play(false); choose(i) }
  useEffect(() => {
    if (!playing) return
    if (last || stopped) { play(false); return }
    const timer = window.setTimeout(() => choose(at + 1), 4200)
    return () => window.clearTimeout(timer)
  }, [at, playing, last, stopped])
  return <>
    <div className="sc-question">
      <h2>{spec.question}</h2>
      <p><span>{t('方案假设')}</span>{spec.assumption}</p>
    </div>
    <div className="sc-track">
      {spec.steps.length > 1 && <Button variant="plain" title={t(playing ? '暂停' : '回放')} aria-label={t(playing ? '暂停' : '回放')}
        disabled={stopped} onClick={() => { if (last) choose(0); play(!playing) }}>{playing ? <Pause/> : <Play/>}</Button>}
      <div className="pv-steps">{spec.steps.map((item, i) => <Button variant="plain" key={i} aria-pressed={at === i}
        data-stale={stale?.[i]} onClick={() => jump(i)}><small>{String(i + 1).padStart(2, '0')}</small>{item.label}</Button>)}</div>
    </div>
    {!stale ? <p>{t('正在核对来源')}</p> : stale[at] ?
      <p role="status" className="pv-warning">{t(target ? '依据已变，推演待复核' : '缺失引用')} · {reference(step)}</p> :
      <div className="pv-pan sc-canvas">
        <div className="sc-branch">
          <Button variant="plain" className="sc-origin" disabled={!target} onClick={() => target && open(target.ref, check?.key)}>
            <Glyph kind="architecture" size={23}/><span>{step.label}</span>
          </Button>
          <svg className="sc-paths" aria-hidden="true" viewBox="0 0 128 200" preserveAspectRatio="none">
            <defs><marker id="sc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0 0 10 5 0 10Z" fill="context-stroke"/></marker></defs>
            <path d="M0 100 C60 100 57 50 126 50" markerEnd="url(#sc-arrow)"/>
            <path className="sc-flow" d="M0 100 C60 100 57 150 126 150" markerEnd="url(#sc-arrow)"/>
          </svg>
          <article><h3><CheckBox/>{t('当前约定')}</h3><p>{step.current}</p></article>
          <article className="sc-hypothesis"><h3><Fork/>{t('提案 · 假设')}</h3><p>{step.proposed}</p></article>
        </div>
        {step.unknown && <p className="sc-unknown"><strong>{t('待确认')}</strong>{step.unknown}</p>}
      </div>}
    <section className="pv-evidence sc-evidence">
      <header><h3>{t('依据与验收')}</h3><div className="wv-space"/>
        <small>{check ? t(statusName[check.status as keyof typeof statusName] ?? '待验证') : t('未关联验收条件')}</small>
      </header>
      <Button variant="plain" disabled={!target} onClick={() => target && open(target.ref, check?.key)}>
        <FileText/><span>{target?.title ?? reference(step)}</span><small>{check?.key}</small><ArrowRight size={14}/>
      </Button>
      {check && <p>{check.expect}</p>}
    </section>
    {stale && !stale.some(Boolean) && <section className="sc-result">
      <h3>{t('推演结论')}<small>{t('模型分析，非实测结果')}</small></h3>
      <p>{spec.conclusion}</p>
    </section>}
    {parent && <Button variant="plain" aria-pressed={compare} onClick={() => setCompare(!compare)}>
      <Fork/>{t('对比来源版本')} V{version.parent}
    </Button>}
    {parent && compare && <section className="pv-evidence sc-compare">
      <h3>V{version.parent} · {parent.spec.question}</h3>
      <p>{parent.spec.assumption}</p>
      {parent.spec.steps.map((s, i) => <p key={i}><strong>{s.label}</strong> · {priorStale?.[i] === false ? s.proposed : t('待复核')}</p>)}
      {priorStale && !priorStale.some(Boolean) && <p>{parent.spec.conclusion}</p>}
    </section>}
  </>
}

function Detail({ store, model, entry, select, open, edit }: Props & { entry: ScenarioEntry }) {
  const { file, slot } = entry
  const [chosen, setChosen] = useState<number>()
  const number = Math.min(chosen ?? file.versions.length, file.versions.length)
  const version = file.versions[number - 1]
  const [action, setAction] = useState<'rename' | 'remove' | 'continue'>()
  const [name, setName] = useState(file.title)
  const [error, setError] = useState('')
  const index = useMemo(() => new Map(model.topics.map(t => [t.id, t])), [model])
  const stale = useEvidence(index, version)
  const current = stale && !stale.some(Boolean)
  const first = index.get(version.spec.steps[0].source.topic)
  const module = first?.role === 'module' ? first.id : first?.module
  const mark = (adopted?: string) => store.update(entry, { ...file, versions: file.versions.map(v =>
    v === version ? { ...v, saved: true, adopted } : v) })
  async function save() {
    try {
      const check = await weave<{ state: string }>({ op: 'snapshot', revision: model.revision })
      if (!current || check.state !== 'current') throw Error(t('依据已变，推演待复核'))
      await mark()
    } catch (cause) { setError(String(cause)) }
  }
  const adopt = () => edit({ type: 'new', module, seed: {
    title: version.spec.title, text: scenarioNote(version), id: 'scenario-' + crypto.randomUUID().slice(0, 8),
    revision: model.revision, committed: ref => { void mark(ref) },
  } })
  const share = () => edit({ type: 'import', module, seed: {
    title: 'scenario-' + slot + '-v' + file.versions.length + '.json', text: JSON.stringify(file, null, 2),
  } })
  return <div className="pv sc">
    <div className="pv-toolbar">
      <Button variant="plain" onClick={() => select()}><ArrowLeft size={14}/>{t('全部推演')}</Button>
      <Select ariaLabel={t('推演版本')} value={String(number)} options={file.versions.map((v, i) => ({
        value: String(i + 1), label: 'V' + (i + 1) + ' · ' + v.spec.title,
      })).reverse()} onChange={value => { setChosen(Number(value)); setAction(undefined); setError('') }}/>
      <small>{file.archived ? t('已归档') : stale?.some(Boolean) ? t('待复核') : status(version)}</small>
      <div className="wv-space"/>
      {version.adopted && <Button variant="plain" disabled={!model.items.has(version.adopted)}
        onClick={() => open(version.adopted!)}>{t('查看已采纳决策')}</Button>}
      {!file.archived && <>
        <Button variant="plain" aria-pressed={action === 'continue'} onClick={() => setAction(action === 'continue' ? undefined : 'continue')}>
          <Fork size={15}/>{t('继续推演')}</Button>
        {!version.adopted && model.writable && <Button variant="plain" disabled={!current || store.busy} onClick={adopt}>{t('采纳为知识')}</Button>}
        {!version.saved && <Button variant="plain" className="wv-primary" disabled={!current || store.busy}
          onClick={() => void save()}>{t('保存推演')}</Button>}
      </>}
    </div>
    {action === 'continue' && <div className="sc-hint">
      {t('补充问题后发送，即可从此版本分支。')}
      <Input readOnly onFocus={e => e.target.select()} aria-label={t('继续推演')} value={t('#推演 继续文件 {0} 的 V{1}，', { 0: slot, 1: number })}/>
      <Button variant="plain" className="wv-primary" onClick={() => void propose(t('#推演 继续文件 {0} 的 V{1}，', { 0: slot, 1: number }), setError)}>
        {t('带到项目对话')}<ArrowRight size={14}/>
      </Button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <Playback key={version.created + '-' + number} version={version} index={index} stale={stale}
      parent={version.parent ? file.versions[version.parent - 1] : undefined} open={open}/>
    <div className="pv-toolbar sc-manage">
      <strong>{file.title}</strong><small>№ {slot} · {new Date(version.created).toLocaleDateString()}</small>
      <div className="wv-space"/>
      <Button variant="plain" title={t('重命名')} onClick={() => { setName(file.title); setAction('rename') }}><Pencil size={14}/>{t('重命名')}</Button>
      <Button variant="plain" disabled={!model.writable} onClick={share}>{t('导出到项目资料')}</Button>
      <Button variant="plain" disabled={store.busy} onClick={() => { setAction(undefined); void store.update(entry, { ...file, archived: !file.archived }) }}>
        {t(file.archived ? '恢复' : '归档')}</Button>
      {file.archived && <Button variant="plain" onClick={() => setAction('remove')}>{t('删除')}</Button>}
    </div>
    {action === 'rename' && <div className="pv-tools">
      <Input autoFocus aria-label={t('推演名称')} maxLength={100} value={name} onChange={e => setName(e.target.value)}/>
      <Button variant="plain" onClick={() => setAction(undefined)}>{t('取消')}</Button>
      <Button variant="plain" disabled={store.busy || !name.trim()} onClick={() => {
        void store.update(entry, { ...file, title: name.trim() }).then(ok => { if (ok) setAction(undefined) })
      }}>{t('保存')}</Button>
    </div>}
    {action === 'remove' && <div className="pv-tools pv-warning">
      {t('将删除所有本地版本，已采纳的知识保持不变。')}
      <Button variant="plain" onClick={() => setAction(undefined)}>{t('取消')}</Button>
      <Button variant="plain" disabled={store.busy} onClick={() => void store.update(entry).then(ok => { if (ok) select() })}>{t('确认删除')}</Button>
    </div>}
  </div>
}

export function Scenarios(props: Props) {
  const entry = props.store.entries.find(e => e.slot === props.slot)
  return entry ? <Detail {...props} entry={entry}/> : <Library {...props}/>
}
