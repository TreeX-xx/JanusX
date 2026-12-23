import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SlidersHorizontal } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { getContextPopoverPosition } from '../context-popover-position'
import styles from './WorkerManagement.module.css'

// weave:agent-superagent-entry — opening controls never replaces or resizes the live turn.
export function WorkerManagement({ title, children, recovery }: { title: string; children: ReactNode; recovery?: boolean }) {
  const { t } = useTranslation('janus')
  const trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const id = useId()
  const label = t('board.manageWork', { title })
  useLayoutEffect(() => {
    const element = panel.current!, button = trigger.current!
    element.popover = 'auto'
    button.popoverTargetElement = element
    const toggle = () => setOpen(element.matches(':popover-open'))
    element.addEventListener('toggle', toggle)
    return () => element.removeEventListener('toggle', toggle)
  }, [])
  useLayoutEffect(() => {
    if (!open) return
    const element = panel.current!, button = trigger.current!
    const place = () => {
      const rect = button.getBoundingClientRect()
      if (!button.checkVisibility() || rect.bottom <= 0 || rect.top >= innerHeight) {
        if (element.matches(':popover-open')) element.hidePopover()
        return
      }
      const size = element.getBoundingClientRect()
      const edge = button.closest(recovery ? '[data-superagent-board]' : '[data-board-scene]')?.getBoundingClientRect().bottom ?? innerHeight
      const position = getContextPopoverPosition(rect, size, { width: innerWidth, height: innerHeight },
        'end', rect.bottom + size.height + 8 <= edge ? 'below' : 'above')
      element.style.left = position.left + 'px'
      element.style.top = position.top + 'px'
    }
    place()
    element.focus({ preventScroll: true })
    const resize = new ResizeObserver(place)
    resize.observe(button); resize.observe(element)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, recovery])
  return <>
    <Button variant="plain" type="button" ref={trigger} aria-haspopup="dialog" aria-expanded={open} aria-controls={id}
      title={label} aria-label={label}>
      <SlidersHorizontal size={13} aria-hidden="true" /><span>{t('board.manage')}</span>
    </Button>
    {createPortal(<div ref={panel} id={id} className={styles.panel} role="dialog" aria-label={label} tabIndex={-1} data-worker-management="" data-recovery={recovery || undefined}
      onKeyDown={event => {
        if (recovery && !event.defaultPrevented && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')).filter(el => el.checkVisibility())
          if (!buttons.length) return
          const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
            event.key === 'ArrowDown' ? (i + 1) % buttons.length : i <= 0 ? buttons.length - 1 : i - 1
          event.preventDefault()
          event.stopPropagation()
          buttons[next].focus()
          return
        }
        if (event.key !== 'Escape' || event.defaultPrevented || (event.target as HTMLElement).closest('[role=dialog]') !== event.currentTarget) return
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.hidePopover()
        trigger.current?.focus({ preventScroll: true })
      }}>
      {open && <ScrollArea className={styles.scroll}>{children}</ScrollArea>}
    </div>, document.body)}
  </>
}
