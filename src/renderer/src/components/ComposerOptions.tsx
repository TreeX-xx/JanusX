import type { ConversationModelOption, ConversationSnapshot } from '../../../shared/conversation-display'
import { Button, ScrollArea } from '@janusx/ui'
import { forwardRef, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEventHandler, type ReactNode, type RefObject } from 'react'
import { Check, ChevronDown, ChevronRight, Clock3, Layers, Search, Star, type LucideIcon } from 'lucide-react'
import { ComposerMenuPanel, ComposerMenuRow, revealComposerOption } from './ComposerSuggestions'
import { effortToneClass, effortVisualLevel } from './ReasoningEffort'
import { useTranslation } from 'react-i18next'
import type { ModelPicker } from './useModelPicker'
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

export function composerModelProviders(snapshot: ConversationSnapshot | null) {
  if (snapshot?.engine !== 'opencode') return []
  return [...new Map(snapshot.models.flatMap(row => row.provider ? [[row.provider.id, row.provider] as const] : [])).values()]
}

export function composerEfforts(snapshot: ConversationSnapshot | null, model?: ConversationModelOption) {
  const efforts = [...(model?.efforts ?? [])]
  if (snapshot?.engine !== 'opencode') efforts.sort((a, b) => (effortVisualLevel(a.effort) ?? -1) - (effortVisualLevel(b.effort) ?? -1))
  return efforts
}

export function composerModelChoices(models: ConversationModelOption[], modelProviders: { id: string; name: string }[],
  model: string | null, effort: string | null, canConfigure: boolean, selectSettings: (model: string, effort: string | null) => void): ComposerChoice[] {
  const groupedModels = modelProviders.length > 0
  // Preserve native identities while grouping only the OpenCode presentation.
  // All engines retain the same option rows and keyboard navigation.
  const byProvider = new Map<string | undefined, ConversationModelOption[]>()
  if (groupedModels) {
    for (const option of models) {
      const id = option.provider?.id
      if (!byProvider.has(id)) byProvider.set(id, [])
      byProvider.get(id)!.push(option)
    }
  }
  const orderedModels = groupedModels ? [...byProvider.values()].flat() : models
  const modelNameCounts = new Map<string, number>()
  for (const option of orderedModels) {
    const key = JSON.stringify([option.provider?.id, option.displayName])
    modelNameCounts.set(key, (modelNameCounts.get(key) ?? 0) + 1)
  }
  return orderedModels.map<ComposerChoice>(option => {
    const repeatedName = (modelNameCounts.get(JSON.stringify([option.provider?.id, option.displayName])) ?? 0) > 1
    return {
      id: option.model, label: option.displayName, provider: groupedModels ? option.provider : undefined,
      title: option.description && option.description !== option.model ? `${option.model}\n${option.description}` : option.model,
      description: repeatedName ? option.model : '',
      selected: option.model === model, disabled: !canConfigure,
      run: () => void selectSettings(option.model, option.efforts.some(value => value.effort === effort) ? effort : option.defaultEffort),
    }
  })
}

