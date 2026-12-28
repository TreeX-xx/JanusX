import { Button, ScrollArea } from '@janusx/ui'
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ChevronDown, ChevronUp, History, LoaderCircle } from 'lucide-react'
import type { ConversationEngine } from '../../../shared/conversation-display'
import type { ConversationHistoryPage, ConversationHistoryRequest, ConversationHistoryText } from '../../../shared/conversation-history'
import { VirtualHistory, type HistoryDisclosureStates, type HistoryNavigation } from './chat/VirtualHistory'
import { ConversationNavigation, type NavigationInput } from './ConversationNavigation'
import { MarkdownContent } from './chat/ChatContent'
import { conversationHistoryRows, type HistoryRow } from '../lib/conversation-history-rows'
import { ConversationHistoryRow } from './ConversationHistoryRow'
import { HistoryItemText, HistoryReader, HistoryTextPositions, type HistoryTextPosition } from './chat/HistoryItemText'
import { ConversationPlanPanel, type OpenSubagent } from './ConversationPlanPanel'
import { ConversationFileChanges, ConversationFileChangesPanel, type ReviewPanelProps, type useTurnFilesPanel } from './ConversationFileChanges'
import { conversationFileChanges } from '../../../shared/conversation-file-changes'
import turnStyles from './AgentSessionPane.module.css'
import styles from './ConversationHistoryBrowser.module.css'

const WINDOW_PAGES = 3
type ReadingAnchor = { id: string; top: number; detail?: boolean }
type Page = { value: ConversationHistoryPage; cursor?: string }
export interface ConversationHistoryBookmark {
  cursor?: string; anchorId?: string; offset?: number; detail?: boolean
  item?: { id: string; turnId: string }; textOffset?: number; textVersion?: string
  disclosures: HistoryDisclosureStates; positions: Map<string, HistoryTextPosition>
}

function clearAnchor(bookmark: ConversationHistoryBookmark) {
  bookmark.anchorId = undefined
  bookmark.offset = undefined
  bookmark.cursor = undefined
  bookmark.detail = undefined
}

