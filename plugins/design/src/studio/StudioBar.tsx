import { ArrowLeft, BookmarkPlus, Check, ChevronDown, FolderOpen, History, MousePointer2, Redo2, Scan, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { setDesignSession, useI18n, type DesignSession } from '../client'
import { devices } from './NewDesign'
import type { Canvas } from './useCanvas'

export function StudioBar({
  owner,
  session,
  title,
  label,
  canvas,
  back,
  pages,
  history,
  reveal,
  save,
  saved,
}: {
  owner: string
  session: DesignSession
  title: string
  label: string
  canvas: Canvas
  back: () => void
  pages?: () => void
  history?: () => void
  reveal?: () => void
  save?: () => void
  saved: boolean
}) {
  const { t, currentLanguage } = useI18n()
  const zh = currentLanguage === 'zh-CN'
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const vp = session.viewport
  const device = devices.find((d) => d.viewport?.width === vp?.width && d.viewport?.height === vp?.height) || devices[0]
  const designing = session.mode === 'design'
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (!menu.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  function icon(name: string, child: ReactNode, fn?: () => void) {
    return (
      <button className="il-icon" aria-label={name} title={name} disabled={!fn} onClick={fn}>
        {child}
      </button>
    )
  }
  return (
    <header className="ds-bar" data-managed={canvas.data ? true : undefined}>
      <div className="ds-doc">
        {icon(t('common:design.home'), <ArrowLeft />, back)}
        {pages ? (
          <button className="ds-pages" title={label} aria-label={t('common:design.pages')} onClick={pages}>
            <strong className="il-cut">{title}</strong>
            <ChevronDown />
          </button>
        ) : (
          <strong className="il-cut" title={label}>
            {title}
          </strong>
        )}
      </div>
      <div className="ds-modes" role="group" aria-label={t('common:design.mode')}>
        {(['design', 'interaction'] as const).map((mode) => {
          const name = t(mode === 'design' ? 'common:design.designMode' : 'common:design.interactionMode')
          return (
            <button
              key={mode}
              title={name}
              aria-label={name}
              aria-pressed={designing === (mode === 'design')}
              onClick={() => setDesignSession(owner, { mode })}
            >
              {mode === 'design' ? <Scan /> : <MousePointer2 />}
              <span>{name}</span>
            </button>
          )
        })}
      </div>
      <div className="ds-tools">
        {canvas.data && (
          <>
            {icon(zh ? '撤销' : 'Undo', <Undo2 />, canvas.undo)}
            {icon(zh ? '重做' : 'Redo', <Redo2 />, canvas.redo)}
            <i className="il-bar" />
          </>
        )}
        <div
          className="il-menu-owner"
          ref={menu}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
        >
          <button
            className="il-quiet"
            aria-label={zh ? '画布尺寸' : 'Canvas size'}
            title={zh ? '画布尺寸' : 'Canvas size'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            <device.icon />
            <ChevronDown />
          </button>
          {open && (
            <div className="il-menu">
              {devices.map((d) => (
                <button
                  key={d.en}
                  aria-label={zh ? d.name : d.en}
                  onClick={() => {
                    setDesignSession(owner, { viewport: d.viewport })
                    setOpen(false)
                  }}
                >
                  <d.icon />
                  {zh ? d.name : d.en}
                  <span className="il-muted">
                    {d.viewport ? d.viewport.width + ' × ' + d.viewport.height : t('common:design.fitPanel')}
                  </span>
                  <span className="il-fill" />
                  {device === d && <Check />}
                </button>
              ))}
              {history && (
                <button
                  className="ds-file-menu"
                  onClick={() => {
                    setOpen(false)
                    history()
                  }}
                >
                  <History />
                  {t('common:design.history')}
                </button>
              )}
              {reveal && (
                <button
                  className="ds-file-menu"
                  onClick={() => {
                    setOpen(false)
                    reveal()
                  }}
                >
                  <FolderOpen />
                  {t('common:design.reveal')}
                </button>
              )}
              {save && (
                <button
                  className="ds-file-menu"
                  onClick={() => {
                    setOpen(false)
                    save()
                  }}
                >
                  <BookmarkPlus />
                  {t('common:design.save')}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="ds-file-tools">
          {history && icon(t('common:design.history'), <History />, history)}
          {reveal && icon(t('common:design.reveal'), <FolderOpen />, reveal)}
          {save && icon(t('common:design.save'), saved ? <Check /> : <BookmarkPlus />, save)}
        </div>
      </div>
    </header>
  )
}
