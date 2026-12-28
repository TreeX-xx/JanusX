import { useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Clipboard, MessageSquare, Pencil, Pin, Trash2, X } from 'lucide-react'
import { attachPreview, setDesignSession, useDesignSessions, useI18n, type DesignElement } from '../client'
import { Dialog } from './controls'
import { studio, type Media } from './media'

const labels: Record<string, string> = {
  photo: '主视觉图片',
  heading: '主标题',
  subtitle: '副标题',
  action: '行动按钮',
  brand: '品牌名称',
  label: '栏目标题',
  detail: '详情链接',
  previous: '上一幅',
  next: '下一幅',
  category: '导航标题',
  fact0: '信息栏第一项',
  fact1: '信息栏第二项',
  fact2: '信息栏第三项',
}
export function partLabel(target: DesignElement, zh: boolean) {
  return (zh && labels[target.selector.replace(/^#jx-/, '')]) || target.label || target.selector
}

interface Quote {
  target: DesignElement
  note: string
}
type Sheet = 'note' | 'list' | 'draft'

export function useCanvasNotes(owner: string, source: string, lease: string, media: Media, photo?: string | null) {
  const { currentLanguage, t } = useI18n()
  const zh = currentLanguage === 'zh-CN'
  const all = useDesignSessions((s) => s.sessions[owner]?.comments) ?? []
  const notes = all.filter((n) => n.source === source)
  const [sheet, setSheet] = useState<Sheet>()
  const [note, setNote] = useState<Quote>()
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [text, setText] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sample, setSample] = useState('')
  const find = (target: DesignElement) => notes.find((n) => n.target.selector === target.selector)
  const existing = note && find(note.target)
  const close = () => setSheet(undefined)
  function comment(target: DesignElement) {
    setNote({ target, note: find(target)?.text || '' })
    setSheet('note')
  }
  function save(value: string) {
    if (!note) return
    const comments = all.filter((n) => n !== existing)
    if (value)
      comments.splice(existing ? all.indexOf(existing) : comments.length, 0, { source, target: note.target, text: value })
    setDesignSession(owner, { comments })
    close()
  }
  function draft(target?: DesignElement, description?: string) {
    if (target) {
      const item = { target, note: description ?? find(target)?.text ?? '' }
      setQuotes((old) => [...old.filter((q) => q.target.selector !== target.selector), item])
      if (target.selector === '#jx-photo' && photo === 'alpine' && !sample)
        void studio<string>({ type: 'photo', id: 'alpine' }).then(setSample).catch(media.error)
    }
    setCopied(false)
    setSheet('draft')
  }
  async function finish(title: string, attach: boolean) {
    if (!attach || !quotes.length) {
      close()
      return
    }
    setBusy(true)
    try {
      for (const [i, q] of quotes.entries()) {
        const annotation = [q.note, i === quotes.length - 1 ? text.trim() : ''].filter(Boolean).join('\n')
        await attachPreview(lease, title, q.target, annotation || undefined)
      }
      setText('')
      setQuotes([])
      close()
    } catch (error) {
      media.error(error)
    } finally {
      setBusy(false)
    }
  }
  async function copy() {
    const body = [
      ...quotes.map((q) =>
        [source + ' · ' + q.target.selector + ' · ' + partLabel(q.target, zh), q.note].filter(Boolean).join('\n'),
      ),
      text.trim(),
    ]
      .filter(Boolean)
      .join('\n\n')
    try {
      await navigator.clipboard.writeText(body)
      setCopied(true)
    } catch {
      const area = document.createElement('textarea')
      const panel = document.querySelector('.ds-editor:not([hidden]) [role="dialog"]')
      if (!panel) return
      area.value = body
      panel.append(area)
      try {
        area.select()
        if (document.execCommand('copy')) setCopied(true)
        else media.error(zh ? '无法访问剪贴板' : 'Clipboard unavailable')
      } finally {
        area.remove()
      }
    }
  }
  const buttons = (
    <>
      <button className="il-quiet ds-comment-total" aria-label={t('common:design.comments')} onClick={() => setSheet('list')}>
        <MessageSquare />
        {notes.length}
      </button>
    </>
  )
  const clipboard = (quotes.length > 0 || text) && (
    <button className="il-icon" aria-label={zh ? '会话草稿' : 'Draft'} onClick={() => draft()}>
      <Clipboard />
    </button>
  )
  function dialog(root: HTMLElement | null, title: string, canAttach: boolean) {
    if (!root || !sheet) return null
    const image = media.photos.find((p) => p.id === photo)?.src || (photo === 'alpine' ? sample : '')
    const heading =
      sheet === 'note' && note
        ? (zh ? '批注 · ' : 'Comment · ') + partLabel(note.target, zh)
        : sheet === 'list'
          ? (zh ? '全部批注' : 'Comments') + ' · ' + notes.length
          : zh
            ? '会话草稿'
            : 'Draft'
    return createPortal(
      <Dialog key={sheet} docked title={heading} close={close}>
        {sheet === 'note' && note && (
          <>
            <textarea
              rows={3}
              aria-label={zh ? '批注内容' : 'Comment'}
              value={note.note}
              placeholder={zh ? '描述想调整的地方…' : 'Describe the change…'}
              maxLength={2000}
              onChange={(e) => setNote({ ...note, note: e.target.value })}
            />
            <div className="il-dialog-actions">
              {existing && (
                <button className="il-icon" aria-label={t('common:design.removeComment')} onClick={() => save('')}>
                  <Trash2 />
                </button>
              )}
              <span className="il-fill" />
              <button
                className="il-button"
                disabled={!note.note.trim() || (!existing && all.length >= 20)}
                onClick={() => save(note.note.trim())}
              >
                <Pin />
                {existing ? (zh ? '更新批注' : 'Update comment') : zh ? '固定批注' : 'Pin comment'}
              </button>
              <button className="il-solid" disabled={!note.note.trim()} onClick={() => draft(note.target, note.note.trim())}>
                {t('common:design.attach')}
                <ArrowUpRight />
              </button>
            </div>
          </>
        )}
        {sheet === 'list' &&
          (notes.length ? (
            notes.map((n, i) => (
              <button className="ds-note-row" key={n.target.selector} onClick={() => comment(n.target)}>
                <b>{i + 1}</b>
                <span className="il-cut">
                  {partLabel(n.target, zh)} · {n.text}
                </span>
                <Pencil />
              </button>
            ))
          ) : (
            <p className="ds-none">{zh ? '选中元素后，点击「批注」标记修改意见。' : 'Select an element to comment.'}</p>
          ))}
        {sheet === 'draft' && (
          <>
            {quotes.map((q) => (
              <div key={q.target.selector} className="ds-draft-row">
                {q.target.selector === '#jx-photo' && image && (
                  <span className="il-thumb">
                    <img src={image} alt="" />
                  </span>
                )}
                <div>
                  <strong className="il-cut">
                    {title} · {partLabel(q.target, zh)}
                  </strong>
                  <small className="il-cut">{q.note || source + ' · ' + q.target.selector}</small>
                </div>
                <button
                  className="il-icon"
                  aria-label={zh ? '移除引用' : 'Remove reference'}
                  onClick={() => {
                    setQuotes(quotes.filter((x) => x !== q))
                    setCopied(false)
                  }}
                >
                  <X />
                </button>
              </div>
            ))}
            <textarea
              aria-label={zh ? '草稿内容' : 'Draft text'}
              rows={2}
              maxLength={2000}
              placeholder={zh ? '补充修改要求…' : 'More instructions…'}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setCopied(false)
              }}
            />
            <div className="il-dialog-actions">
              <small className="il-muted il-cut">
                {canAttach
                  ? zh
                    ? '加入会话草稿，等待你发送'
                    : 'Added as a draft only'
                  : zh
                    ? '尚未连接会话'
                    : 'No active session'}
              </small>
              <span className="il-fill" />
              <button className="il-button" onClick={() => void copy()} disabled={!quotes.length && !text.trim()}>
                {copied ? (zh ? '已复制' : 'Copied') : zh ? '复制草稿' : 'Copy draft'}
              </button>
              <button className="il-solid" disabled={busy} onClick={() => void finish(title, canAttach)}>
                {zh ? '完成' : 'Done'}
              </button>
            </div>
          </>
        )}
      </Dialog>,
      root,
    )
  }
  return { comment, draft, buttons, clipboard, dialog }
}
