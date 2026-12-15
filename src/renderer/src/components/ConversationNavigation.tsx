import { Button, ScrollArea } from '@janusx/ui'
import { List } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type RefObject, type MutableRefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { prefersReducedMotion } from '@/lib/motion-preference'
import { ActionMenu } from './ui/ActionMenu'
import type { ConversationItem } from '../../../shared/conversation-display'
import type { HistoryNavigation } from './chat/VirtualHistory'
import styles from './ConversationNavigation.module.css'

export type NavigationInput = Pick<ConversationItem, 'id' | 'turnId' | 'type' | 'text'> & { rowKey?: string }

// Reading/navigation ownership: .agents/notes/terminal/terminal-scrollback-navigation.md
export function ConversationNavigation({ items, scrollRef, navigationRef, following, onNavigate, inputByRow, turnOffset }: {
  items: NavigationInput[]; scrollRef: RefObject<HTMLDivElement>
  navigationRef: RefObject<HistoryNavigation>; onNavigate?(): void
  following: MutableRefObject<boolean>
  /** Saved sessions use actual turn numbers and a right-hand index. */
  turnOffset?: number
  /** Paged history virtualizes individual rows, so the preceding prompt can be unmounted. */
  inputByRow?: ReadonlyMap<string, NavigationInput>
}) {
  const { t } = useTranslation('terminal')
  const inputs = useMemo(() => items.filter(item => item.type === 'userMessage'), [items])
  const session = turnOffset !== undefined
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [current, setCurrent] = useState('')
  const [preview, setPreview] = useState<number | null>(null)
  const [railScroll, setRailScroll] = useState(0)
  const host = useRef<HTMLElement>(null)
  const anchor = useRef<{ id: string; offset: number } | null>(null)
  const rail = useRef<HTMLDivElement>(null)
  useEffect(() => { setPreview(null) }, [inputs.length])
  useEffect(() => {
    const list = rail.current
    const active = list?.querySelector<HTMLElement>('[aria-current]')
    if (!list || !active) return
    list.scrollTo({
      top: list.scrollTop + active.getBoundingClientRect().top - list.getBoundingClientRect().top
        - (list.clientHeight - active.offsetHeight) / 2,
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
    })
  }, [current, size.height, inputs.length])
  useEffect(() => {
    const scroll = scrollRef.current
    if (!scroll) return
    let frame = 0
    const read = () => {
      frame = 0
      const top = scroll.getBoundingClientRect().top
      const line = top + 16
      const rows = [...scroll.querySelectorAll<HTMLElement>('[data-history-key]')]
      const row = rows.find(row => row.getBoundingClientRect().bottom > line && row.getBoundingClientRect().top <= line)
      const messages = [...scroll.querySelectorAll<HTMLElement>('[data-user-message]')].filter(message => message.getClientRects().length > 0)
      const above = messages.filter(message => message.getBoundingClientRect().top <= line)
        .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0]
      const key = row?.dataset.historyKey
      const owner = key === undefined ? undefined : inputByRow?.get(key) ?? inputs.find(input => input.turnId === key)
      const input = above && (!key || above.closest<HTMLElement>('[data-history-key]')?.dataset.historyKey === key)
        ? inputs.find(input => input.id === above.dataset.userMessage)
        : owner ?? inputs.find(input => input.id === above?.dataset.userMessage) ?? inputs[0]
      const atEnd = scroll.scrollTop > 0 && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 2
      if (session && atEnd) setCurrent(inputs.at(-1)?.id ?? '')
      else if (input) setCurrent(input.id)
      const first = messages.find(message => message.getBoundingClientRect().bottom > top)
      // Keep a visible message anchor; long answers use their measured turn row.
      const element = first && first.getBoundingClientRect().top < top + scroll.clientHeight ? first : row
      if (element) {
        const identity = element.dataset.userMessage
          ? inputs.find(input => input.id === element.dataset.userMessage)
          : owner
        const message = identity && messages.find(message => message.dataset.userMessage === identity.id)
        if (identity && message) anchor.current = { id: identity.id,
          offset: message.getBoundingClientRect().top - top }
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(read) }
    const stop = () => navigationRef.current?.cancel()
    const keydown = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) stop()
    }
    let previous = { width: scroll.clientWidth, height: scroll.clientHeight }
    const resize = new ResizeObserver(() => {
      const next = { width: scroll.clientWidth, height: scroll.clientHeight }
      setSize(next)
      if ((previous.width !== next.width || previous.height !== next.height) && anchor.current && !navigationRef.current?.isLocating()) {
        // At the bottom VirtualHistory continues following instead of pinning an old row.
        if (!following.current) {
          const saved = anchor.current
          const message = scroll.querySelector<HTMLElement>(`[data-user-message="${CSS.escape(saved.id)}"]`)
          // Restore synchronously from mounted geometry; never queue a navigation
          // request that can overtake the reader's next scroll.
          if (message) scroll.scrollTop += message.getBoundingClientRect().top - scroll.getBoundingClientRect().top - saved.offset
        }
      }
      previous = next
      schedule()
    })
    resize.observe(scroll)
    const mutations = new MutationObserver(schedule)
    mutations.observe(scroll, { childList: true, subtree: true })
    scroll.addEventListener('scroll', schedule)
    scroll.addEventListener('wheel', stop, { passive: true })
    scroll.addEventListener('touchstart', stop, { passive: true })
    scroll.addEventListener('pointerdown', stop)
    scroll.addEventListener('keydown', keydown)
    schedule()
    return () => {
      cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect()
      scroll.removeEventListener('scroll', schedule); scroll.removeEventListener('wheel', stop)
      scroll.removeEventListener('touchstart', stop); scroll.removeEventListener('pointerdown', stop)
      scroll.removeEventListener('keydown', keydown)
    }
  }, [inputs, inputByRow, scrollRef, navigationRef, following, session])
  if (!inputs.length || size.height < 1) return null
  const choose = (input: NavigationInput) => {
    navigationRef.current?.locate(input.rowKey ?? input.turnId, input.id)
    onNavigate?.(); setCurrent(input.id); setPreview(null)
  }
  const title = t(session ? 'agentSession.turnNav' : 'conversation.inputNavigation')
  const label = (index: number) => session ? t('agentSession.turnLabel', { count: turnOffset + index + 1 })
    : t('conversation.inputNumber', { number: index + 1 })
  const input = preview === null ? undefined : inputs[preview]
  const popupHeight = Math.min(240, Math.max(32, size.height - 8))
  const railTop = rail.current?.offsetTop ?? 0
  const tickTop = preview === null ? size.height / 2 : railTop + preview * 18 - railScroll + 9
  const previewVisible = tickTop >= railTop && tickTop <= railTop + (rail.current?.clientHeight ?? 0)
  const top = Math.max(4, Math.min(tickTop - popupHeight / 2, size.height - popupHeight - 4))
  return <nav ref={host} className={styles.root} data-session-index={session || undefined} aria-label={title} data-input-navigation data-input-count={inputs.length}
    onMouseLeave={() => setPreview(null)} onKeyDown={event => {
      if (event.key === 'Escape') setPreview(null)
    }}>
    {session && <ActionMenu label={title} triggerClassName={styles.indexButton} icon={<List size={15} />}>
      <TurnIndex inputs={inputs} offset={turnOffset} current={current} choose={choose} />
    </ActionMenu>}
    <ScrollArea axis="y" scrollbar="hidden" ref={rail} className={styles.rail} onScroll={event => setRailScroll(event.currentTarget.scrollTop)}>
      {inputs.map((input, index) => <button key={input.id} type="button" className={styles.tick}
        data-nav={session ? input.id : undefined}
        aria-label={session ? [label(index), input.text.slice(0, 100)].filter(Boolean).join(' · ') : label(index)}
        aria-current={input.id === current ? 'step' : undefined}
        tabIndex={session && (current ? current !== input.id : index !== 0) ? -1 : 0}
        onKeyDown={event => {
          if (!session || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
          const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
            : event.key === 'Home' ? 0 : event.key === 'End' ? inputs.length - 1 : null
          if (next === null) return
          event.preventDefault()
          if (!inputs[next]) return
          rail.current?.querySelectorAll('button')[next]?.focus({ preventScroll: true })
          choose(inputs[next])
        }}
        onMouseEnter={() => setPreview(index)} onFocus={() => setPreview(index)} onBlur={() => setPreview(null)}
        onClick={() => choose(input)}><span /></button>)}
    </ScrollArea>
    {input && previewVisible && <ScrollArea className={styles.popup} style={{ top, maxHeight: popupHeight, width: Math.max(1, Math.min(300, size.width - 40)) }}
      role="tooltip" aria-label={title}>
      <span className={styles.number}>{label(preview!)}</span><div className={styles.preview}>{input.text || t('conversation.inputAttachment')}</div>
    </ScrollArea>}
  </nav>
}

// Only construct the full outline on demand.
function TurnIndex({ inputs, offset, current, choose }: {
  inputs: NavigationInput[]; offset: number; current: string; choose: (input: NavigationInput) => void
}) {
  const { t } = useTranslation('terminal')
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const selected = list.current?.querySelector<HTMLButtonElement>('[aria-current]')
    selected?.focus({ preventScroll: true })
    selected?.scrollIntoView({ block: 'center' })
  }, [])
  return <div className={styles.index} ref={list} onKeyDown={event => {
    const buttons = list.current?.querySelectorAll('button')
    if (!buttons || !(event.target instanceof HTMLButtonElement)) return
    const index = [...buttons].indexOf(event.target)
    const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1
      : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null
    if (next === null) return
    event.preventDefault()
    buttons[next]?.focus()
  }}>
    {inputs.map((input, i) => <Button key={input.id} variant="plain" title={input.text.slice(0, 500)} aria-current={input.id === current || undefined}
      onClick={() => choose(input)}>
      <span>{offset + i + 1}</span>
      <span>{input.text.slice(0, 140) || t('conversation.inputAttachment')}</span>
    </Button>)}
  </div>
}
