// weave:agent-superagent-work-items
import { Button } from '@janusx/ui'
import { ArrowUpRight, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { WorkerInboxItem } from '../../../../shared/ipc/superagent'
import { inboxPhase, useSuperAgentUIStore } from '../../stores/superagent-ui'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './TaskManager.module.css'

/** Keep separate receipts for multiple events on the same work. */
export function WorkerInbox({ items, compact }: { items: WorkerInboxItem[]; compact: boolean }) {
  const { t } = useTranslation('janus')
  const presentation = useSuperAgentPresentation()
  if (!items.length) return null
  return <div className={styles.notices} data-worker-inbox="">
    {items.map(item => <div key={item.id} data-inbox-kind={item.kind}>
      {item.kind !== 'ready' && item.summary && <details open={!compact}>
        <summary>{t(`superagent.phase.${inboxPhase(item)}`)}</summary>
        <p>{item.summary}</p>
      </details>}
      <div>
        <Button variant="plain" onClick={() => presentation?.focusWork(item.workspaceId, item.workId)}>
          <ArrowUpRight size={14} />{t('superagent.locateWork')}
        </Button>
        <Button variant="plain" onClick={() => useSuperAgentUIStore.getState().readInbox([item.id])}>
          <Check size={14} />{t('superagent.markInboxRead')}
        </Button>
      </div>
    </div>)}
  </div>
}
