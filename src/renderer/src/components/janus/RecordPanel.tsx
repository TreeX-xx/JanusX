// weave:agent-superagent-worker-results, weave:agent-superagent-continuity
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, ArrowUpRight, Search, SlidersHorizontal, X } from 'lucide-react'
import { Button, Input } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import styles from './SuperAgentHistory.module.css'

export type RecordKind = 'history' | 'folded' | 'search'
export const RecordNavigation = createContext<{
  search: boolean; history: boolean; folded: number
  show(kind?: RecordKind): void
  read(): void
} | null>(null)

type RecordPanelProps = {
  id: string; title: string
  selected?: string; full?: boolean; controls?: ReactNode; children: ReactNode
  back?: () => void; close(): void
} & ({ kind: RecordKind; trigger: RefObject<HTMLButtonElement>; dismiss(): void }
  | { kind: 'tasks'; trigger?: never; dismiss?: never })

export function RecordPanel({ id, trigger, kind, title, selected, full = false, controls, children, back, close, dismiss }: RecordPanelProps) {
  const { t } = useTranslation('janus')
  const navigation = useContext(RecordNavigation)
  const history = kind === 'history' || kind === 'tasks'
  const search = kind === 'search'
  const panel = useRef<HTMLElement>(null)
  const lastRow = useRef<HTMLElement>()
  const closeLabel = t(search ? 'archive.close' : history ? 'superagent.backToChat' : 'board.closeShelf')

  // Both lists stay mounted while reading. Return to the same row without scrolling.
  useLayoutEffect(() => {
    if (search) {
      panel.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus({ preventScroll: true })
      return
    }
    // Filtering closes the detail pane. Leave the caret in the search field.
    if (panel.current?.querySelector('input[type=search]:focus')) return
    const target = !selected && lastRow.current?.isConnected ? lastRow.current : panel.current
    target?.focus({ preventScroll: true })
  }, [selected, full, search])
  useEffect(() => {
    // The inline task list stays open when focus moves to the composer.
    if (!dismiss) return
    const outside = (event: PointerEvent | FocusEvent) => {
      const node = event.target
      if (!(node instanceof Element) || panel.current?.contains(node) || trigger.current?.contains(node) ||
        node.closest('[role=listbox],[role=menu],dialog,[role=dialog],[popover]')) return
      // Keyboard navigation can move directly to another toolbar control without a pointer event.
      if (event.type === 'focusin' && !search && !node.closest('[data-superagent-toolbar]')) return
      dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [trigger, dismiss, search])

  return <section ref={panel} id={id} tabIndex={-1} className={styles.history} role={history ? 'region' : 'dialog'}
    aria-label={search || kind === 'tasks' ? title : t(history ? 'superagent.history' : 'board.foldedHere')}
    data-history-panel={history ? '' : undefined} data-folded-list={kind === 'folded' ? '' : undefined}
    data-task-panel={kind === 'tasks' ? '' : undefined}
    data-conversation-search={search ? '' : undefined}
    data-full={full} data-selected={!!selected}
    onFocusCapture={event => {
      if (event.target.matches('[data-saved-work],[data-read-folded],[data-task-open]')) lastRow.current = event.target
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
        event.currentTarget.querySelector('[aria-haspopup=listbox][aria-expanded=true]')) return
      event.preventDefault()
      event.stopPropagation()
      if (back) back()
      else close()
    }}>
    <header className={styles.header}>
      {back && <ThemedTooltip label={t('board.back')} placement="bottom">
        <Button variant="plain" aria-label={t('board.back')} data-history-up={history ? '' : undefined} onClick={back}>
          <ArrowLeft size={16} />
        </Button>
      </ThemedTooltip>}
      {navigation && kind !== 'tasks' && !back && navigation.history && window.electron.janusChat?.history ?
        <nav className={styles.scopes} aria-label={t('archive.title')}>
          {(['search', 'history', 'folded'] as const).map(tab => tab !== 'folded' || navigation.folded > 0 ?
            <Button variant="plain" key={tab} data-record-scope={tab} aria-pressed={kind === tab} onClick={() => navigation.show(tab)}>
              {t(tab === 'search' ? 'archive.messages' : tab === 'history' ? 'archive.works' : 'archive.folded')}
              {tab === 'folded' && ' ' + navigation.folded}
            </Button> : null)}
        </nav> : <h2 title={title}>{title}</h2>}
      {controls}
      <ThemedTooltip label={closeLabel} placement="bottom">
        <Button variant="plain" data-history-back={history ? '' : undefined} aria-label={closeLabel} onClick={close}>
          <X size={16} />
        </Button>
      </ThemedTooltip>
    </header>
    {children}
  </section>
}

export function RecordSearch({ label, placeholder = label, value, change, maxLength, count, children }: {
  label: string; placeholder?: string; value: string; change(value: string): void; maxLength?: number
  count: number; children: ReactNode
}) {
  const { t } = useTranslation('janus')
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const filters = useId()
  return <>
    <div className={styles.search} data-record-search="">
      <label>
        <Search size={16} aria-hidden="true" />
        <Input ref={input} type="search" aria-label={label} placeholder={placeholder}
          value={value} onChange={event => change(event.target.value)} maxLength={maxLength} />
      </label>
      {value && <Button variant="plain" aria-label={t('archive.clearSearch')}
        onClick={() => { change(''); input.current?.focus({ preventScroll: true }) }}>
        <X size={14} aria-hidden="true" />
      </Button>}
      <ThemedTooltip label={t('records.filters')} placement="bottom">
        <Button variant="plain" aria-label={t('records.filters')} aria-expanded={open}
          aria-controls={open ? filters : undefined} data-filtered={count > 0} onClick={() => setOpen(!open)}>
          <SlidersHorizontal size={16} aria-hidden="true" />{count || null}
        </Button>
      </ThemedTooltip>
    </div>
    {open && <div id={filters}>{children}</div>}
  </>
}

export function RecordName({ title, unread, project }: { title: string; unread: boolean; project?: string }) {
  const { t } = useTranslation('janus')
  return <span className={styles.description}>
    <span className={styles.nameLine}>
      <span className={styles.name}>{title}</span>
      {unread && <i className={styles.unread} role="img" aria-label={t('board.unread')} />}
    </span>
    {project && <span className={styles.caption}>{project}</span>}
  </span>
}

export function RecordLink({ children, onClick }: { children: ReactNode; onClick(): void }) {
  return <Button variant="plain" className={styles.all} data-history-all="" onClick={onClick}>
    {children}<ArrowUpRight size={15} aria-hidden="true" />
  </Button>
}
