// weave:agent-superagent-long-context
import { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Button, Input, ScrollArea, SettingsCheckbox } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { Search, Undo2 } from 'lucide-react'
import type {
  HistoryPage,
  HistoryQuery,
  JanusChatMessage as Message,
  PersistedJanusConversation as Row,
} from '../../../../shared/ipc/janus-chat'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import { SuperAgentToolButton } from './SuperAgentToolButton'
import { replyPreview } from './SuperAgentReply'
import { RecordNavigation, RecordPanel, RecordSearch } from './RecordPanel'
import records from './SuperAgentHistory.module.css'
import styles from './TranscriptWindow.module.css'

type Scope = { root: string; topics: string[] }
type Anchor = { id: string; offset: number }
const scrollBox = (el: HTMLElement | null) => el?.closest<HTMLElement>('.janus-chat-messages')
function reading(el: HTMLElement | null) {
  const box = scrollBox(el)
  if (!box || !el) return
  const top = box.getBoundingClientRect().top
  const row = [...el.querySelectorAll<HTMLElement>('[data-history-key]')].find(
    (e) => e.offsetHeight && e.getBoundingClientRect().bottom > top,
  )
  if (row) return { id: row.dataset.historyKey!, offset: row.getBoundingClientRect().top - top }
}

const pageSize = 20
export function useTranscriptWindow(
  element: RefObject<HTMLElement>,
  root: string,
  originals: Message[],
  topics: Row[],
  panes: boolean,
  pinned: (row: Row) => boolean,
) {
  const { t } = useTranslation('janus')
  const plugin = usePluginSnapshot((state) => state.plugins.find((p) => p.manifest.id === 'official.superagent'))
  const scopeId = JSON.stringify({
    root,
    access: [plugin?.enabled, plugin?.state, plugin?.projectScope, plugin?.projects],
    topics: topics.map((c) => c.id),
    versions: topics.map((c) => [c.topic?.workspaceId, c.contextEpoch, c.messages.length]),
  })
  const scope = useMemo<Scope>(() => {
    const { root, topics } = JSON.parse(scopeId)
    return { root, topics }
  }, [scopeId])
  const rows = [{ id: root, messages: originals }, ...topics]
  const starts: string[] = [],
    rounds = new Map<Message, number>(),
    positions = new Map<string, number>()
  for (const row of rows)
    for (const m of row.messages) {
      if (m.role === 'user' || !starts.length) starts.push(m.id)
      rounds.set(m, starts.length - 1)
      positions.set(m.id, starts.length - 1)
    }
  const [first, setFirst] = useState<string>()
  const [back, setBack] = useState<Anchor>()
  const anchor = useRef<Anchor>()
  const pending = useRef<Anchor>()
  const [height, setHeight] = useState(0)
  const index = first ? positions.get(first) : undefined
  const max = Math.max(40, Math.min(80, Math.ceil(height / 28) + pageSize))
  const start = index ?? Math.max(0, starts.length - 30)
  const end = index === undefined ? starts.length : Math.min(starts.length, start + max)
  const active = (m: Message) => {
    const at = rounds.get(m)
    return at === undefined || (at >= start && at < end)
  }
  const archived = new Map<string, Message>()
  const keys: string[] = []
  const keep = new Set(topics.filter((c) => pinned(c) || (panes && c.topic?.fork)).flatMap((c) => c.messages.slice(-4)))
  for (const [m] of rounds)
    if (m.archived && (active(m) || keep.has(m))) {
      keys.push(m.archived)
      archived.set(m.archived, m)
    }
  const signature = JSON.stringify(keys)
  const wanted = useMemo(() => JSON.parse(signature) as string[], [signature])
  const [loaded, setLoaded] = useState(new Map<string, Message>())
  const [failure, setFailure] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    setLoaded(new Map())
  }, [plugin])
  const missing = useMemo(() => wanted.filter((key) => !loaded.has(key)), [wanted, loaded])
  useEffect(() => {
    if (!missing.length) {
      if (loaded.size > wanted.length) setLoaded((old) => new Map(wanted.map((k) => [k, old.get(k)!])))
      setFailure(false)
      return
    }
    let current = true
    const fetch = async () => {
      const result = new Map<string, Message>()
      for (let i = 0; i < missing.length; i += 32) {
        const response = await window.electron.janusChat?.history?.({
          ...scope,
          kind: 'read',
          keys: missing.slice(i, i + 32),
        })
        if (!current) return
        for (const m of response?.items ?? []) if (m.archived) result.set(m.archived, m)
      }
      if (!current) return
      setFailure(missing.some((key) => !result.has(key)))
      if (!result.size) return
      setLoaded((old) => {
        const next = new Map<string, Message>()
        for (const k of wanted) {
          const m = result.get(k) ?? old.get(k)
          if (m) next.set(k, m)
        }
        return next
      })
    }
    setFailure(false)
    void fetch().catch(() => {
      if (current) setFailure(true)
    })
    return () => {
      current = false
    }
  }, [wanted, missing, loaded.size, scope, attempt])

  const move = (next: number, target?: Anchor) => {
    pending.current = target ?? reading(element.current)
    const at = Math.max(0, Math.min(next, Math.max(0, starts.length - 30)))
    setFirst(starts[at])
    if (target) setAttempt((v) => v + 1)
  }
  const earlier = () => move(start - pageSize)
  const newer = () => move(start + pageSize)
  const go = (id: string) => {
    const at = positions.get(id)
    if (at === undefined) return
    setBack((previous) => previous ?? reading(element.current))
    move(at - 8, { id, offset: 14 })
  }
  const restore = () => {
    if (back) move((positions.get(back.id) ?? starts.length) - 8, back)
    setBack(undefined)
  }
  useLayoutEffect(() => {
    const host = element.current,
      box = scrollBox(host)
    if (!host || !box) return
    if (panes && pending.current) {
      const id = pending.current.id
      const row = host.querySelector<HTMLElement>('[data-history-key="' + CSS.escape(id) + '"]')
      if (row) {
        row.dispatchEvent(new CustomEvent('janus:reveal-input', { bubbles:true, detail:{ id } }))
        if (row.closest('[data-topic-body]')) {
          pending.current = undefined
          requestAnimationFrame(() => row.scrollIntoView({ block:'nearest' }))
        }
      }
    }
    if (panes || (starts.length <= 30 && !pending.current)) return
    const align = (target?: Anchor) => {
      if (!target || !box.clientHeight) return
      const row = host.querySelector<HTMLElement>('[data-history-key="' + CSS.escape(target.id) + '"]')
      if (!row) return
      const delta = row.getBoundingClientRect().top - box.getBoundingClientRect().top - target.offset
      if (Math.abs(delta) > 1) box.scrollTop += delta
      return row
    }
    if (pending.current && (!missing.length || failure)) {
      const target = pending.current
      pending.current = undefined
      anchor.current = target
      const row = align(target)
      if (target.offset === 14 && row) {
        const closed = row.querySelector<HTMLElement>('details.superagent-reply:not([open]) > summary')
        closed?.click()
        row.animate([{ backgroundColor: 'var(--shell-hover)' }, { backgroundColor: 'transparent' }], { duration: 1500 })
      }
      box.dispatchEvent(new Event('scroll'))
    }
    const measure = () => {
      setHeight(box.clientHeight)
      if (!pending.current && anchor.current) align(anchor.current)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(host)
    const scroll = () => {
      if (!box.clientHeight || pending.current || missing.length) return
      const bottom = box.scrollHeight - box.clientHeight - box.scrollTop
      anchor.current = bottom <= 20 && end === starts.length ? undefined : reading(host)
      if (!anchor.current && index !== undefined) setFirst(undefined)
      if (anchor.current && index === undefined) setFirst(starts[start])
    }
    let frame = 0
    const wheel = (e: WheelEvent) => {
      if (missing.length || pending.current || e.ctrlKey) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (e.deltaY < 0 && start > 0 && box.scrollTop < 110) earlier()
        else if (e.deltaY > 0 && end < starts.length && box.scrollHeight - box.clientHeight - box.scrollTop < 110)
          newer()
      })
    }
    const latest = () => {
      anchor.current = pending.current = undefined
      setFirst(undefined)
      setBack(undefined)
      requestAnimationFrame(() => {
        box.scrollTop = box.scrollHeight
      })
    }
    box.addEventListener('scroll', scroll)
    box.addEventListener('wheel', wheel, { passive: true })
    box.addEventListener('janus:latest', latest)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      box.removeEventListener('scroll', scroll)
      box.removeEventListener('wheel', wheel)
      box.removeEventListener('janus:latest', latest)
    }
  })

  const shown = (messages: Message[], pinned = false) => {
    const inRange = messages.filter(active)
    return (pinned && !inRange.length ? messages.slice(-4) : inRange).map((m) =>
      m.archived ? (loaded.get(m.archived) ?? { ...m, content: '…' }) : m,
    )
  }
  const more = async (m: Message) => {
    if (!m.archived) return
    const page = await window.electron.janusChat?.history?.({
      ...scope,
      kind: 'read',
      keys: [m.archived],
      offset: m.content.length,
    })
    const chunk = page?.items[0]
    if (chunk) setLoaded((old) => new Map(old).set(m.archived!, { ...chunk, content: m.content + chunk.content }))
    else setFailure(true)
  }
  return {
    scope,
    archived,
    shown,
    active,
    go,
    back,
    restore,
    earlier,
    hasEarlier: start > 0,
    newer,
    hasNewer: end < starts.length,
    retry: failure && (
      <Button variant="plain" onClick={() => setAttempt((n) => n + 1)}>
        {t('archive.retry')}
      </Button>
    ),
    after: (m: Message) => (
      <>
        {m.remaining && (
          <Button variant="plain" onClick={() => void more(m).catch(() => setFailure(true))}>
            {t('archive.more')}
          </Button>
        )}
        {!!m.sources?.length && <Sources keys={m.sources} scope={scope} go={go} />}
      </>
    ),
  }
}

