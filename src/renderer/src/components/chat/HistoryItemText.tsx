import { ScrollArea } from '@janusx/ui'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationItem } from '../../../../shared/conversation-display'
import type { ConversationHistoryRequest, ConversationHistoryResult, ConversationHistoryText } from '../../../../shared/conversation-history'
import styles from '../ConversationHistoryBrowser.module.css'

export type HistoryTextPosition = { offset: number; version?: string }
export const HistoryTextPositions = createContext<Map<string, HistoryTextPosition> | null>(null)
export const HistoryReader = createContext<((request: ConversationHistoryRequest) => Promise<ConversationHistoryResult>) | null>(null)

/** Only an explicitly opened record reads native text. Unmounting releases its chunk. */
export function HistoryItemText({ terminalId, threadId, item, renderText }: {
  terminalId: string; threadId: string; item: ConversationItem; renderText?(text: string): ReactNode
}) {
  const { t } = useTranslation('terminal')
  const positions = useContext(HistoryTextPositions)
  const reader = useContext(HistoryReader)
  const [position, setPosition] = useState<HistoryTextPosition>(() => positions?.get(item.id) ?? { offset: 0 })
  const [body, setBody] = useState<ConversationHistoryText>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const { id, turnId } = item
  useEffect(() => {
    let current = true
    async function load() {
      try {
        const request = { type: 'text' as const, threadId, itemId: id, turnId, ...position }
        const result = await (reader ? reader(request) : window.electron.terminal.conversationHistory?.(terminalId, request))
        if (!current) return
        if (result?.type !== 'text' || result.threadId !== threadId || result.itemId !== id) {
          setStatus('error')
          return
        }
        setBody(result)
        if (result.offset) positions?.set(id, { offset: result.offset, version: result.version })
        else positions?.delete(id)
        setStatus('ready')
      } catch {
        if (current) setStatus('error')
      }
    }
    void load()
    return () => { current = false }
  }, [terminalId, threadId, id, turnId, position, positions, reader])

  function read(offset: number, version?: string) {
    setStatus('loading')
    setPosition({ offset, version })
  }
  const text = body?.text ?? (item.text || item.files?.map(file => file.path + '\n' + file.diff).join('\n\n') || '')
  // A native chunk can start inside a code fence or link. Show its literal text at those boundaries.
  const paged = body && (body.previousOffset !== null || body.nextOffset !== null)
  return <>
    {renderText ? <ScrollArea key={body?.offset ?? 0} className={styles.original} tabIndex={0} aria-label={t('conversation.fullContent')} data-history-text-offset={body?.offset}>
      {paged ? <div className={styles.sectionText}>{text}</div> : renderText(text)}
    </ScrollArea> : <ScrollArea as="pre" key={body?.offset ?? 0} data-history-text-offset={body?.offset}>{text}</ScrollArea>}
    {status === 'loading' && <p role="status">{t('conversation.historyLoading')}</p>}
    {status === 'error' && <p role="alert">{t('conversation.historyUnavailable')} <button type="button"
      onClick={() => read(0)}>{t('conversation.historyRetry')}</button></p>}
    {paged && <nav className={styles.pagination} aria-label={t('conversation.fullContent')}>
      <button type="button" disabled={status !== 'ready' || body.previousOffset === null}
        onClick={() => read(body.previousOffset!, body.version)}>{t('conversation.previousContent')}</button>
      <span>{t('conversation.contentRange', { start: body.offset + 1, end: body.offset + body.text.length, total: body.total })}</span>
      <button type="button" disabled={status !== 'ready' || body.nextOffset === null}
        onClick={() => read(body.nextOffset!, body.version)}>{t('conversation.nextContent')}</button>
    </nav>}
  </>
}
