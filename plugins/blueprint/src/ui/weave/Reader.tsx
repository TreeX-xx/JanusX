import { Button } from '@janusx/ui'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { t } from '../i18n'
import { Select } from '../Select'
import { Markdown } from '../Markdown'
import { ArrowUpRight, ChevronRight, FileText, X } from '../WorkbenchIcons'
import { assetReferences, body, extension, inputRef, linkedItem, kindName, statusName, type Check, type Link, type Project, type Selection } from './model'
import { assetSummary } from './asset-summary'
import { stages } from './work'
import type { View } from './Canvas'
import { Focus, Glyph, LinkIcon, ModuleMark, Pencil, Star, Trace } from './icons'
import { AssetPreview, isText, sizeLabel } from './AssetPreview'
import { openSource, weave, type Original } from './api'

type ReaderProps = View & {
  positions: Map<string, number>; related: boolean; setRelated(related: boolean): void
  starred: boolean; star(): void; edit(original: Original): void; mode(mode: Selection['mode']): void; hide(): void
}
function Condition({ check, select, model }: { check: Check; model: Project; select(ref: string): void }) {
  const { status, expect, proof } = check
  return <details data-check={check.key}>
    <summary><i data-status={status}>{status === 'pass' ? '✓' : status === 'fail' ? '×' : '·'}</i>
      <span>{expect}</span><small data-status={status}>{t(statusName[status])}</small></summary>
    <div className="wv-proof">
      <code>{check.key}</code>
      {proof?.method && <p>{proof.method}</p>}
      {[...check.rules ?? [], ...(check.inputs ?? []).map(inputRef)].map(id => {
        const item = model.items.get(id)
        return <Button variant="plain" disabled={!item} key={id} onClick={() => select(id)} title={item?.path}>
          <Glyph kind={item?.kind ?? 'decision'}/>{item?.title ?? id}</Button>
      })}
      {proof?.report && <Button variant="plain" disabled={!model.items.has(proof.report.path)} onClick={() => select(proof.report!.path)}><FileText size={14}/>{proof.report.path.split('/').at(-1)} · {proof.report.at}</Button>}
      {proof && <code title={proof.basis}>SHA256 · {proof.basis.slice(0, 12)}</code>}
    </div>
  </details>
}
export function Reader({ model, active, selection, select, star, starred, mode, edit, hide, positions, related, setRelated }: ReaderProps) {
  const reading = useRef<HTMLDivElement>(null)
  const [headings, setHeadings] = useState<HTMLElement[]>([])
  const [source, setSource] = useState<Original>()
  const [error, setError] = useState('')
  const links = model.links.get(active.ref) ?? []
  const checks = active.topic?.checks ?? []
  const verification = useRef<HTMLDetailsElement>(null)
  const passed = checks.filter(c => c.status === 'pass').length
  const showChecks = () => {
    if (!verification.current) return
    verification.current.open = true
    verification.current.scrollIntoView({ block: 'start' })
  }
  const module = active.module && model.items.get(active.module)
  const { ref, kind, hash, status, path, parent } = active
  const asset = kind === 'asset'
  const media = asset && !isText(active)
  const heading = useMemo(() => asset && source && extension(active) === 'md'
    ? assetSummary(source.text, 'md').title : undefined, [asset, active, source])
  const fileSize = useMemo(() => asset && source ? sizeLabel(new TextEncoder().encode(source.text).length) : '', [asset, source])
  useEffect(() => {
    setSource(undefined); setError('')
    if (kind === 'input' || media) return
    const request = new AbortController()
    void weave<Original>({ op: 'read', ref }, request.signal).then(result => {
      if (request.signal.aborted) return
      if (result.hash === hash) setSource(result)
      else setError(t('原文已变化，请刷新。'))
    }).catch(e => { if (!request.signal.aborted) setError(String(e)) })
    return () => request.abort()
  }, [ref, hash, kind, media])
  const key = JSON.stringify(['read', ref, related, selection.check])
  useLayoutEffect(() => {
    const pane = reading.current
    if (pane) setHeadings([...pane.querySelectorAll<HTMLElement>('.markdown :is(h2,h3), section > h3')])
    if (!pane || (!related && !source && !error && kind !== 'input' && !media)) return
    const check = selection.check && pane.querySelector<HTMLDetailsElement>('details[data-check="' + CSS.escape(selection.check) + '"]')
    if (check) {
      if (verification.current) verification.current.open = true
      check.open = true
      check.scrollIntoView({ block: 'center' })
    } else pane.scrollTop = positions.get(key) ?? 0
  }, [key, positions, selection.check, source, related, kind, error, media])
  const open = () => openSource(active).catch(e => setError(String(e)))
  const references = asset ? assetReferences(links) : links.filter(l => l.label !== '所属模块')
  const relatedLinks = asset ? references : links
  const preview = references.slice(0, 5)
  const linkRow = (link: Link) => {
    const other = model.items.get(link.ref)
    return <Button variant="plain" className="wv-link" key={link.ref + link.label + link.note} disabled={!other} onClick={() => select(link.ref)} title={other?.path ?? link.ref}>
      <Glyph kind={other?.kind ?? 'knowledge'}/><span>{other?.title ?? link.ref}{link.note && ' · ' + link.note}</span>
      {(!asset || link.changed || link.label !== '引用文档') && <small>{link.changed ? t('来源已变化') : t(link.label)}</small>}<ChevronRight size={13}/>
    </Button>
  }
  return <aside className="wv-reader">
    <nav>
      <Button variant="plain" aria-pressed={!related} onClick={() => setRelated(false)}><FileText size={15}/>{t(asset ? '资料预览' : '原文')}</Button>
      <Button variant="plain" aria-pressed={related} onClick={() => setRelated(true)}><LinkIcon size={15}/>{t(asset ? '引用文档' : '关联')}<small>{relatedLinks.length}</small></Button>
      <Button variant="plain" aria-label={t('收起阅读面板')} onClick={hide}><X size={15}/></Button>
    </nav>
    {!related && headings.length >= 4 && <div className="wv-contents">
      <Select ariaLabel={t('跳至章节')} value="top" options={[{ label: t('跳至章节'), value: 'top' }, ...headings.map((heading, i) =>
        ({ label: heading.firstChild?.textContent || heading.textContent || String(i + 1), value: String(i) }))]}
        onChange={value => headings[Number(value)]?.scrollIntoView({ block: 'start' })}/>
      <Button variant="plain" onClick={() => reading.current?.scrollTo(0, 0)}>{t('回到顶部')}</Button>
    </div>}
    <div className="wv-reading" ref={reading} key={key} onScroll={e => positions.set(key, e.currentTarget.scrollTop)}>
      <div className="wv-context">
        {module && <><Button variant="plain" onClick={() => select(module.ref)}><ModuleMark id={module.ref} size={16}/>{module.title}</Button><span>/</span></>}
        <span>{t(kindName[kind])}</span>
        {fileSize && <small>{fileSize}</small>}
        <div className="wv-space"/>
        <Button variant="plain" title={starred ? t('取消收藏') : t('收藏文档')} aria-pressed={starred} onClick={star}><Star fill={starred ? 'currentColor' : 'none'}/></Button>
        {source?.path && model.writable && <Button variant="plain" title={t('编辑原文')} onClick={() => edit(source)}><Pencil/></Button>}
        <Button variant="plain" title={t('在工作区打开')} onClick={() => void open()}><ArrowUpRight/></Button>
      </div>
      {media && !related && <AssetPreview key={hash} item={active}/>}
      <h2 title={path} className={heading && !related ? 'wv-reading-filename' : undefined}>{related && heading ? heading : active.title}</h2>
      {related && heading && <small>{active.title}</small>}
      {status && <div className="wv-status">
        {active.stage ? <span data-stage={active.stage}><i/>{t(stages[active.stage])}</span> : <span data-status={status}>{t(statusName[status])}</span>}
        {!!checks.length && !related && <Button variant="plain" title={t('查看验收条件')} onClick={showChecks}>
          {t('验证情况')}<ChevronRight size={12}/></Button>}
      </div>}
      {active.topic?.progress && !related && <p className="wv-delivery" data-stage={active.stage}>{active.topic.progress.summary}</p>}
      {active.work && ['review', 'blocked'].includes(active.work.lane) && <div className="wv-block">
        <span>{t(active.work.reason)}{active.work.detail && ' · ' + active.work.detail}</span>
        {[...new Set(active.work.refs)].map(id => {
          const other = model.items.get(id)
          return !other ? <code key={id}>{id}</code> : other !== active && <Button variant="plain" key={id} onClick={() => select(id)}>{other.title}<ChevronRight size={13}/></Button>
        })}
      </div>}
      {error && <p role="alert">{error}</p>}
      {related ? <section>{relatedLinks.length ? relatedLinks.map(linkRow) : <small>{t(asset ? '暂无文档引用此资料' : '暂无关联')}</small>}</section> : <>
        {!!active.topic?.sections.length && <div className="wv-sections">{active.topic.sections.map(s =>
          <Button variant="plain" key={s.key} onClick={() => select(ref + '#section/' + s.key)}><Glyph kind={s.kind}/>
            <small>{t(kindName[s.kind])}</small><span>{s.title}</span><ChevronRight size={13}/></Button>)}</div>}
        {parent && <Button variant="plain" className="wv-parent" onClick={() => select(parent)}><FileText size={14}/>{model.items.get(parent)?.title} · L{active.line}</Button>}
        {kind === 'input' ? <Button variant="plain" className="wv-parent" onClick={() => void open()}>{t('在工作区打开')}<ArrowUpRight size={14}/></Button> :
          media ? null : !source ? !error && <small>{t('正在读取原文…')}</small> :
          kind === 'asset' && !path.toLowerCase().endsWith('.md') ? <pre>{source.text}</pre> : <Markdown text={body(source.text, active)} navigate={select} resolve={href => linkedItem(model, active, href)?.ref}/>}
        {!!checks.length && <details className="wv-verification" ref={verification}>
          <summary><ChevronRight size={14}/><strong>{t('验收条件')}</strong><span/>
            <small>{active.topic?.state === 'draft' ? t('验收标准待确认') :
              t('当前通过 {0} / {1}', { 0: passed, 1: checks.length })}</small></summary>
          <div className="wv-checks">{checks.map(c => <Condition key={c.key} check={c} model={model} select={select}/>)}</div>
        </details>}
        {asset && !preview.length && <section><small>{t('暂无文档引用此资料')}</small></section>}
        {!!preview.length && <section><h3>{t(asset ? '引用此资料' : '关联文档')}<Button variant="plain" onClick={() => setRelated(true)}>{t('全部')} {relatedLinks.length}<ChevronRight size={13}/></Button></h3>{preview.map(linkRow)}</section>}
      </>}
      <code className="wv-path">{path}</code>
    </div>
    <footer>
      <Button variant="plain" onClick={() => { mode('focus') }}><Focus size={15}/>{t('聚焦关联')}</Button>
      <Button variant="plain" className="wv-primary" onClick={() => { mode('trace') }}><Trace size={15}/>{t('追溯路径')}</Button>
    </footer>
  </aside>
}
