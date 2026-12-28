import { ChevronRight } from 'lucide-react'
import { useContext, useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationEngine, ConversationItem } from '../../../shared/conversation-display'
import type { ConversationHistoryItem } from '../../../shared/conversation-history'
import { summarizeWork } from '../../../shared/work-output'
import type { HistoryRow } from '../lib/conversation-history-rows'
import { MarkdownContent } from './chat/ChatContent'
import { codexBrowserCompletion, ConversationBrowserCompletion } from './chat/ConversationBrowserCompletion'
import { ConversationToolCall } from './chat/ConversationToolCall'
import { HistoryItemText } from './chat/HistoryItemText'
import { DisclosureState, useHistoryDisclosure } from './chat/VirtualHistory'
import { ConversationPrompt } from './ConversationPrompt'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { ConversationMessageActions } from './ConversationMessageActions'
import turnStyles from './AgentSessionPane.module.css'
import styles from './ConversationHistoryBrowser.module.css'

interface ReaderContext {
  terminalId: string
  threadId: string
  workspacePath?: string
}

export function HistoryMessageText({ item, ...context }: ReaderContext & { item: ConversationItem }) {
  const { t } = useTranslation('terminal')
  const [open, setOpen] = useHistoryDisclosure('text:' + item.id, false)
  const bodyId = useId()
  const renderText = (text: string) => item.type === 'userMessage'
    ? <ConversationPrompt text={text} workspacePath={context.workspacePath} />
    : <MarkdownContent reply content={text} workspacePath={context.workspacePath} variant="conversation" />
  if (!item.truncated) return renderText(item.text)
  return <>
    <div id={bodyId}>{open ? <HistoryItemText {...context} item={item} renderText={renderText} />
      : <div className={styles.excerpt}>{item.text.slice(0, 500).trimEnd()}…</div>}</div>
    <button type="button" className={styles.textToggle} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)}>
      {t(open ? 'conversation.collapseMessage' : 'conversation.expandMessage')}<ChevronRight size={12} aria-hidden="true" />
    </button>
  </>
}

function HistoryActivity({ row, openFile, ...context }: ReaderContext & { row: HistoryRow; openFile(path: string): void }) {
  const { t } = useTranslation('terminal')
  const choices = useContext(DisclosureState)
  const [open, setOpen] = useHistoryDisclosure('activity', row.items.some(item => choices?.get(item.id)))
  const first = row.items[0]
  const tool = (item: ConversationHistoryItem) => <ConversationToolCall item={item} openFile={openFile}
    expandedText={item.truncated ? <HistoryItemText {...context} item={item} />
      : item.type === 'reasoning' ? <MarkdownContent content={item.text} workspacePath={context.workspacePath} variant="conversation" /> : undefined} />
  if (row.items.length === 1 && first.type !== 'agentMessage') return tool(first)

  const summary = summarizeWork(row.items)
  return <details className={styles.activity} open={open}>
    <summary aria-expanded={open} onClick={event => { event.preventDefault(); setOpen(!open) }}>
      <ChevronRight size={14} aria-hidden="true" />
      <span>{t(row.items.length === 1 ? 'conversation.historyProgress' : 'conversation.historyActivity')}</span>
      {row.items.length > 1 && <span className={styles.count}>{t('conversation.work.count', { count: row.items.length })}</span>}
      {!!summary.failed && <span className={styles.failed}>{t('conversation.work.failures', { count: summary.failed })}</span>}
      {!!summary.rejected && <span className={styles.failed}>{t('conversation.work.rejections', { count: summary.rejected })}</span>}
      {!!summary.interrupted && <span>{t('conversation.work.interruptions', { count: summary.interrupted })}</span>}
    </summary>
    {open && <div className={styles.activityBody}>{row.items.map(item => <div key={item.id} data-history-detail={item.id}>
      {item.type === 'agentMessage' ? <div className={styles.progress} data-side-source="reply" data-side-item={item.id} data-side-turn={item.turnId}>
        {row.items.length === 1 && item.truncated ? <HistoryItemText {...context} item={item}
          renderText={text => <MarkdownContent reply content={text} workspacePath={context.workspacePath} variant="conversation" />} />
          : <HistoryMessageText item={item} {...context} />}
      </div> : tool(item)}
    </div>)}</div>}
  </details>
}

export function ConversationHistoryRow({ row, engine, openFile, children, forkable = true, ...context }: ReaderContext & {
  row: HistoryRow; engine: ConversationEngine; openFile(path: string): void; children?: ReactNode; forkable?: boolean
}) {
  const { t } = useTranslation('terminal')
  const item = row.items[0]
  const completion = codexBrowserCompletion(item, engine)
  const user = item.type === 'userMessage'
  const reply = item.type === 'agentMessage' && !row.process && !completion
  let content: ReactNode
  if (row.process) content = <HistoryActivity row={row} openFile={openFile} {...context} />
  else if (completion?.state === 'completed') content = <ConversationBrowserCompletion title={completion.title} />
  else if (user) content = <div className={turnStyles.userMessage} data-user-message={item.id} aria-label={t('conversation.historyUser')}>
    <div className={turnStyles.user}><HistoryMessageText item={item} {...context} /></div>
  </div>
  else if (reply) content = <div className={turnStyles.answer}>
    <div className={turnStyles.answerIdentity}><TerminalPresetIcon preset={engine} style={{ width: 14, height: 14 }} /><span>{t(`provider.${engine}`)}</span></div>
    <HistoryMessageText item={item} {...context} />
    <ConversationMessageActions item={item} forkable={forkable} />
  </div>
  else if (item.type === 'error' || item.type === 'turnError') content = <div className={styles.failure}>
    <strong>{t('conversation.notice.failure')}</strong><HistoryMessageText item={item} {...context} />
  </div>
  return <article className={styles.row} data-history-item={item.id} data-side-item={item.id} data-side-turn={item.turnId}
    data-side-source={user ? 'message' : reply ? 'reply' : undefined}>
    {content}{children}
  </article>
}
