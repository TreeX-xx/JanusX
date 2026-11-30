import { ScrollArea } from '@janusx/ui'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { ThemedTooltip } from './ThemedTooltip'
import styles from './ActionMenu.module.css'

const GAP = 4
const EDGE = 8
const focusable = 'button:not(:disabled), select:not(:disabled), input:not(:disabled)'

type Placement = 'bottom-end' | 'right-start'
interface ActionMenuProps {
  label: string
  icon: ReactNode
  children: ReactNode
  triggerClassName: string
  placement?: Placement
  active?: boolean
  onOpen?: () => void
}

export function ActionMenu({ label, icon, children, triggerClassName, placement = 'bottom-end', active = true, onOpen }: ActionMenuProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  useBrowserOcclusion(open)
  useEffect(() => { if (!active) setOpen(false) }, [active])

  useLayoutEffect(() => {
    const button = trigger.current
    const menu = panel.current
    if (!open || !button || !menu) return
    const place = () => {
      const anchor = button.getBoundingClientRect()
      const rect = menu.getBoundingClientRect()
      const left = placement === 'right-start' ? anchor.right + GAP : anchor.right - rect.width
      const top = placement === 'right-start' ? anchor.top : anchor.bottom + GAP
      setPosition({
        left: Math.max(EDGE, Math.min(left, window.innerWidth - rect.width - EDGE)),
        top: Math.max(EDGE, Math.min(top, window.innerHeight - rect.height - EDGE)),
      })
    }
    place()
    menu.querySelector<HTMLElement>(focusable)?.focus({ preventScroll: true })
    // Hosted repository actions can arrive after the workspace menu has opened.
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    return () => observer.disconnect()
  }, [open, placement])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const outside = (event: Event) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close()
    }
    const scroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(trigger.current)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('scroll', scroll, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('scroll', scroll, true)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [open])

  return <>
    <ThemedTooltip label={label} disabled={open}>
      <button ref={trigger} type="button" draggable={false} data-action-menu-trigger="" className={triggerClassName}
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onPointerDown={event => event.stopPropagation()}
        onDragStart={event => { event.preventDefault(); event.stopPropagation() }}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
        onClick={event => {
          event.stopPropagation()
          if (!open) onOpen?.()
          setOpen(!open)
        }}>{icon}</button>
    </ThemedTooltip>
    {open && createPortal(<ScrollArea ref={panel} id={id} role="dialog" aria-label={label} className={styles.panel}
      style={{ ...position, maxWidth: `calc(100vw - ${EDGE * 2}px)`, maxHeight: `calc(100vh - ${EDGE * 2}px)` }}
      onFocus={event => event.stopPropagation()}
      onPointerDown={event => event.stopPropagation()}
      onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node) && event.relatedTarget !== trigger.current) setOpen(false)
      }} onClick={event => {
        event.stopPropagation()
        if ((event.target as Element).closest('button:not([data-keep-menu])')) {
          setOpen(false)
          if (panel.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
        }
      }}>{children}</ScrollArea>, document.body)}
  </>
}