export function matchesComposerChoice(option: ComposerChoice, query: string) {
  return `${option.id} ${option.label} ${option.title ?? option.description} ${option.provider?.name ?? ''} ${option.provider?.id === 'opencode' ? 'zen' : ''}`.toLowerCase().includes(query.toLowerCase())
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

export function ComposerOptions({ id, kind, trigger, title, options, active, onActiveChange, onKeyDown, search, searchRef, listRef, focusList = false, autoFocus = false, models, back, hint, containerRef, selectionMenu, emptyMessage, children, footer }: {
  id: string; kind: string; trigger?: '/'; title: string; options: ComposerChoice[]; active: number
  onActiveChange(index: number): void
  onKeyDown: KeyboardEventHandler<HTMLInputElement | HTMLTextAreaElement | HTMLDivElement>
  search?: { value: string; onChange(value: string): void; label: string; placeholder?: string }
  searchRef?: RefObject<HTMLInputElement>; listRef?: RefObject<HTMLDivElement>; focusList?: boolean; autoFocus?: boolean
  models?: ModelPicker
  back?: { label: string; run(): void }; hint?: { label: string; title?: string }
  containerRef?: RefObject<HTMLDivElement>; selectionMenu?: string; emptyMessage?: string; children?: ReactNode; footer?: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const fallbackSearch = useRef<HTMLInputElement>(null), input = searchRef ?? fallbackSearch
  const fallbackList = useRef<HTMLDivElement>(null), list = listRef ?? fallbackList
  // Keep the Enter target for keyboard navigation, but don't paint a departed pointer.
  // Slash completion keeps its highlight while the editor owns keyboard events.
  const [pointerNavigation, setPointerNavigation] = useState(false)
  const horizontal = kind === 'effort', index = Math.max(0, Math.min(active, options.length - 1))
  const activeKey = options[index]?.id
  const activeId = options.length ? `${id}-${index}` : undefined
  useLayoutEffect(() => {
    if (horizontal) list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    else revealComposerOption(list.current)
  }, [activeId, options.length, activeKey, kind, horizontal, list])
  useEffect(() => { if (autoFocus) input.current?.focus() }, [autoFocus, input])
  const changeFilter = (value: string) => {
    models?.changeFilter(value)
    onActiveChange(0)
    input.current?.focus()
  }
  const addFavorite = t('conversation.addFavoriteModel')
  const removeFavorite = t('conversation.removeFavoriteModel')
  const renderRow = (option: ComposerChoice, row: number) => {
    const favorite = models?.favorites.has(option.id)
    const starLabel = favorite ? removeFavorite : addFavorite
    const name = option.provider ? `${option.label} · ${option.provider.name}` : option.label
    const label = models && option.description ? `${name} · ${option.description}` : name
    if (horizontal) return <button key={option.id} id={`${id}-${row}`} type="button" role="option" aria-selected={Boolean(option.selected)} aria-disabled={option.disabled || undefined}
      title={option.title} aria-description={option.title}
      className={`${styles.effortOption} ${effortToneClass(option.id)}`} data-active={row === index} tabIndex={-1} aria-label={option.label}
      onMouseMove={() => { if (!option.disabled && row !== index) onActiveChange(row) }} onMouseDown={event => event.preventDefault()} onClick={() => { if (!option.disabled) option.run() }}>
      <span className={styles.effortStep} aria-hidden="true"><span style={{ height: 6 + (effortVisualLevel(option.id) ?? 0) * 3 }} data-filled={row === index} /></span><span>{option.label}</span><i className={styles.effortSelected} aria-hidden="true" />
    </button>
    return <ComposerMenuRow key={option.id} id={`${id}-${row}`} role="option" tabIndex={-1}
      label={option.label} detail={option.description} icon={option.icon && <option.icon size={15} />}
      aria-label={models ? label : undefined}
      aria-selected={Boolean(option.selected)} aria-disabled={option.disabled || undefined} title={option.title ?? option.description}
      active={row === index} onHighlight={() => onActiveChange(row)} onPointerDown={event => event.preventDefault()} onClick={option.run}
      trailing={<>{option.source && <span className={styles.commandKind}>{option.source}</span>}
        {option.provider && !models?.singleProvider && <span className={shared.tag} title={option.provider.name}>{option.provider.name}</span>}
        {models && <span className={shared.check}>{option.selected && <Check size={14} aria-hidden="true" />}</span>}
        {kind === 'speed' && option.selected && <Check size={14} aria-hidden="true" />}</>}
      after={models && <Button variant="plain" type="button" className={shared.star} aria-pressed={favorite} aria-label={`${starLabel} · ${label}`}
        title={starLabel + ' (Alt + Enter)'} onMouseDown={event => event.preventDefault()} onClick={() => models.toggleFavorite(option.id)}>
        <Star size={14} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" />
      </Button>} />
  }
  const rows = <ScrollArea className={horizontal ? styles.effortScale : menuStyles.list} axis={horizontal ? 'both' : 'y'} role="listbox" id={id} aria-label={title} ref={list} tabIndex={focusList ? 0 : undefined} data-selection-menu={selectionMenu}
    aria-orientation={horizontal ? 'horizontal' : 'vertical'} aria-activedescendant={focusList ? activeId : undefined}>
    <div className={horizontal ? styles.effortTrack : undefined}>
      {models?.groups.length ? models.groups.map(group => <div key={group.name}>
        <Button type="button" variant="plain" className={shared.family} aria-expanded={!group.folded}
          onMouseDown={event => event.preventDefault()} onClick={() => { models.toggleGroup(group.name); onActiveChange(0) }}>
          {group.folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}{group.name}<span>{group.count}</span>
        </Button>
        {group.rows.map((option, offset) => renderRow(option, group.start + offset))}
      </div>) : options.map(renderRow)}
      {horizontal && options.length > 0 && <span className={styles.effortIndicator} aria-hidden="true" />}
    </div>
    {models && !models.groups.length && !options.length && emptyMessage && <p className={menuStyles.message} role="status">{emptyMessage}</p>}
  </ScrollArea>
  return <ComposerMenuPanel containerRef={containerRef} label={title} trigger={trigger} back={back}
    hint={(!emptyMessage || options.length > 0) ? hint : undefined} data-composer-options="" data-panel={kind} data-model-layout={models && (models.wide ? 'wide' : 'compact')}
    data-pointer-navigation={!trigger && pointerNavigation || undefined}
    onMouseMove={!trigger && !pointerNavigation ? () => setPointerNavigation(true) : undefined}
    onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
      setPointerNavigation(false)
      if (event.target instanceof HTMLSelectElement && event.key !== 'Escape') return
      if (event.target instanceof HTMLButtonElement && event.key === 'Enter') return
      if (models && !event.nativeEvent.isComposing && event.altKey) {
        const current = models.filters.findIndex(filter => filter.id === models.value)
        const next = composerOptionIndex(event.key, current, models.filters.length)
        if (next !== undefined) { event.preventDefault(); changeFilter(models.filters[next].id); return }
        if (event.key === 'Enter' && options[index]) { event.preventDefault(); models.toggleFavorite(options[index].id); return }
      }
      onKeyDown(event)
    }}>
    {search && <label className={styles.pickerSearch}><Search size={14} aria-hidden="true" /><input ref={input} value={search.value} onChange={event => search.onChange(event.target.value)}
      role="combobox" aria-label={search.label} aria-expanded aria-controls={id} aria-activedescendant={activeId} placeholder={search.placeholder ?? search.label} />
      {models && !back && hint && <span className={menuStyles.keys} title={hint.title}>{hint.label}</span>}</label>}
    {models ? <>
      {models.multiple ? <label className={`${styles.modelProviderFilter} ${shared.compactFilter}`}><span>{models.providerLabel}</span><span className={styles.providerSelect}>
        <select aria-label={models.providerLabel} value={models.value} onChange={event => changeFilter(event.target.value)}>
          {models.filters.map((item, i) => <option key={item.id} value={item.id} data-provider={i >= 3 ? item.id : undefined}>{item.name}</option>)}
        </select><ChevronDown size={12} aria-hidden="true" /></span></label>
        : <div className={`${shared.tabs} ${shared.compactFilter}`}>
          {models.filters.map(item => <Button key={item.id} variant="plain" type="button"
            aria-pressed={models.value === item.id} onClick={() => changeFilter(item.id)}>{item.name}</Button>)}
        </div>}
      <div className={shared.body}>
        <ScrollArea axis="y" className={shared.filters} aria-label={models.providerLabel} role="group">
          {models.filters.map((item, i) => {
            const Icon = [Layers, Star, Clock3][i]
            return <Button variant="plain" key={item.id} type="button" title={item.name} aria-pressed={models.value === item.id}
              onClick={() => changeFilter(item.id)}>
              {Icon && <Icon size={14} aria-hidden="true" />}<span>{item.name}</span><span>{item.count}</span>
            </Button>
          })}
        </ScrollArea>
        {rows}
      </div>
    </> : rows}
    {!models && !options.length && emptyMessage && <p className={menuStyles.message} role="status">{emptyMessage}</p>}
    {children}
    {footer && <div className={styles.pickerFootnote}>{footer}</div>}
  </ComposerMenuPanel>
}
