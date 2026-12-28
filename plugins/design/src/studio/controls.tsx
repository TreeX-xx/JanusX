import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Upload, X } from 'lucide-react'
import type { Media } from './media'
import type { Picture } from './ImageLibrary'

export function Dialog({
  title,
  children,
  close,
  docked = false,
}: {
  title: string
  children: ReactNode
  close: () => void
  docked?: boolean
}) {
  const body = useRef<HTMLElement>(null)
  useEffect(() => {
    const previous = document.activeElement
    const root = body.current!
    const behind = Array.from(root.parentElement!.parentElement!.children).filter(
      (n) => n !== root.parentElement,
    ) as HTMLElement[]
    const active = behind.filter((n) => !n.inert)
    active.forEach((n) => (n.inert = true))
    ;((root.querySelector('textarea,input') as HTMLElement | null) || root).focus({ preventScroll: true })
    return () => {
      active.forEach((n) => (n.inert = false))
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className="il-shade"
      data-docked={docked || undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        ref={body}
        tabIndex={-1}
        className="il-sheet ds-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
            e.stopPropagation()
            close()
          }
          if (e.key !== 'Tab') return
          const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea'))
          const first = buttons[0],
            last = buttons.at(-1)
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault()
            last?.focus()
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first?.focus()
          }
        }}
      >
        <div className="il-caption-head">
          <h2>{title}</h2>
          <span className="il-fill" />
          <button className="il-icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export function PhotoGrid({
  media,
  value,
  onChange,
  assets = [],
}: {
  media: Media
  value?: string
  onChange: (p: Picture) => void
  assets?: string[]
}) {
  const [tab, setTab] = useState('AI 生图')
  const list = media.photos.filter((p) => (tab === 'AI 生图' ? !!p.engine : tab === '本稿素材' ? assets.includes(p.id) : p.asset))
  return (
    <>
      <div className="ds-sources">
        {['AI 生图', '素材库', ...(assets.length ? ['本稿素材'] : [])].map((name) => (
          <button key={name} className="il-quiet" aria-pressed={tab === name} onClick={() => setTab(name)}>
            {name}
          </button>
        ))}
        <span className="il-fill" />
        <button
          aria-label="上传图片"
          title="上传图片"
          className="il-quiet"
          onClick={() =>
            media.onImport((pic) => {
              setTab('素材库')
              onChange(pic)
            })
          }
        >
          <Upload />
          <span>上传</span>
        </button>
      </div>
      <div className="ds-photo-grid">
        {list.map((p) => (
          <button
            key={p.id}
            title={p.name}
            aria-label={'选用' + p.name}
            aria-pressed={value === p.id}
            onClick={() => onChange(p)}
          >
            {media.render(p)}
            {p.id === value && (
              <i>
                <Check />
              </i>
            )}
          </button>
        ))}
      </div>
      {!list.length && <div className="ds-none">暂无图片</div>}
    </>
  )
}
