import { Button, Input, Textarea } from '@janusx/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { diffLines } from 'diff'
import { t } from '../i18n'
import { X } from '../WorkbenchIcons'
import { Select } from '../Select'
import { kindName, type Project, type Kind } from './model'
import { weave, problems, type Original, type Plan } from './api'

export type Edit = { type: 'init'; name: string } | { type: 'edit'; original: Original } | { type: 'new' | 'import'; module?: string
  seed?: { title: string; text: string; id?: string; revision?: string; committed?(ref: string): void } }
function Diff({ before, after }: { before: string; after: string }) {
  const changes = useMemo(() => diffLines(before, after, { maxEditLength: 2000 }), [before, after])
  return <pre className="wv-diff">{changes ? changes.map((part, i) =>
    <span key={i} className={part.added ? 'added' : part.removed ? 'removed' : ''}>{part.value}</span>) :
    <><span className="removed">{before}</span><span className="added">{after}</span></>}</pre>
}
export function Editor({ edit, model, unavailable, close, saved }: {
  edit: Edit; model: Project; unavailable: string; close(): void; saved(ref: string): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [original, setOriginal] = useState(edit.type === 'edit' ? edit.original : undefined)
  const seed = 'seed' in edit ? edit.seed : undefined
  const adopting = edit.type === 'new' && !!seed
  const [draft, setDraft] = useState(original?.text ?? seed?.text ?? '')
  const [role, setRole] = useState<Kind>(adopting ? 'decision' : model.modules.length ? 'idea' : 'module')
  const [title, setTitle] = useState(edit.type === 'init' ? edit.name : seed?.title ?? '')
  const [id, setId] = useState(seed?.id ?? '')
  const importing = edit.type === 'import'
  const file = useRef<HTMLInputElement>(null)
  const [reused, setReused] = useState('')
  const [parent, setParent] = useState(edit.type === 'new' || edit.type === 'import' ? edit.module ?? model.modules[0]?.ref ?? '' : '')
  const [plan, setPlan] = useState<Plan>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [latest, setLatest] = useState<Original>()
  useEffect(() => { dialog.current?.showModal() }, [])
  const stale = original && original.hash !== model.items.get(original.ref)?.hash
  const header = ['---', 'id: ' + id, ...(role === 'knowledge' ? [] : ['role: ' + role]),
    'state: ' + (role === 'module' || adopting ? 'confirmed' : 'draft'), '---', '# ' + title.trim(), ''].join('\n')
  const text = edit.type === 'edit' || importing ? draft : header + '\n' + draft + '\n'
  const target = edit.type === 'init' ? 'project' : original?.ref ?? id
  const valid = importing ? parent && title && draft : edit.type === 'edit' ? draft.trim() && original?.text !== draft :
    title.trim() && (edit.type === 'init' || (/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(id) && (parent || role === 'module')))
  async function load(selected: File) {
    setBusy(true); setTitle(''); setDraft(''); setError('')
    try {
      if (!/^[^.].*\.(md|txt|json)$/.test(selected.name) || !selected.size || selected.size > 2 * 1024 * 1024) throw Error()
      const content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await selected.arrayBuffer())
      if (content.includes('\0')) throw Error()
      setTitle(selected.name); setDraft(content)
    } catch { setError(t('请选择不超过 2 MB 的 UTF-8 文本文件。')) }
    finally { setBusy(false) }
  }
  const submit = async () => {
    if (busy || unavailable || !model.writable) return
    setBusy(true); setError('')
    try {
      if (seed?.revision) {
        const check = await weave<{ state: string }>({ op: 'snapshot', revision: seed.revision })
        if (check.state !== 'current') throw Error(t('依据已变，推演待复核'))
      }
      if (reused) return saved(reused)
      if (plan) {
        const result = await weave<{ status: string }>({ op: 'apply', previewId: plan.previewId })
        if (result.status !== 'applied') throw new Error(t(problems.uncertain))
        seed?.committed?.(target)
        saved(importing ? plan.path : target)
      } else {
        const request = original ? { op: 'preview', ref: original.ref, hash: original.hash, text }
          : importing ? { op: 'import', module: parent, name: title, text }
          : edit.type === 'init' ? { op: 'init', name: title.trim() }
          : { op: 'create', module: parent || undefined, folder: role === 'module', id, text }
        const preview = await weave<Plan | { status: 'reused'; path: string }>(request)
        if (preview.status === 'reused') { setReused(preview.path); return }
        if (preview.status !== 'preview') throw new Error(t('没有内容变化'))
        if (edit.type === 'init' && preview.truncated) throw new Error(t(problems.limit))
        setPlan(preview)
      }
    } catch (cause) { setPlan(undefined); setError(String(cause)) }
    finally { setBusy(false) }
  }
  return <dialog className="wv-editor" ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <header><strong>{plan ? t('核对更改') : adopting ? t('采纳为项目决策') : importing ? t('导入资料') : edit.type === 'init' ? t('初始化脉络') : original ? t('编辑原文') : t('新建文档')}</strong>
      <Button variant="plain" aria-label={t('关闭')} disabled={busy} onClick={close}><X/></Button></header>
    {(plan || original) && <code>{plan?.path ?? original?.path}</code>}
    {stale && !latest && <div role="alert">{t(problems.conflict)} <Button variant="plain" disabled={busy} onClick={() => {
      setPlan(undefined)
      void weave<Original>({ op: 'read', ref: original.ref }).then(setLatest).catch(e => setError(String(e)))
    }}>{t('对比最新原文')}</Button></div>}
    {reused ? <><p>{t('相同资料已收录，可直接打开原件。')}</p><code>{reused}</code></> :
      importing && !plan ? <>
        <div className="wv-file">
          <Select getPortalContainer={() => dialog.current} ariaLabel={t('所属模块')} value={parent}
            options={model.modules.map(m => ({ value: m.ref, label: m.title }))} onChange={setParent}/>
          <input type="file" ref={file} hidden accept=".md,.txt,.json" onChange={e => {
            const selected = e.target.files?.[0]
            if (selected) void load(selected)
            e.target.value = ''
          }}/>
          {!seed && <Button variant="plain" disabled={busy} onClick={() => file.current?.click()}>{t('选择文件')}</Button>}
        </div>
        <small>{seed ? t('导出包含所有版本。确认后将在所选模块的项目资料中创建 JSON 文件。') : t('可导入 .md、.txt、.json 原件。图片和 PDF 可放入模块的 assets/ 目录后刷新。')}</small>
        {title && <code>{title}</code>}
      </> : latest ? <Diff before={latest.text} after={draft}/> : plan ?
      <Diff before={original?.text ?? ''} after={edit.type === 'init' ? plan.after : text}/> : <>
      {adopting && <p>{t('请核对并编辑要采纳的内容。确认后将新增一篇已确认的决策，原需求保持不变。')}</p>}
      {!original && <Input aria-label={t('标题')} autoFocus value={title} maxLength={200} placeholder={t('标题')} onChange={e => setTitle(e.target.value)}/>}
      {edit.type === 'new' && <div className="wv-fields">
        <Select getPortalContainer={() => dialog.current} ariaLabel={t('类型')} disabled={adopting} value={role} options={(['idea', 'requirement', 'decision', 'knowledge', 'module'] as const)
          .map(value => ({ value, label: t(kindName[value]) }))} onChange={value => setRole(value as Kind)}/>
        <Select getPortalContainer={() => dialog.current} ariaLabel={t('所属模块')} value={parent} options={[
          ...(role === 'module' || !model.modules.length ? [{ value: '', label: t('项目根目录') }] : []),
          ...model.modules.map(m => ({ value: m.ref, label: m.title }))]} onChange={setParent}/>
        <Input aria-label={t('文档标识')} value={id} maxLength={128} placeholder={t('文档标识，例如 retry-policy')} onChange={e => setId(e.target.value)}/>
      </div>}
      {edit.type !== 'init' && <Textarea aria-label={t('原文')} spellCheck={false} autoFocus={!!original} value={draft}
        placeholder="Markdown" onChange={e => setDraft(e.target.value)}/>}
    </>}
    {(error || unavailable) && <div role="alert">{unavailable || error}</div>}
    <footer>
      <Button variant="plain" disabled={busy} onClick={() => { if (reused) setReused(''); else if (latest) setLatest(undefined); else if (plan) setPlan(undefined); else close() }}>
        {plan || latest || reused ? t('返回编辑') : t('取消')}</Button>
      {latest ? <Button variant="plain" className="wv-primary" onClick={() => { setOriginal(latest); setLatest(undefined); setError('') }}>{t('以最新原文为基准继续编辑')}</Button> :
        <Button variant="plain" className="wv-primary" disabled={!valid || busy || !!stale || !!unavailable || !model.writable} onClick={() => void submit()}>{reused ? t('打开原件') : plan ? t('确认写入') : t('预览更改')}</Button>}
    </footer>
  </dialog>
}
