import { ScrollArea } from '@janusx/ui'
import { Fragment, forwardRef, useEffect, useLayoutEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type KeyboardEventHandler, type ReactNode, type RefObject } from 'react'
import { Check, ChevronDown, Search, type LucideIcon } from 'lucide-react'
import { ComposerMenuPanel, ComposerMenuRow, revealComposerOption } from './ComposerSuggestions'
import { effortToneClass, effortVisualLevel } from './ReasoningEffort'
import styles from './AgentSessionPane.module.css'
import shared from './ComposerOptions.module.css'
import menuStyles from './ComposerSuggestions.module.css'

/** Session owners provide choices and commits; both composers share their presentation. */
export interface ComposerChoice {
  id: string
  label: string
  description: string
  icon?: LucideIcon
  source?: string
  completion?: string
  provider?: { id: string; name: string }
  title?: string
  selected?: boolean
  disabled?: boolean
  run(): void
}

export const ComposerOptionTrigger = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(function ComposerOptionTrigger({ className = '', children, ...props }, ref) {
  return <button type="button" aria-haspopup="listbox" {...props} ref={ref} className={`${shared.control} ${className}`} data-composer-option-trigger="">{children}</button>
})

/** Arrow navigation is shared with slash-command completion in the native composer. */
export function composerOptionIndex(key: string, active: number, count: number, horizontal = false): number | undefined {
  if (horizontal && (key === 'Home' || key === 'End')) return key === 'Home' ? 0 : Math.max(0, count - 1)
  const step = key === 'ArrowDown' || horizontal && key === 'ArrowRight' ? 1 : key === 'ArrowUp' || horizontal && key === 'ArrowLeft' ? -1 : 0
  if (!step) return undefined
  return !count ? 0 : horizontal ? Math.max(0, Math.min(count - 1, active + step)) : (active + step + count) % count
}

export function ComposerOptions({ id, kind, trigger, title, options, active, onActiveChange, onKeyDown, search, searchRef, listRef, focusList = false, autoFocus = false, providers, back, hint, containerRef, selectionMenu, emptyMessage, children, footer }: {
  id: string; kind: string; trigger?: '/'; title: string; options: ComposerChoice[]; active: number
  onActiveChange(index: number): void
  onKeyDown: KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement | HTMLDivElement>
  search?: { value: string; onChange(value: string): void; label: string; placeholder?: string }
  searchRef?: RefObject<HTMLInputElement>; listRef?: RefObject<HTMLDivElement>; focusList?: boolean; autoFocus?: boolean
  providers?: { label: string; allLabel: string; value: string; options: { id: string; name: string }[]; onChange(value: string): void }
  back?: { label: string; run(): void }; hint?: { label: string; title?: string }
  containerRef?: RefObject<HTMLDivElement>; selectionMenu?: string; emptyMessage?: string; children?: ReactNode; footer?: ReactNode
}) {
  const fallbackSearch = useRef<HTMLInputElement>(null), input = searchRef ?? fallbackSearch
  const fallbackList = useRef<HTMLDivElement>(null), list = listRef ?? fallbackList
  const horizontal = kind === 'effort', index = Math.max(0, Math.min(active, options.length - 1))
  const activeId = options.length ? `${id}-${index}` : undefined
  useLayoutEffect(() => {
    if (horizontal) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    else revealComposerOption(list.current)
  }, [activeId, options.length, kind, horizontal, list])
  useEffect(() => { if (autoFocus) input.current?.focus() }, [autoFocus, input])
  return <ComposerMenuPanel containerRef={containerRef} label={title} trigger={trigger} back={back}
    hint={(!emptyMessage || options.length > 0) ? hint : undefined} data-composer-options="" data-panel={kind}
    onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
      if (event.target instanceof HTMLSelectElement && event.key !== 'Escape') return
      if (event.target instanceof HTMLButtonElement && event.key === 'Enter') return
      onKeyDown(event)
    }}>
    {search && <label className={styles.pickerSearch}><Search size={14} aria-hidden="true" /><input ref={input} value={search.value} onChange={event => search.onChange(event.target.value)}
      role="combobox" aria-label={search.label} aria-expanded aria-controls={id} aria-activedescendant={activeId} placeholder={search.placeholder ?? search.label} /></label>}
    {providers && <label className={styles.modelProviderFilter}><span>{providers.label}</span><span className={styles.providerSelect}><select aria-label={providers.label} value={providers.value} onChange={event => { providers.onChange(event.target.value); input.current?.focus() }}>
      <option value="">{providers.allLabel}</option>{providers.options.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}
    </select><ChevronDown size={12} aria-hidden="true" /></span></label>}
    <ScrollArea className={horizontal ? styles.effortScale : menuStyles.list} axis={horizontal ? 'both' : 'y'} role="listbox" id={id} aria-label={title} ref={list} tabIndex={focusList ? 0 : undefined} data-selection-menu={selectionMenu}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'} aria-activedescendant={focusList ? activeId : undefined}>
      <div className={horizontal ? styles.effortTrack : undefined} style={horizontal ? { '--effort-count': Math.max(1, options.length), '--effort-active': index } as CSSProperties : undefined}>
        {horizontal && options.length > 0 && <span className={styles.effortIndicator} aria-hidden="true" />}
        {options.map((option, row) => <Fragment key={option.id}>
          {option.provider && option.provider.id !== options[row - 1]?.provider?.id && <div className={styles.modelGroupLabel} aria-hidden="true" data-provider={option.provider.id}>{option.provider.name}</div>}
          {horizontal ? <button id={`${id}-${row}`} type="button" role="option" aria-selected={Boolean(option.selected)} aria-disabled={option.disabled || undefined}
            className={`${styles.effortOption} ${effortToneClass(option.id)}`} data-active={row === index} tabIndex={-1} aria-label={option.label}
            onMouseEnter={() => onActiveChange(row)} onMouseDown={event => event.preventDefault()} onClick={() => { if (!option.disabled) option.run() }}>
            <span className={styles.effortStep} aria-hidden="true"><span style={{ height: 6 + (effortVisualLevel(option.id) ?? 0) * 3 }} data-filled={row === index} /></span><span>{option.label}</span><i className={styles.effortSelected} aria-hidden="true" />
          </button> : <ComposerMenuRow id={`${id}-${row}`} role="option" tabIndex={-1}
            label={option.label} detail={option.description} icon={option.icon && <option.icon size={15} />}
            aria-label={option.provider ? `${option.label} · ${option.provider.name}` : undefined}
            aria-selected={Boolean(option.selected)} aria-disabled={option.disabled || undefined} title={option.title ?? option.description}
            active={row === index} onHighlight={() => onActiveChange(row)} onPointerDown={event => event.preventDefault()} onClick={option.run}
            trailing={<>{option.source && <span className={styles.commandKind}>{option.source}</span>}
              {(kind === 'model' || kind === 'speed') && option.selected && <Check size={14} aria-hidden="true" />}</>} />}
        </Fragment>)}
      </div>
    </ScrollArea>
    {!options.length && emptyMessage && <p className={menuStyles.message} role="status">{emptyMessage}</p>}
    {children}
    {footer && <div className={styles.pickerFootnote}>{footer}</div>}
  </ComposerMenuPanel>
}
