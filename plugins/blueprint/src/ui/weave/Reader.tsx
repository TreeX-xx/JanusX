import { useEffect, useState } from 'react'
import { plugin } from '../client'
import { t } from '../i18n'
import { Markdown } from '../Markdown'
import { ArrowUpRight, ChevronRight, FileText, X } from '../WorkbenchIcons'
import { body, kindName, statusName, type Check, type Link, type Selection } from './model'
import type { View } from './Canvas'
import { Focus, Glyph, LinkIcon, Pencil, Star, Trace } from './icons'
import { weave, type Original } from './api'

type ReaderProps = View & {
  starred: boolean; star(): void; edit(original: Original): void; mode(mode: Selection['mode']): void; hide(): void
}
function Condition({ check, select }: { check: Check; select(ref: string): void }) {
  const { status, expect, proof } = check
  return <details>
    <summary><i data-status={status}>{status === 'pass' ? '✓' : status === 'fail' ? '×' : '·'}</i>
      <span>{expect}</span><small data-status={status}>{t(statusName[status])}</small></summary>
    <div className="wv-proof">
      <code>{check.key}</code>
      {proof?.method && <p>{proof.method}</p>}
      {check.inputs?.map(input => <code key={input}>{input}</code>)}
      {proof?.report && <button onClick={() => select(proof.report!.path)}><FileText size={14}/>{proof.report.path.split('/').at(-1)} · {proof.report.at}</button>}
      {proof && <code title={proof.basis}>SHA256 · {proof.basis.slice(0, 12)}</code>}
    </div>
  </details>
}
export function Reader({ model, active, select, star, starred, mode, edit, hide }: ReaderProps) {
  const [related, setRelated] = useState(false)
  const [source, setSource] = useState<Original>()
  const [error, setError] = useState('')
  const links = model.links.get(active.ref) ?? []
  const checks = active.topic?.checks ?? []
  const module = active.module && model.items.get(active.module)
  const { ref, kind, hash, status, path, parent } = active
  useEffect(() => {
    setSource(undefined); setError('')
    if (kind === 'input') return
    const request = new AbortController()
    void weave<Original>({ op: 'read', ref }, request.signal).then(result => {
      if (request.signal.aborted) return
      if (result.hash === hash) setSource(result)
      else setError(t('原文已变化，请刷新。'))
    }).catch(e => { if (!request.signal.aborted) setError(String(e)) })
    return () => request.abort()
  }, [ref, hash, kind])
  const open = async () => {
    try {
      const expectedVersion = hash ?? (await weave<{ version: string }>({ op: 'input', path })).version
      await plugin().workspace.openDocument({ path, expectedVersion })
    } catch (e) { setError(String(e)) }
  }
  const preview = links.filter(l => l.label !== '所属模块').slice(0, 5)
  const linkRow = (link: Link) => {
    const other = model.items.get(link.ref)
    return <button className="wv-link" key={link.ref + link.label + link.note} disabled={!other} onClick={() => select(link.ref)} title={other?.path ?? link.ref}>
      <Glyph kind={other?.kind ?? 'knowledge'}/><span>{other?.title ?? link.ref}{link.note && ' · ' + link.note}</span>
      <small>{link.changed ? t('来源已变化') : t(link.label)}</small><ChevronRight size={13}/>
    </button>
  }
  return <aside className="wv-reader">
    <nav>
      <button aria-pressed={!related} onClick={() => setRelated(false)}><FileText size={15}/>{t('原文')}</button>
      <button aria-pressed={related} onClick={() => setRelated(true)}><LinkIcon size={15}/>{t('关联')}<small>{links.length}</small></button>
      <button aria-label={t('收起阅读面板')} onClick={hide}><X size={15}/></button>
    </nav>
    <div className="wv-reading">
      <div className="wv-context">
        {module && <><button onClick={() => select(module.ref)}>{module.title}</button><span>/</span></>}
        <span>{t(kindName[kind])}</span>
        <div className="wv-space"/>
        <button title={t('收藏')} aria-pressed={starred} onClick={star}><Star fill={starred ? 'currentColor' : 'none'}/></button>
        {source?.path && model.writable && <button title={t('编辑原文')} onClick={() => edit(source)}><Pencil/></button>}
        <button title={t('在工作区打开')} onClick={() => void open()}><ArrowUpRight/></button>
      </div>
      <h2 title={path}>{active.title}</h2>
      {status && <div className="wv-status"><span data-status={status}>◷　{t(statusName[status])}</span>
        {!!checks.length && <span> · {t('{0} / {1} 项通过', { 0: checks.filter(c => c.status === 'pass').length, 1: checks.length })}</span>}</div>}
      {error && <p role="alert">{error}</p>}
      {related ? <section>{links.length ? links.map(linkRow) : <small>{t('暂无关联')}</small>}</section> : <>
        {parent && <button className="wv-parent" onClick={() => select(parent)}><FileText size={14}/>{model.items.get(parent)?.title} · L{active.line}</button>}
        {kind === 'input' ? <button className="wv-parent" onClick={() => void open()}>{t('在工作区打开')}<ArrowUpRight size={14}/></button> :
          !source ? !error && <small>{t('正在读取原文…')}</small> :
          kind === 'asset' && !path.endsWith('.md') ? <pre>{source.text}</pre> : <Markdown text={body(source.text, active)}/>}
        {!!checks.length && <section><h3>{t('验收条件')}<small>{checks.length}</small></h3>{checks.map(c => <Condition key={c.key} check={c} select={select}/>)}</section>}
        {!!preview.length && <section><h3>{t('关联文档')}<button onClick={() => setRelated(true)}>{t('全部')} {links.length}<ChevronRight size={13}/></button></h3>{preview.map(linkRow)}</section>}
      </>}
      <code className="wv-path">{path}</code>
    </div>
    <footer>
      <button onClick={() => { mode('focus') }}><Focus size={15}/>{t('聚焦关联')}</button>
      <button className="wv-primary" onClick={() => { mode('trace') }}><Trace size={15}/>{t('追溯路径')}</button>
    </footer>
  </aside>
}
