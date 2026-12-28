import { Button, ScrollArea } from '@janusx/ui'
import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type HTMLAttributes, type PointerEvent, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, AtSign, Hash, Slash } from 'lucide-react'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import pane from './AgentSessionPane.module.css'
import styles from './ComposerSuggestions.module.css'

interface ComposerSuggestion {
  id: string
  label: string
  icon: ReactNode
  detail?: string
  title?: string
  trailing?: ReactNode
  action?: { label: string; run(): void }
  disabled?: boolean
  run(): void
}

const triggerIcons = { '@': AtSign, '#': Hash, '/': Slash }

interface MenuProps extends HTMLAttributes<HTMLDivElement> {
  containerRef?: RefObject<HTMLDivElement>
  trigger?: keyof typeof triggerIcons
  label: string
  path?: string
  back?: { label: string; run(): void }
  hint?: { label: string; title?: string }
  keepEditorFocus?: boolean
}

interface Props extends Omit<MenuProps, 'containerRef' | 'hint' | 'keepEditorFocus' | 'children'> {
  trigger: '@' | '#'
  search?: ReactNode
  listId?: string
  options: ComposerSuggestion[]
  active: number
  onActiveChange(index: number): void
  status?: ReactNode
  onDismiss?(): void
}

export function ComposerMenuPanel({ containerRef, trigger, label, path, back, hint, keepEditorFocus, children, ...props }: MenuProps) {
  const ownPanel = useRef<HTMLDivElement>(null)
  const panel = containerRef ?? ownPanel
  const Trigger = trigger && triggerIcons[trigger]

  useLayoutEffect(() => {
    const menu = panel.current
    const anchor = menu?.offsetParent
    const viewport = anchor?.closest(`.${pane.conversation}, .janus-chat-main, [data-side-chat-open]`)
    if (!menu || !anchor || !viewport) return
    const measure = () => {
      const top = Math.max(0, viewport.getBoundingClientRect().top)
      const space = anchor.getBoundingClientRect().top - top - 16
      menu.style.setProperty('--suggestion-space', `${Math.max(0, space)}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(anchor)
    observer.observe(viewport)
    viewport.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      viewport.removeEventListener('scroll', measure)
    }
  }, [panel])

  return <div {...props} ref={panel} className={styles.panel} data-composer-suggestions={trigger}>
    <div className={styles.header}>
      {back ? <Button variant="plain" className={styles.back} type="button" aria-label={back.label} onPointerDown={keepEditorFocus ? preventPointerFocus : undefined} onClick={back.run}><ArrowLeft size={15} aria-hidden="true" /></Button>
        : Trigger && <Trigger className={styles.trigger} size={15} aria-hidden="true" />}
      <div className={styles.heading}>
        <div className={styles.title}>{label}</div>
        {path && <div className={styles.path} title={path}>{path}</div>}
      </div>
      {hint && <span className={styles.keys} title={hint.title}>{hint.label}</span>}
    </div>
    {children}
  </div>
}

function preventPointerFocus(event: PointerEvent) { event.preventDefault() }

export function revealComposerOption(list: HTMLDivElement | null) {
  const option = list?.querySelector('[data-active="true"]')
  if (!list || !option) return
  const bounds = list.getBoundingClientRect()
  const item = option.getBoundingClientRect()
  if (item.top < bounds.top) list.scrollTop += item.top - bounds.top
  else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom
}

export function ComposerMenuRow({ label, icon, detail, trailing, after, action, active, onHighlight, disabled, onClick, onPointerDown, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  icon?: ReactNode
  detail?: string
  trailing?: ReactNode
  after?: ReactNode
  action?: ComposerSuggestion['action']
  active: boolean
  onHighlight(): void
}) {
  const blocked = disabled || props['aria-disabled'] === true || props['aria-disabled'] === 'true'
  return <div className={styles.row} role={props.role === 'option' ? 'presentation' : undefined} data-disabled={blocked || undefined}
    onMouseMove={() => { if (!blocked && !active) onHighlight() }}>
    <Button variant="plain" {...props} type="button" className={styles.option} disabled={disabled} data-active={active}
      onPointerDown={onPointerDown} onClick={blocked ? undefined : onClick}>
      {icon && <span className={styles.icon} aria-hidden="true">{icon}</span>}
      <span className={styles.copy}><strong className={styles.label}>{label}</strong>{detail && <small>{detail}</small>}</span>
      {trailing}
    </Button>
    {after}
    {action && <Button variant="plain" className={styles.action} type="button" onPointerDown={onPointerDown} onClick={action.run}>{action.label}</Button>}
  </div>
}

export function ComposerSuggestions({ trigger, label, path, back, search, listId, options, active, onActiveChange, status, onDismiss, ...props }: Props) {
  const { t } = useTranslation('terminal')
  const panel = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useOutsidePress(Boolean(onDismiss), target => Boolean(panel.current?.contains(target)), () => onDismiss?.())
  useLayoutEffect(() => { revealComposerOption(list.current) }, [active, options.length, path])

  return <ComposerMenuPanel {...props} containerRef={panel} trigger={trigger} label={label} path={path} back={back} keepEditorFocus={Boolean(onDismiss)}
    hint={options.length ? { label: t('conversation.compactCommandKeys'), title: t('conversation.commandKeys') } : undefined}>
    {search}
    <ScrollArea ref={list} axis="y" className={styles.list}>
      {status}
      <div role={listId ? 'listbox' : undefined} id={listId} aria-label={listId ? label : undefined}>
        {options.map((option, index) => <ComposerMenuRow key={option.id} label={option.label} icon={option.icon} detail={option.detail}
          trailing={option.trailing} action={option.action} active={index === active} onHighlight={() => onActiveChange(index)}
          disabled={option.disabled} title={option.title ?? option.detail}
          id={listId ? `${listId}-${index}` : undefined} role={listId ? 'option' : undefined} aria-selected={listId ? index === active : undefined}
          tabIndex={listId ? -1 : undefined} onPointerDown={onDismiss ? preventPointerFocus : undefined} onClick={option.run} />)}
      </div>
    </ScrollArea>
  </ComposerMenuPanel>
}
