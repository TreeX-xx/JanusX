import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationItem } from '../../../../shared/conversation-display'
import type { ConversationHistoryText } from '../../../../shared/conversation-history'
import styles from '../ConversationHistoryBrowser.module.css'

/** Mounted by the open reasoning disclosure. See .agents/notes/workbench/long-session-performance.md */
export function ReasoningHistoryText({ terminalId, threadId, item }: {
  terminalId: string; threadId: string; item: ConversationItem
}) {
  const { t } = useTranslation('terminal')
  const [position, setPosition] = useState<{ offset: number; version?: string }>({ offset: 0 })
  const [body, setBody] = useState<ConversationHistoryText>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const { id, turnId } = item
  useEffect(() => {
    let current = true
    async function load() {
      try {
        const result = await window.electron.terminal.conversationHistory?.(terminalId, {
          type: 'text', threadId, itemId: id, turnId, ...position,
        })
        if (!current) return
        if (result?.type !== 'text' || result.threadId !== threadId || result.itemId !== id) {
          setStatus('error')
          return
        }
        setBody(result)
        setStatus('ready')
      } catch {
        if (current) setStatus('error')
      }
    }
    void load()
    return () => { current = false }
  }, [terminalId, threadId, id, turnId, position])

  function read(offset: number, version?: string) {
    setStatus('loading')
    setPosition({ offset, version })
  }
  return <>
    <pre key={body?.offset ?? 0}>{body?.text ?? item.text}</pre>
    {status === 'loading' && <p role="status">{t('conversation.historyLoading')}</p>}
    {status === 'error' && <p role="alert">{t('conversation.historyUnavailable')} <button type="button"
      onClick={() => read(0)}>{t('conversation.historyRetry')}</button></p>}
    {body && (body.previousOffset !== null || body.nextOffset !== null) && <nav className={styles.pagination} aria-label={t('conversation.fullContent')}>
      <button type="button" disabled={status !== 'ready' || body.previousOffset === null}
        onClick={() => read(body.previousOffset!, body.version)}>{t('conversation.previousContent')}</button>
      <span>{t('conversation.contentRange', { start: body.offset + 1, end: body.offset + body.text.length, total: body.total })}</span>
      <button type="button" disabled={status !== 'ready' || body.nextOffset === null}
        onClick={() => read(body.nextOffset!, body.version)}>{t('conversation.nextContent')}</button>
    </nav>}
  </>
}
