import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, CircleAlert, Clock3, Code2, Layers, LoaderCircle, MessageSquare, Terminal } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { conversationFileChanges } from '../../../../shared/conversation-file-changes'
import { DiffCounts } from '../shared/DiffCounts'
import { toolAction } from '../chat/tool-presentation'
import type { BoardItem } from './workerBoard'
import styles from './SuperAgentBoard.module.css'

// weave:agent-superagent-entry — both views use the same execution and turn boundary.
export function currentWorkerTurn({ view, node, state }: BoardItem) {
  const worker = view?.worker
  const execution = node?.executionId ?? view?.detail.work.latestExecutionId
  if (!worker || worker.restored || (execution && execution !== worker.executionId)) return
  const turnId = worker.conversation.turnId ?? (state === 'done' || state === 'checking' || (state === 'blocked' && worker.phase === 'idle')
    ? worker.conversation.items.at(-1)?.turnId : undefined)
  return turnId ? { worker, turnId } : undefined
}

export function WorkerViews({ details, select }: { details: boolean; select(value: boolean): void }) {
  const { t } = useTranslation('janus')
  return <div className={styles.views} role="group" aria-label={t('board.views')}>
    <Button variant="plain" type="button" aria-pressed={details} onClick={() => select(true)}>
      <Layers size={13} />{t('board.details')}
    </Button>
    <Button variant="plain" type="button" aria-pressed={!details} onClick={() => select(false)}>
      <MessageSquare size={13} />{t('board.native')}
    </Button>
  </div>
}

export function WorkerDetails({ item, children }: { item: BoardItem; children: ReactNode }) {
  const { t } = useTranslation('terminal')
  const current = currentWorkerTurn(item)
  const entries = current?.worker.conversation.items.filter(row => row.turnId === current.turnId && row.type !== 'userMessage') ?? []
  const changes = current && conversationFileChanges(entries).get(current.turnId)
  const plan = current?.worker.conversation.plans?.filter(row => row.turnId === current.turnId).at(-1)
  const events = entries.filter(row => !['agentMessage', 'reasoning', 'plan'].includes(row.type))
  const active = current && !current.worker.stopConfirmed && current.worker.conversation.connection === 'ready'
    && ['starting', 'running', 'waiting'].includes(current.worker.phase) && item.state !== 'done'
  return <div className={styles.inspection} data-worker-details="">
    <section>{children}</section>
    {(changes || plan?.steps.length || events.length) ? <aside>
      {changes?.files.map((file, index) => <details key={file.path} className={styles.patch} open={index === 0}>
        <summary><Code2 size={14} /><span title={file.path}>{file.path}</span>
          {file.countsKnown && <DiffCounts additions={file.additions} deletions={file.deletions} />}
        </summary>
        <ScrollArea as="pre">{file.patches.map((patch, n) => <code key={n}>{patch.split('\n').map((line, i) =>
          <span key={i} data-line={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : undefined}>{line}{'\n'}</span>)}</code>)}</ScrollArea>
      </details>)}
      {changes?.incomplete && <small>{t('conversation.truncated')}</small>}
      <h4><Terminal size={14} />{t('conversation.workLog')}</h4>
      {plan?.steps.map((step, i) => <div key={i} className={styles.activity} data-completed={step.status === 'completed' || undefined}>
        {step.status === 'completed' ? <Check size={14} /> : active && step.status === 'inProgress' ? <LoaderCircle size={14} /> : <Clock3 size={14} />}
        <span>{step.step}</span>
      </div>)}
      {events.map(row => {
        const running = active && ['inProgress', 'running', 'requested'].includes(row.status)
        const failed = ['failed', 'rejected', 'error'].includes(row.status) || ['error', 'turnError'].includes(row.type)
        const Icon = failed ? CircleAlert : running ? LoaderCircle : row.status === 'completed' ? Check : Clock3
        const target = row.activity || row.files?.map(file => file.path).join(', ') || row.text.split('\n', 1)[0]
        return <div key={row.id} className={styles.activity} data-failed={failed || undefined} data-completed={row.status === 'completed' || undefined}>
          <Icon size={14} /><span>{failed ? t('conversation.state.failed') : t(`conversation.toolAction.${toolAction(row.type)}`)}
            {target && <code title={target}>{target}</code>}
          </span>
        </div>
      })}
    </aside> : null}
  </div>
}
