import { Button, ScrollArea } from '@janusx/ui'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { DisplayTurn } from '@/lib/session-turn-merge'
import { VirtualHistory, type HistoryNavigation } from './chat/VirtualHistory'
import styles from './SessionPanel.module.css'

// Note: .agents/notes/sessions/records/session-windowed-reading.md
export function SessionTurnHistory({ turns, skippedTurns, renderTurn, reader = false, children }: {
  turns: DisplayTurn[]
  skippedTurns: number
  renderTurn: (turn: DisplayTurn, index: number) => ReactNode
  reader?: boolean
  children?: ReactNode
}) {
  const { t } = useI18n('terminal')
  const turnsPane = useRef<HTMLDivElement>(null)
  const navPane = useRef<HTMLElement>(null)
  const navigation = useRef<HistoryNavigation>(null)
  const following = useRef(false)
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const activeId = turns.some(turn => turn.id === activeTurnId) ? activeTurnId : turns[0]?.id

  // Only measure mounted turns once per scroll frame. The navigation can also
  // locate turns that the shared conversation virtualizer has not mounted yet.
  useEffect(() => {
    const pane = turnsPane.current
    if (!pane) return
    let frame = 0
    const update = () => {
      frame = 0
      if (navigation.current?.isLocating()) return
      if (pane.scrollTop > 0 && pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 1) {
        setActiveTurnId(turns.at(-1)?.id ?? null)
        return
      }
      const line = pane.getBoundingClientRect().top + 24
      const row = Array.from(pane.querySelectorAll<HTMLElement>('[data-history-key]')).find(node => node.getBoundingClientRect().bottom > line)
      if (row?.dataset.historyKey) setActiveTurnId(row.dataset.historyKey)
    }
    const scroll = () => { if (!frame) frame = requestAnimationFrame(update) }
    pane.addEventListener('scroll', scroll, { passive: true })
    scroll()
    return () => { pane.removeEventListener('scroll', scroll); cancelAnimationFrame(frame) }
  }, [turns])

  useEffect(() => {
    if (activeId) navPane.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  const goToTurn = (id: string) => {
    setActiveTurnId(id)
    navigation.current?.locate(id, id)
  }
  const cancelJump = () => { if (navigation.current?.isLocating()) navigation.current.cancel() }

  return <div className={styles.detailBody} data-reader={reader || undefined}>
    {turns.length > (reader ? 1 : 0) && <ScrollArea as="nav" ref={navPane} className={styles.turnNav} aria-label={t('agentSession.turnNav')}>
      <div className={styles.navCaption}>{t('agentSession.turnNav')}</div>
      {turns.map((turn, index) => {
        const number = skippedTurns + index + 1
        const label = t('agentSession.turnLabel', { count: number })
        const snippet = (turn.prompt || turn.excerpt || '').slice(0, 100)
        return <Button variant="plain" key={turn.id} type="button" data-nav={turn.id}
          aria-label={[label, snippet].filter(Boolean).join(' · ')} title={snippet || label}
          aria-current={turn.id === activeId ? 'location' : undefined}
          tabIndex={turn.id === activeId ? 0 : -1}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
              : event.key === 'Home' ? 0 : event.key === 'End' ? turns.length - 1 : null
            if (next === null) return
            event.preventDefault()
            if (!turns[next]) return
            goToTurn(turns[next].id)
            navPane.current?.querySelector<HTMLButtonElement>(`[data-nav="${CSS.escape(turns[next].id)}"]`)?.focus({ preventScroll: true })
          }}
          onClick={() => goToTurn(turn.id)}>
          <span>{number}</span><span>{snippet || label}</span>
        </Button>
      })}
    </ScrollArea>}
    <ScrollArea ref={turnsPane} className={styles.turnPane} tabIndex={0} role="region" aria-label={t('agentSession.viewDetail')}
      onWheel={cancelJump} onTouchStart={cancelJump} onPointerDown={cancelJump} onKeyDown={event => {
        if (reader && event.target === event.currentTarget && event.key === 'Home' && !event.shiftKey && turns.length) {
          event.preventDefault()
          goToTurn(turns[0].id)
        } else cancelJump()
      }}>
      {children}
      {turns.length > 0 && <VirtualHistory items={turns} itemKey={turnKey} renderItem={renderTurn}
        scrollRef={turnsPane} following={following} navigationRef={navigation} />}
    </ScrollArea>
  </div>
}

function turnKey(turn: DisplayTurn) { return turn.id }
