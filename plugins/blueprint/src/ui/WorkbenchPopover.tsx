import { ScrollArea, Button as SettingsButton } from '@janusx/ui'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

/** Native top-layer panels keep source/review lists out of the card grid. */
export function WorkbenchPopover({ label, children, triggerContent, className = '', placement = 'below' }: {
  label: string; children: ReactNode; triggerContent?: ReactNode; className?: string; placement?: 'below' | 'above'
}) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const body = panel.current!
    body.setAttribute('popover', 'auto')
    trigger.current!.setAttribute('popovertarget', id)
    const toggle = (event: Event) => {
      const shown = (event as ToggleEvent).newState === 'open'
      setOpen(shown)
      if (shown) body.focus({ preventScroll: true })
    }
    const close = () => body.hidePopover()
    body.addEventListener('toggle', toggle)
    if (placement === 'below') window.addEventListener('resize', close)
    return () => { body.removeEventListener('toggle', toggle); window.removeEventListener('resize', close) }
  }, [id, placement])
  return <>
    <SettingsButton ref={trigger} type="button" variant={placement === 'above' ? 'plain' : 'secondary'}
      className={`blueprint-btn ${className}`} aria-label={label} title={label} aria-expanded={open} aria-controls={id}
      onClick={() => {
        if (placement === 'above') return
        const rect = trigger.current!.getBoundingClientRect(), body = panel.current!
        body.style.top = `${rect.bottom + 6}px`
        body.style.left = `${Math.max(8, Math.min(rect.right - Math.min(560, innerWidth - 32), innerWidth - 576))}px`
      }}>{triggerContent ?? label}</SettingsButton>
    <ScrollArea ref={panel} id={id} className="blueprint-workbench-popover" data-placement={placement} role="region" aria-label={label} tabIndex={-1}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') { event.preventDefault(); panel.current?.hidePopover(); trigger.current?.focus() }
      }}>{children}</ScrollArea>
  </>
}
