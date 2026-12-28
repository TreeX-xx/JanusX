import { Image as ImageIcon, ImagePlus, MessageSquare, Pencil, Sparkles, Type } from 'lucide-react'
import { useEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { parts, type TextPart } from '../../../../src/shared/design/studio'
import { call, useI18n, type DesignElement } from '../client'
import type { Picture } from './ImageLibrary'
import type { Canvas } from './useCanvas'
import { Dialog, PhotoGrid } from './controls'
import { studio, type Media } from './media'

type Action = 'image' | 'generate' | 'text'
export function CanvasActions({
  media,
  canvas,
  source,
  selection,
  port,
  frame,
  placing,
  placed,
  comment,
  attach,
}: {
  media: Media
  canvas: Canvas
  source: string
  selection: DesignElement | null
  port: MessagePort
  frame: RefObject<HTMLIFrameElement>
  placing?: Picture
  placed: () => void
  comment: () => void
  attach: () => void
}) {
  const { currentLanguage, t } = useI18n()
  const zh = currentLanguage === 'zh-CN'
  const { data } = canvas
  const [action, setAction] = useState<Action>()
  const [candidate, setCandidate] = useState<Picture>()
  const [field, setField] = useState<TextPart>('heading')
  const [text, setText] = useState('')
  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const [requested, setRequested] = useState<{ terminal: string; thread: string; existing: Set<string> }>()
  const [defaultCover, setDefaultCover] = useState('')
  const hero = data?.layout === 'hero'
  const empty = !!data && !hero && !data.image && !data.text.heading
  const hasImage = !!data?.image
  const imageLabel = hasImage ? (zh ? '替换图片' : 'Replace image') : zh ? '插入图片' : 'Insert image'
  const textField = data && parts.find((key) => selection?.selector === '#jx-' + key)
  const activeImage = !selection || selection.selector === '#jx-photo'
  const assets = media.records.filter((p) => p.designs.includes(source)).map((p) => p.id)
  const root = frame.current?.closest<HTMLElement>('.ds-editor')
  const results = requested
    ? media.photos.filter((p, i) => {
        const origin = media.records[i].origin
        return (
          origin?.terminal === requested.terminal &&
          (!requested.thread || requested.thread === origin.thread) &&
          !requested.existing.has(p.id)
        )
      })
    : []
  const original =
    media.photos.find((pic) => pic.id === data?.image) ??
    (data?.image === 'alpine'
      ? { id: 'alpine', src: defaultCover, width: 1122, height: 1402, name: zh ? '雪山徒步' : 'Mountain trek', day: '', time: '' }
      : undefined)
  useEffect(() => {
    if (data?.image !== 'alpine' || action !== 'generate') return
    let live = true
    void studio<string>({ type: 'photo', id: 'alpine' })
      .then((src) => {
        if (live) setDefaultCover(src)
      })
      .catch(media.error)
    return () => {
      live = false
    }
  }, [data?.image, action, media.error])
  function openPhoto(pic?: Picture) {
    setCandidate(pic)
    setAction('image')
  }
  function edit(part: TextPart) {
    setField(part)
    setText(data?.text[part] || '')
    setAction('text')
  }
  function close() {
    setAction(undefined)
    setCandidate(undefined)
    placed()
  }
  useEffect(() => {
    if (placing) openPhoto(placing)
  }, [placing])
  useEffect(() => {
    if (!data || action !== 'text') return
    port.postMessage({ type: 'studio-text', field, text })
    return () => port.postMessage({ type: 'studio-text' })
  }, [port, field, text, action, !!data])
  useEffect(() => {
    if (!data || !root || action) return
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
        return
      if (e.key === 'Escape' && !root.querySelector('[aria-expanded=true]'))
        port.postMessage({ type: 'studio-select', field: null })
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) canvas.redo?.()
        else canvas.undo?.()
      }
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      if (e.dataTransfer?.files[0]) media.readFile(e.dataTransfer.files[0], openPhoto)
    }
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    root.addEventListener('keydown', key)
    root.addEventListener('dragover', over)
    root.addEventListener('drop', drop)
    return () => {
      root.removeEventListener('keydown', key)
      root.removeEventListener('dragover', over)
      root.removeEventListener('drop', drop)
    }
  }, [data, port, root, canvas, action, media])
  useEffect(() => {
    if (!data || !root) return
    const paste = (e: ClipboardEvent) => {
      if (action || !e.clipboardData?.files[0] || e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
        return
      e.preventDefault()
      media.readFile(e.clipboardData.files[0], openPhoto)
    }
    root.addEventListener('paste', paste)
    return () => root.removeEventListener('paste', paste)
  }, [root, data, action, media])
  useEffect(() => {
    if (!data || !candidate || !action) return
    port.postMessage({ type: 'studio-photo', url: candidate.src })
    let live = true
    void studio<string>({ type: 'photo', id: candidate.id })
      .then((url) => {
        if (live) port.postMessage({ type: 'studio-photo', url })
      })
      .catch(media.error)
    return () => {
      live = false
      port.postMessage({ type: 'studio-photo' })
    }
  }, [port, candidate, action, !!data, media.error])
  async function insert() {
    if (!candidate) return
    if (!data) {
      try {
        await call('quoteImage', candidate.id)
        attach()
        close()
        media.setNotice(zh ? '已加入会话草稿' : 'Added to the conversation draft')
      } catch (err) {
        media.error(err)
      }
      return
    }
    if (await canvas.apply({ field: 'photo', value: candidate.id })) {
      void media.link(candidate.id, source).catch(media.error)
      port.postMessage({ type: 'studio-select', field: 'photo' })
      close()
    }
  }
  async function generate() {
    if (!prompt.trim() || generating) return
    setGenerating(true)
    try {
      const target = await media.compose({ text: prompt, count: 1, ratio: '自动', reference: original })
      if (target) {
        setRequested({ ...target, existing: new Set(media.photos.map((p) => p.id)) })
        setCandidate(undefined)
        setPrompt('')
      }
    } finally {
      setGenerating(false)
    }
  }
  const actions = (
    <div className="il-dialog-actions">
      <span className="il-muted il-cut">{candidate?.name || (zh ? '请选择图片' : 'Select image')}</span>
      <span className="il-fill" />
      <button className="il-button" onClick={close}>
        {t('common:design.cancel')}
      </button>
      <button className="il-solid" disabled={!candidate || canvas.saving} onClick={() => void insert()}>
        {data
          ? candidate && candidate.id === data.image
            ? zh
              ? '保留原图'
              : 'Keep original'
            : hasImage
              ? zh
                ? '确认替换'
                : 'Replace'
              : imageLabel
          : t('common:design.attach')}
      </button>
    </div>
  )
  const area = frame.current?.parentElement
  return (
    <>
      {empty &&
        !candidate &&
        area &&
        action !== 'text' &&
        createPortal(
          <div
            className="ds-empty-sheet"
            onDoubleClick={(e) => {
              if (e.target === e.currentTarget) edit('heading')
            }}
          >
            <button onClick={() => openPhoto()}>
              <ImagePlus />
              {zh ? '拖入、粘贴或选择图片' : 'Drop, paste or choose an image'}
            </button>
            <span>{zh ? '双击空白处添加文字' : 'Double-click to add text'}</span>
          </div>,
          area,
        )}
      <div className="ds-context" role="group" aria-label={zh ? '选区操作' : 'Selection actions'}>
        {textField && (
          <button onClick={() => edit(textField)}>
            <Pencil />
            {zh ? '编辑文字' : 'Edit text'}
          </button>
        )}
        {(activeImage || !data || !hasImage) && (
          <>
            <button onClick={() => openPhoto()}>
              {hasImage ? <ImageIcon /> : <ImagePlus />}
              {data ? imageLabel : zh ? '引用图片' : 'Reference image'}
            </button>
            <button
              onClick={() => {
                setCandidate(undefined)
                setAction('generate')
              }}
            >
              <Sparkles />
              AI 生图
            </button>
          </>
        )}
        {data && !hero && !data.text.heading && (
          <button onClick={() => edit('heading')}>
            <Type />
            {zh ? '添加文字' : 'Add text'}
          </button>
        )}
        {selection && (
          <>
            <i />
            <button aria-label={zh ? '批注' : 'Comment'} onClick={comment}>
              <MessageSquare />
              <span>{zh ? '批注' : 'Comment'}</span>
            </button>
          </>
        )}
      </div>
      {root &&
        action &&
        createPortal(
          <Dialog
            title={
              action === 'text'
                ? zh
                  ? '编辑文字'
                  : 'Edit text'
                : action === 'generate'
                  ? 'AI 生图'
                  : data
                    ? imageLabel
                    : zh
                      ? '引用图片'
                      : 'Reference image'
            }
            close={close}
            docked
          >
            {action === 'image' && (
              <>
                {!data && (
                  <p className="il-muted">
                    {zh
                      ? '这个页面由项目源码控制。将图片和页面引用放入会话草稿，确认后再请助手修改。'
                      : 'Add the image and page to the draft to request a source edit.'}
                  </p>
                )}
                <PhotoGrid
                  media={media}
                  assets={assets}
                  value={candidate?.id || data?.image || undefined}
                  onChange={setCandidate}
                />
                {actions}
              </>
            )}
            {action === 'text' && (
              <>
                <textarea
                  autoFocus
                  maxLength={500}
                  rows={2}
                  aria-label={zh ? '文字内容' : 'Text'}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="il-dialog-actions">
                  <button className="il-button" onClick={close}>
                    {t('common:design.cancel')}
                  </button>
                  <button
                    className="il-solid"
                    disabled={!text.trim() || canvas.saving}
                    onClick={async () => {
                      if (await canvas.apply({ field, value: text.trim() })) {
                        port.postMessage({ type: 'studio-select', field })
                        close()
                      }
                    }}
                  >
                    {zh ? '应用' : 'Apply'}
                  </button>
                </div>
              </>
            )}
            {action === 'generate' && (
              <>
                {original && (
                  <div className="ds-ref">
                    <span className="il-thumb">{original.src && media.render(original)}</span>
                    <span className="il-cut">{original.name}</span>
                    <span className="il-muted">{zh ? '参考图' : 'Reference'}</span>
                  </div>
                )}
                <textarea
                  rows={2}
                  aria-label={zh ? '生图描述' : 'Prompt'}
                  placeholder={zh ? '描述想生成的画面…' : 'Describe the image…'}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
                <div className="ds-demo-row">
                  <span className="il-muted">
                    {requested && !results.length
                      ? zh
                        ? '已加入会话，等待返回图片'
                        : 'Waiting for an image'
                      : zh
                        ? '当前 Codex 会话'
                        : 'Current Codex conversation'}
                  </span>
                  <button className="il-button" disabled={!prompt.trim() || generating} onClick={() => void generate()}>
                    <Sparkles />
                    {zh ? '生成图片' : 'Generate'}
                  </button>
                </div>
                {!!results.length && (
                  <>
                    <div className="ds-photo-grid ds-results">
                      {results.map((p) => (
                        <button key={p.id} title={p.name} aria-pressed={p.id === candidate?.id} onClick={() => setCandidate(p)}>
                          {media.render(p)}
                        </button>
                      ))}
                    </div>
                    {actions}
                  </>
                )}
              </>
            )}
          </Dialog>,
          root,
        )}
    </>
  )
}
