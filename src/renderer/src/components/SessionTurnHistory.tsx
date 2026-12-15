import { Button, ScrollArea } from '@janusx/ui'
import { ArrowDown } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { DisplayTurn } from '@/lib/session-turn-merge'
import { ConversationNavigation, type NavigationInput } from './ConversationNavigation'
import { VirtualHistory, type HistoryNavigation } from './chat/VirtualHistory'
import styles from './RecentSessionReader.module.css'

// Window-local bookmarks retain only coordinates, never transcripts.
// Note: .agents/notes/sessions/records/session-windowed-reading.md
type Bookmark = { id: string; number: number; offset: number }
const positions = new Map<string, Bookmark>()

export function SessionTurnHistory({ turns, skippedTurns, renderTurn, sessionId, loading, children }: {
  turns: DisplayTurn[]
  skippedTurns: number
  renderTurn: (turn: DisplayTurn, index: number) => ReactNode
  sessionId?: string
  loading: boolean
  children?: ReactNode
}) {
  const { t } = useI18n('terminal')
  const pane = useRef<HTMLDivElement>(null)
  const navigation = useRef<HistoryNavigation>(null)
  const following = useRef(true)
  const restore = useRef(sessionId ? positions.get(sessionId) : undefined)
  const [showLatest, setShowLatest] = useState(false)
  const inputs = useMemo<NavigationInput[]>(() => turns.map(turn => ({
    type: 'userMessage', id: turn.id, turnId: turn.id, text: turn.prompt || turn.excerpt || '',
  })), [turns])

  useLayoutEffect(() => {
    const scroll = pane.current
    if (!scroll || !sessionId || !turns.length) return
    const saved = restore.current
    if (saved) {
      // A transcript-only row id is relative to the current truncated window.
      const target = (!saved.id.startsWith('transcript-') && turns.find(turn => turn.id === saved.id))
        || turns[saved.number - skippedTurns - 1]
      if (target) {
        navigation.current?.locate(target.id, target.id, saved.offset)
        restore.current = undefined
      } else if (!loading) restore.current = undefined
    }
    return () => {
      if (restore.current || !scroll.clientHeight) return
      if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 2) {
        positions.delete(sessionId)
        return
      }
      const top = scroll.getBoundingClientRect().top
      const row = [...scroll.querySelectorAll<HTMLElement>('[data-user-message]')]
        .find(item => item.getBoundingClientRect().bottom > top + 16)
      const id = row?.dataset.userMessage
      const index = turns.findIndex(turn => turn.id === id)
      if (!row || !id || index < 0) return
      positions.delete(sessionId)
      positions.set(sessionId, { id, number: skippedTurns + index + 1, offset: row.getBoundingClientRect().top - top })
      if (positions.size > 50) positions.delete(positions.keys().next().value!)
    }
  }, [sessionId, turns, skippedTurns, loading])

  const interrupt = () => {
    restore.current = undefined
    following.current = false
    navigation.current?.cancel()
  }
  const latest = () => {
    interrupt()
    following.current = true
    if (pane.current) pane.current.scrollTop = pane.current.scrollHeight
    setShowLatest(false)
  }
  return <div className={styles.body}>
    {turns.length > 1 && <ConversationNavigation items={inputs} turnOffset={skippedTurns}
      scrollRef={pane} navigationRef={navigation} following={following} onNavigate={() => { restore.current = undefined }} />}
    <ScrollArea ref={pane} className={styles.pane} tabIndex={0} role="region" aria-label={t('agentSession.viewDetail')}
      onScroll={event => {
        const el = event.currentTarget
        const gap = el.scrollHeight - el.scrollTop - el.clientHeight
        // Lazy Markdown can resize several rows between scroll and ResizeObserver.
        // Only a user gesture or a turn jump should stop following the tail.
        if (gap < 2 && !navigation.current?.isLocating()) following.current = true
        setShowLatest(!following.current && gap > 80)
      }}
      onWheel={interrupt} onTouchStart={interrupt} onPointerDown={interrupt}
      onKeyDown={event => {
        if (event.target !== event.currentTarget || event.shiftKey || !turns.length) return
        if (event.key === 'Home') {
          event.preventDefault()
          interrupt()
          navigation.current?.locate(turns[0].id, turns[0].id)
        } else if (event.key === 'End') {
          event.preventDefault()
          latest()
        } else if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) interrupt()
      }}>
      {children}
      {turns.length > 0 && <VirtualHistory items={turns} itemKey={turnKey} renderItem={renderTurn}
        scrollRef={pane} following={following} navigationRef={navigation} />}
    </ScrollArea>
    {showLatest && <Button variant="plain" type="button" className={styles.latest} onClick={latest}>
      <ArrowDown size={14} />{t('conversation.historyLatest')}
    </Button>}
  </div>
}

function turnKey(turn: DisplayTurn) { return turn.id }
