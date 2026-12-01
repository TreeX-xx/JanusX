import { lazy, Suspense, useContext, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { createPortal } from 'react-dom'
import { FileText, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { closeIslandCompanion, useIslandStore } from '@/stores/island'
import type { RoundtableFact } from '../../../../shared/roundtable/events'
import { IslandActionRail } from '../island/IslandActionRail'
import { islandMotionStyle, useIslandPresence } from '../island/islandMotion'
import { useMemoIslandLayout } from '../memo/useMemoIslandLayout'
import { cardAnchor, messageAnchor, roundOf, save, saved } from './roundtableSession'

const RoundtableMinutes = lazy(() => import('./RoundtableMinutes').then(module => ({ default: module.RoundtableMinutes })))

type Props = Omit<ComponentProps<typeof RoundtableMinutes>, 'scrollKey' | 'onSource'> & {
  viewKey: string
  onStatement(round: number, anchor: string): void
}

// Note: .agents/notes/workbench/ideas/roundtable-discussion-mode.md
export function RoundtableMinutesCompanion({ viewKey, onStatement, ...minutes }: Props) {
  const { t } = useI18n('janus')
  const rail = useContext(IslandActionRail)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const focusOnOpen = useRef(false)
  const [source, setSource] = useState<RoundtableFact | null>(null)
  const initialFinal = useRef(minutes.state.phase === 'ended')
  const selected = useIslandStore(state => state.companionToolId)
  const open = selected === 'roundtable-minutes'
  const { present, phase } = useIslandPresence(open)
  const { placement, active, pane, setPane } = useMemoIslandLayout(trigger, rail?.parentElement ?? null, present, open)
  const covered = placement?.mode === 'focus' && pane === 'chat'
  const shown = open && active && !covered
  const show = () => {
    setPane('memo')
    useIslandStore.setState({ companionToolId: 'roundtable-minutes' })
  }
  const close = () => {
    closeIslandCompanion('roundtable-minutes')
    trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const read = saved(viewKey)
    if (!useIslandStore.getState().companionToolId && (read === 'minutes' || (initialFinal.current && !read))) {
      useIslandStore.setState({ companionToolId: 'roundtable-minutes' })
    }
    const unsubscribe = useIslandStore.subscribe((next, previous) => {
      if (next.companionToolId === previous.companionToolId) return
      if (next.companionToolId === 'roundtable-minutes') save(viewKey, 'minutes')
      else if (previous.companionToolId === 'roundtable-minutes') save(viewKey, 'discussion')
    })
    return () => {
      unsubscribe()
      closeIslandCompanion('roundtable-minutes')
    }
  }, [viewKey])
  useLayoutEffect(() => {
    if (!open) setSource(null)
    if (shown && (placement?.mode === 'focus' || focusOnOpen.current)) {
      focusOnOpen.current = false
      closeButton.current?.focus({ preventScroll: true })
    }
  }, [open, shown, placement?.mode])

  const showSource = (fact: RoundtableFact) => {
    const { cards, userMessages } = minutes.state
    const card = cards.find(item => item.sourceEventIds.some(id => fact.sourceEventIds.includes(id)))
    const message = userMessages.find(item => item.sourceEventId && fact.sourceEventIds.includes(item.sourceEventId))
    if (!card && !message) { setSource(fact); return }
    setSource(null)
    if (placement?.mode === 'focus') closeIslandCompanion('roundtable-minutes')
    if (card) onStatement(roundOf(card.roundId), cardAnchor(card.id))
    else if (message) onStatement(message.roundNumber, messageAnchor(message.id))
  }
  return <>
    {rail && createPortal(<button ref={trigger} type="button" className="rt-minutes-trigger" data-compact title={t('room.minutesTitle')}
      aria-label={t('room.minutes')} aria-controls={present ? 'rt-minutes-panel' : undefined} aria-expanded={shown} aria-pressed={shown}
      onClick={event => {
        if (open && !covered) close()
        else { focusOnOpen.current = event.detail === 0; show() }
      }}
      onKeyDown={event => { if (open && event.key === 'Escape') { event.stopPropagation(); close() } }}><FileText size={18} /></button>, rail)}
    {present && placement && createPortal(<aside id="rt-minutes-panel" className="rt-minutes-panel island-surface neutral-text-selection"
      data-island-companion data-side="left" data-layout={placement.mode} data-phase={phase} aria-label={t('room.minutesTitle')}
      ref={node => { if (node) node.inert = !open }} hidden={!active || covered || (!!selected && !open)}
      style={{ ...islandMotionStyle, left: placement.memo.left, top: placement.memo.top, width: placement.memo.width, height: placement.memo.height }}
      onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) close()
        event.stopPropagation()
      }}>
      <button className="rt-close-minutes" type="button" ref={closeButton} aria-label={t('room.closeMinutes')} title={t('room.closeMinutes')} onClick={close}><X size={15} /></button>
      {source && <section className="rt-event-sources" aria-label={t('room.source')}><p>{source.content}</p>
        {source.sourceEventIds.map(id => <code key={id}>{id}</code>)}<button onClick={() => setSource(null)}>{t('room.close')}</button></section>}
      <Suspense fallback={<p role="status">{t('room.loading')}</p>}>
        <RoundtableMinutes {...minutes} scrollKey={viewKey + '.minutes'} onSource={showSource} />
      </Suspense>
    </aside>, document.body)}
  </>
}