function Hit({ m, scope, go, query, pending }: {
  m: Message; scope: Scope; go: (id: string) => void; query?: string; pending?: boolean
}) {
  const { t, i18n } = useTranslation('janus')
  const [invalid, setInvalid] = useState(false)
  const live = useRef(false)
  useEffect(() => {
    live.current = !pending
    return () => {
      live.current = false
    }
  }, [pending])
  const jump = async () => {
    const page = await window.electron.janusChat?.history?.({
      ...scope,
      kind: 'read',
      keys: [m.archived!],
      preview: true,
    })
    if (!live.current) return
    if (page?.items[0]?.archived === m.archived) go(m.id)
    else setInvalid(true)
  }
  if (invalid) return null
  const preview = replyPreview(m.content).replace(/(?:^|\s)[-*]\s+/g, ' ').trim().slice(0, 240)
  const term = query?.trim().toLowerCase()
  const at = term ? preview.toLowerCase().indexOf(term) : -1
  return (
    <Button variant="plain" className={styles.hit} disabled={pending} onClick={() => void jump().catch(() => setInvalid(true))}>
      <span>
        {m.role === 'user' ? t('topics.you') : 'SuperAgent'} · {new Date(m.timestamp).toLocaleString(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
      </span>
      <strong>{term && at >= 0 ? <>
        {preview.slice(0, at)}<mark>{preview.slice(at, at + term.length)}</mark>{preview.slice(at + term.length)}
      </> : preview}</strong>
    </Button>
  )
}

function Sources({ keys, scope, go }: { keys: string[]; scope: Scope; go: (id: string) => void }) {
  const [items, setItems] = useState<Message[]>([])
  const { t } = useTranslation('janus')
  useEffect(() => {
    let live = true
    setItems([])
    void window.electron.janusChat
      ?.history?.({ ...scope, kind: 'read', keys, preview: true })
      .then((p) => {
        if (live) setItems(p.items)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [scope, keys])
  if (!items.length) return null
  return (
    <details className={styles.sources}>
      <summary>{t('archive.sources', { count: items.length })}</summary>
      {items.map((m) => (
        <Hit key={m.archived} m={m} scope={scope} go={go} />
      ))}
    </details>
  )
}

export function HistoryFinder({ timeline }: { timeline: ReturnType<typeof useTranscriptWindow> }) {
  const { t } = useTranslation('janus')
  const navigation = useContext(RecordNavigation)
  const open = !!navigation?.search
  const setOpen = (value: boolean) => navigation?.show(value ? 'search' : undefined)
  const [query, setQuery] = useState(''),
    [day, setDay] = useState('')
  const [userOnly, setUserOnly] = useState(false),
    [error, setError] = useState(false)
  const { scope } = timeline
  const criteria = useMemo(() => ({ scope, query, userOnly, day }), [scope, query, userOnly, day])
  const [result, setResult] = useState<HistoryPage & { criteria: typeof criteria }>()
  const results = useRef<HTMLDivElement>(null)
  // Keep the list still while typing, but never reuse results across scopes.
  const data = result?.criteria.scope === scope ? result : undefined
  const pending = data?.criteria !== criteria
  const sequence = useRef(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const close = () => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  const request = (q: HistoryQuery) => window.electron.janusChat!.history!(q)
  const fetch = useCallback(
    async (before?: string) => {
      const token = ++sequence.current
      setError(false)
      try {
        const { scope, query, userOnly, day } = criteria
        const page = await request({ ...scope, kind: 'search', query, userOnly, day, before })
        if (token !== sequence.current) return
        if (!before && results.current) results.current.scrollTop = 0
        setResult(prev => ({ ...page, criteria, items: before ? [...(prev?.items ?? []), ...page.items] : page.items }))
      } catch {
        if (token === sequence.current) setError(true)
      }
    },
    [criteria],
  )
  useEffect(() => {
    if (!open) {
      setResult(undefined)
      setError(false)
      return
    }
    const timer = setTimeout(() => void fetch(), 150)
    const invalidate = () => {
      sequence.current++
    }
    return () => {
      invalidate()
      clearTimeout(timer)
    }
  }, [fetch, open])
  if (!window.electron.janusChat?.history) return null
  const filterCount = Number(userOnly) + Number(!!day)
  const searching = !!query.trim() || filterCount > 0
  return (
    <>
      {timeline.back && (
        <SuperAgentToolButton label={t('archive.back')} onClick={() => { close(); navigation?.read(); timeline.restore() }}>
          <Undo2 size={16} strokeWidth={1.7} />
          <span className={styles.restoreLabel}>{t('archive.back')}</span>
        </SuperAgentToolButton>
      )}
      <SuperAgentToolButton label={t('archive.title')} ref={trigger} aria-expanded={open}
        onKeyDown={event => {
          if (open && event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
        aria-haspopup="dialog" aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        <Search size={16} strokeWidth={1.7} />
      </SuperAgentToolButton>
      {open && (
        <RecordPanel kind="search" id={panelId} title={t('archive.title')} trigger={trigger}
          close={close} dismiss={() => setOpen(false)}>
          <div className={records.tools}>
            <RecordSearch label={t('archive.title')} placeholder={t('archive.placeholder')} value={query}
              change={setQuery} count={filterCount} maxLength={160}>
              <div className={styles.filters}>
                <label>
                  <SettingsCheckbox checked={userOnly} onChange={(e) => setUserOnly(e.target.checked)} />
                  {t('archive.user')}
                </label>
                <Input type="date" aria-label={t('archive.day')} value={day} onChange={(e) => setDay(e.target.value)} />
              </div>
            </RecordSearch>
          </div>
          <ScrollArea ref={results} axis="y" className={styles.results} aria-busy={pending && !error}>
            {error ? (
              <Button variant="plain" className={styles.action} onClick={() => void fetch()}>
                {t('archive.retry')}
              </Button>
            ) : (
              !pending && data?.items.length === 0 && <div className={records.empty} role="status">
                <h3>{t(searching ? 'archive.empty' : 'archive.noMessages')}</h3>
                <p>{t(searching ? 'archive.emptyHint' : 'archive.noMessagesHint')}</p>
              </div>
            )}
            {data?.items.map((m) => (
              <Hit
                key={m.archived}
                m={m}
                pending={pending}
                query={data.criteria.query}
                scope={scope}
                go={(id) => {
                  navigation?.read()
                  timeline.go(id)
                  close()
                }}
              />
            ))}
            {data?.next && (
              <Button variant="plain" disabled={pending} className={styles.action} onClick={() => void fetch(data.next)}>
                {t('archive.more')}
              </Button>
            )}
          </ScrollArea>
        </RecordPanel>
      )}
    </>
  )
}
