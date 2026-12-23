import { Button, ScrollArea } from '@janusx/ui'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { observeAnchoredPanel, type PanelPlacement } from './anchored-panel'
import { ThemedTooltip } from './ThemedTooltip'
import styles from './ActionMenu.module.css'

const focusable = 'button:not(:disabled), select:not(:disabled), input:not(:disabled)'

interface ActionMenuProps {
  label: string
  icon: ReactNode
  children: ReactNode
  triggerClassName?: string
  triggerVariant?: 'plain' | 'tab'
  placement?: PanelPlacement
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
    const stopPositioning = observeAnchoredPanel(button, menu, placement, setPosition)
    menu.querySelector<HTMLElement>(focusable)?.focus({ preventScroll: true })
    // A transcript may have scrolled the trigger into view just before opening.
    // Its queued scroll event should only dismiss the menu if the anchor moved.
    const origin = button.getBoundingClientRect()
    const scroll = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.contains(button)) return
      const current = button.getBoundingClientRect()
      if (current.top !== origin.top || current.left !== origin.left) setOpen(false)
    }
    document.addEventListener('scroll', scroll, true)
    return () => { stopPositioning(); document.removeEventListener('scroll', scroll, true) }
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
    {open && createPortal(<ScrollArea ref={panel} id={id} role="dialog" aria-label={label}
      className={placement === 'sidebar' ? styles.sidebarPanel : styles.dropdownPanel} style={position}
      data-refresh-content={placement === 'sidebar' ? 'ready' : undefined}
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
