import { Globe } from 'lucide-react'
import type { ConversationEngine, ConversationItem } from '../../../../shared/conversation-display'
import { browserCompletionPrefix, browserCompletionTitle } from '../../../../shared/codex-browser-completion'
import styles from '../AgentSessionPane.module.css'

type BrowserCompletion = { state: 'streaming' } | { state: 'completed'; title: string }

// Browser completion in the Codex output stream: .agents/notes/workbench/conversation/terminal-dialog-dual-mode.md
export function codexBrowserCompletion(item: ConversationItem | undefined, engine: ConversationEngine): BrowserCompletion | undefined {
  if (engine !== 'codex' || item?.type !== 'agentMessage' || item.phase !== 'commentary' || item.truncated) return
  const text = item.text.trimEnd()
  if (item.status === 'inProgress' && !/[\r\n]/.test(text) && (browserCompletionPrefix.startsWith(text) || text.startsWith(browserCompletionPrefix))) {
    return { state: 'streaming' }
  }
  if (item.status !== 'completed' || !text.startsWith(browserCompletionPrefix)) return
  const title = browserCompletionTitle(text)
  if (title) return { state: 'completed', title }
}

export function ConversationBrowserCompletion({ title }: { title: string }) {
  return <p className={styles.browserCompletion} data-browser-completion="" role="status">
    <Globe size={14} aria-hidden="true" /><span>{title}</span>
  </p>
}
