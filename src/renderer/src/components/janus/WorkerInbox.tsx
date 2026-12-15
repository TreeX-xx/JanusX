// Note: .agents/notes/agent/superagent/superagent-interface.md
import { Button } from '@janusx/ui'
import { Check, ChevronRight, Inbox } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { inboxPhase, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import { WorkerReportCard } from './WorkerReportCard'
import styles from './SuperAgentWork.module.css'

export function WorkerInbox({ workspaces }: { workspaces: { id: string; label: string }[] }) {
  const { t } = useTranslation('janus')
  const presentation = useSuperAgentPresentation()
  const [expanded, setExpanded] = useState(true)
  const [limit, setLimit] = useState(3)
  const inbox = useSuperAgentUIStore(state => state.inbox)
  const failures = useSuperAgentUIStore(state => state.inboxErrors)
  const labels = new Map(workspaces.map(row => [row.id, row.label]))
  const items = inbox.filter(row => row.readAt === undefined && labels.has(row.workspaceId))
    .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
  const errors = failures.filter(id => labels.has(id))
  if (!items.length && !errors.length) return null
  return <details open={expanded} className={styles.inbox} data-worker-inbox="">
    <summary onClick={event => { event.preventDefault(); setExpanded(value => !value) }}>
      <ChevronRight size={14} aria-hidden="true" /><Inbox size={15} aria-hidden="true" />
      {t('superagent.inbox')} <strong>{items.length}</strong>
    </summary>
    {errors.map(id => <div key={id} role="alert">
      <span>{labels.get(id)} · {t('superagent.inboxError')}</span>
      <Button variant="plain" onClick={() => useSuperAgentUIStore.getState().retryInbox(id)}>{t('superagent.retryContent')}</Button>
    </div>)}
    {items.slice(0, limit).map(item => <article key={item.id} data-inbox-kind={item.kind}>
      <small>{labels.get(item.workspaceId)} · {t(`superagent.phase.${inboxPhase(item)}`)}</small>
      <strong>{item.title}</strong>
      {item.summary && <p className={styles.preview}>{item.summary}</p>}
      <footer>
        {item.resourceId && <WorkerReportCard title={item.title} summary={item.summary} workspaceId={item.workspaceId}
          workId={item.workId} resourceId={item.resourceId} buttonOnly="icon" />}
        <Button variant="plain" onClick={() => presentation?.focusWork(item.workspaceId, item.workId)}>{t('superagent.locateWork')}</Button>
        <Button variant="plain" onClick={() => useSuperAgentUIStore.getState().readInbox([item.id])}>
          <Check size={13} aria-hidden="true" />{t('superagent.markInboxRead')}
        </Button>
      </footer>
    </article>)}
    {items.length > limit && <Button variant="plain" onClick={() => setLimit(count => count + 10)}>{t('superagent.more')}</Button>}
  </details>
}
