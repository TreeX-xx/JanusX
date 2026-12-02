import { Button, ScrollArea } from '@janusx/ui'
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
  triggerClassName?: string
  triggerVariant?: 'plain' | 'tab'
  placement?: Placement
  active?: boolean
  onOpen?: () => void
}

export function ActionMenu({ label, icon, children, triggerClassName, triggerVariant = 'plain', placement = 'bottom-end', active = true, onOpen }: ActionMenuProps) {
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
      const x = Math.max(EDGE, Math.min(left, window.innerWidth - rect.width - EDGE))
      const y = Math.max(EDGE, Math.min(top, window.innerHeight - rect.height - EDGE))
      setPosition(current => current.left === x && current.top === y ? current : { left: x, top: y })
    }
    place()
    menu.querySelector<HTMLElement>(focusable)?.focus({ preventScroll: true })
    // Hosted repository actions can arrive after the workspace menu has opened.
    const observer = new ResizeObserver(place)
    observer.observe(menu)
    const scroll = (event: Event) => {
      if (event.target === document) place()
      else if (event.target instanceof Element && event.target.contains(button)) setOpen(false)
    }
    document.addEventListener('scroll', scroll, true)
    return () => { observer.disconnect(); document.removeEventListener('scroll', scroll, true) }
  }, [open, placement])

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const outside = (event: Event) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || panel.current?.querySelector('[role="combobox"][aria-expanded="true"]')) return
      event.preventDefault()
      event.stopPropagation()
      close()
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [open])

  return <>
    <ThemedTooltip label={label} disabled={open}>
      <Button variant={triggerVariant} size="icon" ref={trigger} type="button" draggable={false} data-action-menu-trigger="" className={triggerClassName}
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined}
        onPointerDown={event => event.stopPropagation()}
        onDragStart={event => { event.preventDefault(); event.stopPropagation() }}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation() }}
        onClick={event => {
          event.stopPropagation()
          if (!open) onOpen?.()
          setOpen(!open)
        }}>{icon}</Button>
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
        if ((event.target as Element).closest('button:not([data-keep-menu]):not([aria-haspopup="listbox"])')) {
          setOpen(false)
          if (panel.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true })
        }
      }}>{children}</ScrollArea>, document.body)}
  </>
}