/** Explicit history entry and bounded pages: weave:workbench-long-session */
export const ConversationHistoryBrowser = memo(function ConversationHistoryBrowser({ terminalId, threadId, engine, workspacePath, bookmark, openFile, close, filePanel, review, children, onAgent, livePage, followKey, onFollowing }: {
  filePanel: ReturnType<typeof useTurnFilesPanel>; review: ReviewPanelProps; children?: ReactNode
  onAgent?: OpenSubagent; livePage?: ConversationHistoryPage; followKey?: number; onFollowing?(value: boolean): void
  terminalId: string; threadId: string; engine: ConversationEngine; workspacePath?: string; bookmark: ConversationHistoryBookmark; openFile(path: string): Promise<void>; close(): void
}) {
  const { t } = useTranslation('terminal')
  const reader = useContext(HistoryReader)
  const [pages, setPages] = useState<Page[]>(() => livePage && !bookmark.anchorId ? [{ value: livePage }] : [])
  const [loading, setLoading] = useState(false), [error, setError] = useState('')
  const [selected, setSelected] = useState(bookmark.item), [body, setBody] = useState<ConversationHistoryText>()
  const scroll = useRef<HTMLDivElement>(null), following = useRef(!!livePage && !bookmark.anchorId), locked = useRef(false), generation = useRef(0)
  const [away, setAway] = useState(!following.current)
  useEffect(() => { onFollowing?.(!away) }, [away, onFollowing])
  const lastFollow = useRef(followKey)
  const navigationRef = useRef<HistoryNavigation>(null)
  const anchor = useRef<ReadingAnchor>(), [pinned, setPinned] = useState<string>()
  const retry = useRef<() => void>(() => {})
  const items = useMemo(() => {
    const seen = new Set<string>()
    return pages.flatMap(page => page.value.items).filter(item => !seen.has(item.id) && !!seen.add(item.id))
  }, [pages])
  const selectedTurn = filePanel.selection?.turnId
  const changesByTurn = useMemo(() => conversationFileChanges(items), [items])
  const selectedChanges = selectedTurn ? changesByTurn.get(selectedTurn) : undefined
  const selectFiles = filePanel.select
  useLayoutEffect(() => {
    if (selectedTurn && (selected || !selectedChanges)) selectFiles(null)
  }, [selectedTurn, selectedChanges, selected, selectFiles])
  const plansByTurn = useMemo(() => new Map(pages.flatMap(page => page.value.plans ?? []).map(plan => [plan.turnId, plan])), [pages])
  const agents = useMemo(() => Array.from(new Map(pages.flatMap(page => page.value.subagents ?? []).map(agent => [agent.threadId, agent])).values()), [pages])
  const { positions, disclosures } = bookmark
  const { rows, rowForItem } = useMemo(() => conversationHistoryRows(items, engine, disclosures), [items, engine, disclosures])
  const { inputs, inputByRow } = useMemo(() => {
    const inputs: NavigationInput[] = [], inputByRow = new Map<string, NavigationInput>()
    for (const row of rows) {
      const item = row.items[0]
      if (item.type === 'userMessage') inputs.push({ ...item, rowKey: row.key })
      const prompt = inputs.at(-1)
      if (prompt) inputByRow.set(row.key, prompt)
    }
    return { inputs, inputByRow }
  }, [rows])
  useEffect(() => {
    if (pages.length) for (const id of positions.keys()) if (!rowForItem.has(id)) positions.delete(id)
  }, [pages, rowForItem, positions])
  const request = useCallback(async (value: ConversationHistoryRequest) => {
    if (reader) return reader(value)
    const api = window.electron.terminal.conversationHistory
    if (!api) throw new Error(t('conversation.historyUnavailable'))
    return api(terminalId, value)
  }, [terminalId, t, reader])
  const readPage = useCallback(async (cursor?: string | null, beforeItemId?: string): Promise<Page> => {
    const value = await request({ type: 'page', threadId, ...(cursor ? { cursor } : { beforeItemId }) })
    if (value.type !== 'page' || value.threadId !== threadId) throw new Error(t('conversation.historyUnavailable'))
    return { value, cursor: cursor ?? undefined }
  }, [request, threadId, t])
  const capture = () => {
    const host = scroll.current
    if (!host) return undefined
    const { top, bottom } = host.getBoundingClientRect()
    const visible = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect()
      return rect.bottom > top + 1 && rect.top < bottom
    }
    const node = Array.from(host.querySelectorAll<HTMLElement>('[data-history-item]')).find(visible)
    if (!node) return
    const detail = node.getBoundingClientRect().top < top && Array.from(node.querySelectorAll<HTMLElement>('[data-history-detail]')).find(visible)
    return detail ? { id: detail.dataset.historyDetail!, top: detail.getBoundingClientRect().top - top, detail: true }
      : { id: node.dataset.historyItem!, top: node.getBoundingClientRect().top - top }
  }
  const load = useCallback(async (direction: 'older' | 'newer' | 'initial') => {
    if (locked.current) return
    const cursor = direction === 'older' ? pages[0]?.value.olderCursor : direction === 'newer' ? pages.at(-1)?.value.newerCursor : bookmark.cursor
    if (direction !== 'initial' && !cursor) return
    navigationRef.current?.cancel()
    locked.current = true; setLoading(true); setError('')
    const epoch = generation.current
    retry.current = () => { void load(direction) }
    try {
      const page = await readPage(cursor, bookmark.anchorId)
      if (epoch !== generation.current) return
      const entryId = page.value.anchorId ?? bookmark.anchorId
      const initialPages = [page]
      // When live history starts exactly on a page boundary, actually reveal what came before it.
      if (direction === 'initial' && bookmark.offset === undefined && page.value.olderCursor && entryId === page.value.items[0]?.id) {
        initialPages.unshift(await readPage(page.value.olderCursor))
      }
      // Let the virtual viewport commit a scroll before capturing its visible row.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      if (epoch !== generation.current) return
      retry.current = () => {}
      const current = direction === 'initial' ? undefined : capture()
      const entryTop = bookmark.offset ?? Math.round((scroll.current?.clientHeight ?? 0) * 0.65)
      anchor.current = current ?? (entryId ? { id: entryId, top: entryTop, detail: bookmark.detail } : undefined)
      setPinned(anchor.current?.id)
      setPages(previous => direction === 'initial' ? initialPages
        : direction === 'older' ? [page, ...previous].slice(0, WINDOW_PAGES) : [...previous, page].slice(-WINDOW_PAGES))
    } catch (cause) { if (epoch === generation.current) setError(String(cause)) }
    finally { if (epoch === generation.current) { locked.current = false; setLoading(false) } }
  }, [pages, bookmark, readPage])
  const loadText = useCallback(async (item: { id: string; turnId: string }, offset = 0, version?: string) => {
    if (locked.current) return
    locked.current = true; setLoading(true); setError(''); setSelected({ id: item.id, turnId: item.turnId })
    const epoch = generation.current
    retry.current = () => { void loadText(item) }
    try {
      const result = await request({ type: 'text', threadId, itemId: item.id, turnId: item.turnId, offset, ...(version ? { version } : {}) })
      if (epoch !== generation.current) return
      if (result.type !== 'text' || result.threadId !== threadId || result.itemId !== item.id) throw new Error(t('conversation.historyUnavailable'))
      retry.current = () => {}
      bookmark.item = { id: item.id, turnId: item.turnId }; bookmark.textOffset = result.offset; bookmark.textVersion = result.version
      setBody(result); if (scroll.current) scroll.current.scrollTop = 0
    } catch (cause) { if (epoch === generation.current) setError(String(cause)) }
    finally { if (epoch === generation.current) { locked.current = false; setLoading(false) } }
  }, [request, threadId, t, bookmark])
  useEffect(() => {
    const epoch = ++generation.current
    locked.current = false
    if (!livePage) scroll.current?.focus({ preventScroll: true })
    queueMicrotask(() => {
      if (generation.current !== epoch) return
      if (bookmark.item) void loadText(bookmark.item, bookmark.textOffset, bookmark.textVersion)
      else if (!livePage || bookmark.anchorId) void load('initial')
    })
    return () => { generation.current = epoch + 1; locked.current = false }
    // Bookmark is an entry position, not a reason to restart an active reader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminalId, threadId])
  // A live child follows its tail until the reader moves away. Native history
  // pagination then owns the viewport, just as it does for the main thread.
  const toLatest = () => {
    if (!livePage) return
    generation.current++
    locked.current = false
    anchor.current = undefined
    setLoading(false); setPinned(undefined); setError('')
    clearAnchor(bookmark)
    following.current = true
    setAway(false)
    setPages([{ value: livePage }])
  }
  useLayoutEffect(() => {
    if (!livePage) return
    if (lastFollow.current !== followKey) {
      lastFollow.current = followKey
      toLatest()
    } else if (following.current && !locked.current && pages.at(-1)?.value !== livePage) {
      setPages([{ value: livePage }])
    }
    // A new live tail or a successful direct message can move the viewport.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePage, followKey])
  useLayoutEffect(() => {
    const saved = anchor.current, host = scroll.current
    if (!saved || !host || selected) return
    let frame = 0, attempts = 0
    const restore = () => {
      const id = CSS.escape(saved.id)
      const owner = rowForItem.get(saved.id)
      const node = (saved.detail && host.querySelector<HTMLElement>(`[data-history-detail="${id}"]`))
        || host.querySelector<HTMLElement>(`[data-history-item="${id}"]`)
        || (owner && host.querySelector<HTMLElement>(`[data-history-key="${CSS.escape(owner)}"]`))
      if (node) host.scrollTop += node.getBoundingClientRect().top - host.getBoundingClientRect().top - saved.top
      if (++attempts < 3) frame = requestAnimationFrame(restore)
      else { anchor.current = undefined; setPinned(undefined) }
    }
    restore()
    return () => cancelAnimationFrame(frame)
  }, [rowForItem, selected])
  const remember = () => {
    if (selected || anchor.current) return
    const current = capture()
    if (!current) return
    const page = pages.find(row => row.value.items.some(item => item.id === current.id))
    bookmark.cursor = page?.cursor; bookmark.anchorId = current.id; bookmark.offset = current.top; bookmark.detail = current.detail
  }
  const loadEarlier = () => {
    if (livePage) {
      following.current = false
      setAway(true)
      remember()
    }
    void load('older')
  }
  const older = pages[0]?.value.olderCursor, newer = pages.at(-1)?.value.newerCursor
  const partialTurn = (turnId: string) => (!!older && items[0]?.turnId === turnId) || (!!newer && items.at(-1)?.turnId === turnId)
  const back = () => {
    if (!bookmark.anchorId && selected) { bookmark.anchorId = selected.id; bookmark.offset = 12 }
    bookmark.item = undefined; bookmark.textOffset = undefined; bookmark.textVersion = undefined
    anchor.current = bookmark.anchorId ? { id: bookmark.anchorId, top: bookmark.offset ?? 12 } : undefined
    setPinned(anchor.current?.id); setSelected(undefined); setBody(undefined); setError('')
    if (!pages.length) void load('initial')
  }
  const render = (row: HistoryRow) => {
    const turnId = row.items[0].turnId
    const plan = row.endsTurn ? plansByTurn.get(turnId) : undefined
    const tasks = row.endsTurn && onAgent ? agents.filter(agent => agent.parentTurnId === turnId) : undefined
    const changes = row.endsTurn ? changesByTurn.get(turnId) : undefined
    const doc = row.planDocument
    return <ConversationHistoryRow row={row} engine={engine} terminalId={terminalId} threadId={threadId} workspacePath={workspacePath} openFile={openFile} forkable={!livePage}>
      {(plan || doc || !!tasks?.length || changes) && <div className={turnStyles.turnAttachments}>
        {(plan || doc || !!tasks?.length) && <ConversationPlanPanel turnId={turnId} plan={plan} agents={tasks} onAgent={onAgent} document={doc?.truncated ? undefined : doc?.text} connection="ready"
          historical workspacePath={workspacePath} readMore={doc?.truncated && <HistoryItemText terminalId={terminalId} threadId={threadId} item={doc}
            renderText={text => <MarkdownContent content={text} variant="conversation" workspacePath={workspacePath} />} />} />}
        {changes && <ConversationFileChanges turnId={turnId} files={changes.files} incomplete={changes.incomplete || partialTurn(turnId)} panel={filePanel} />}
      </div>}
    </ConversationHistoryRow>
  }
  return <div className={styles.browser} data-conversation-history-browser="" data-page-count={pages.length}
    aria-busy={loading || Boolean(pinned) || undefined}>
    {!livePage && <header className={styles.header}>
      <div>{selected ? <button type="button" disabled={loading} onClick={back}><ArrowLeft size={14} />{t('conversation.historyBack')}</button> : <History size={15} aria-hidden="true" />}
        <h2>{t(selected ? 'conversation.fullContent' : 'conversation.fullHistory')}</h2>
        {loading && <LoaderCircle size={14} className={styles.spinner} aria-label={t('conversation.historyLoading')} />}</div>
      <button type="button" onClick={close}><ArrowDown size={14} aria-hidden="true" />{t('conversation.historyLatest')}</button>
    </header>}
    {error && <div className={styles.error} role="alert">{error}<button type="button" disabled={loading} onClick={() => retry.current()}>{t('conversation.historyRetry')}</button></div>}
    <div className={turnStyles.readingArea}>
      <ScrollArea className={turnStyles.scroll} ref={scroll} role="region" aria-label={t(selected ? 'conversation.fullContent' : 'conversation.fullHistory')} tabIndex={0} onScroll={() => {
        const host = scroll.current
        if (livePage && host && !anchor.current && !locked.current) {
          following.current = !newer && !navigationRef.current?.isLocating() && host.scrollHeight - host.scrollTop - host.clientHeight < 4
          setAway(!following.current)
          if (following.current) {
            clearAnchor(bookmark)
            if (pages.at(-1)?.value !== livePage) setPages([{ value: livePage }])
            return
          }
        }
        remember()
        if (!host || loading || error || selected || anchor.current || navigationRef.current?.isLocating()) return
        if (host.scrollTop < 100 && older) void load('older')
        else if (host.scrollHeight - host.scrollTop - host.clientHeight < 100 && newer) void load('newer')
      }}><div className={turnStyles.content}>
        {selected ? body && <pre className={styles.text} data-history-text-offset={body.offset} data-side-item={selected.id} data-side-turn={selected.turnId} data-side-source="message">{body.text}</pre> : <>
          <div className={styles.boundary}>{older ? <button type="button" disabled={loading} onClick={loadEarlier}><ChevronUp size={14} aria-hidden="true" />{t('conversation.loadEarlier')}</button> : !livePage && pages.length > 0 && t('conversation.historyBeginning')}</div>
          {pages.length > 0 && <HistoryTextPositions.Provider value={positions}>
            <VirtualHistory navigationRef={navigationRef} items={rows} itemKey={row => row.key} renderItem={render} scrollRef={scroll} following={following}
              pinnedKey={pinned ? rowForItem.get(pinned) : undefined} disclosureStates={disclosures} />
          </HistoryTextPositions.Provider>}
          <div className={styles.boundary}>{newer && <button type="button" disabled={loading} onClick={() => void load('newer')}><ChevronDown size={14} aria-hidden="true" />{t('conversation.loadNewer')}</button>}</div>
        </>}
      </div></ScrollArea>
      {!selected && !loading && !pinned && <ConversationNavigation items={inputs} inputByRow={inputByRow}
        scrollRef={scroll} navigationRef={navigationRef} following={following} />}
      {livePage && away && <Button variant="plain" type="button" className={turnStyles.latest}
        aria-label={t('conversation.latest')} title={t('conversation.latest')} onClick={toLatest}><ArrowDown size={16} aria-hidden="true" /></Button>}
      {!selected && selectedTurn && selectedChanges && <ConversationFileChangesPanel key={selectedTurn} panel={filePanel} turnId={selectedTurn} {...review}
        files={selectedChanges.files} incomplete={selectedChanges.incomplete || partialTurn(selectedTurn)}
        openFile={openFile} />}
      {children}
    </div>
    {selected && body && (body.previousOffset !== null || body.nextOffset !== null) && <nav className={styles.pagination} aria-label={t('conversation.fullContent')}><button type="button" disabled={loading || body.previousOffset === null} onClick={() => void loadText(selected, body.previousOffset!, body.version)}>{t('conversation.previousContent')}</button>
      <span>{t('conversation.contentRange', { start: body.total ? body.offset + 1 : 0, end: body.offset + body.text.length, total: body.total })}</span>
      <button type="button" disabled={loading || body.nextOffset === null} onClick={() => void loadText(selected, body.nextOffset!, body.version)}>{t('conversation.nextContent')}</button></nav>}
  </div>
})
