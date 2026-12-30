import { Fragment, memo, useState } from 'react'
import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { openFileForReading } from '@/lib/file-utils'
import type { SuperAgentWorkerSnapshot } from '../../../../shared/superagent-worker'
import type { ConversationItem } from '../../../../shared/conversation-display'
import { internalWorkerEvent, workerAnswerItems } from '../../../../shared/worker-reply'
import { conversationOutputGroups, isFinalAnswer } from '../../../../shared/conversation-output'
import { ConversationNotice } from '../ConversationNotice'
import { ConversationPlanPanel } from '../ConversationPlanPanel'
import { TerminalPresetIcon } from '../ui/TerminalPresetIcon'
import { MarkdownContent } from '../chat/ChatContent'
import { codexBrowserCompletion, ConversationBrowserCompletion } from '../chat/ConversationBrowserCompletion'
import { ConversationToolCall } from '../chat/ConversationToolCall'
import { WorkDisclosure, WorkDisclosureScope } from '../chat/WorkDisclosure'
import styles from './SuperAgentBoard.module.css'

// weave:agent-superagent-entry — the native turn belongs to this execution.
// Its user messages contain the dispatch envelope. Only the work details may show it.
export const WorkerTurnOutput = memo(function WorkerTurnOutput({ worker, turnId, done, goal, workspacePath, native, reading }: {
  worker: SuperAgentWorkerSnapshot; turnId: string; done: boolean; goal: string; workspacePath?: string; native?: boolean; reading?: boolean
}) {
  const { t } = useTranslation('janus')
  const [fileError, setFileError] = useState('')
  const { conversation } = worker
  const live = !done && !worker.stopConfirmed && conversation.turnId === turnId &&
    conversation.connection === 'ready' && ['starting', 'running', 'waiting'].includes(worker.phase)
  const entries = conversation.items.filter(item => item.turnId === turnId && item.type !== 'userMessage' && !internalWorkerEvent(item))
  const plan = conversation.plans?.filter(row => row.turnId === turnId).at(-1)
  const document = entries.filter(item => item.type === 'plan' && item.text).at(-1)
  const changed = native ? [] : [...new Set(entries.flatMap(item => item.files?.map(file => file.path) ?? []))]
  const firstEdit = native && entries.find(item => item.type === 'fileChange' && item.status === 'completed' && item.files?.length)
  const final = done && !native && !reading ? new Set(workerAnswerItems(conversation.items, turnId)) : undefined
  const output = entries.filter(item => {
    if (item.type === 'plan') return false
    if (item.type !== 'agentMessage') return true
    return !!item.text.trim()
  }).map(item => {
    if (!live && ['inProgress', 'running', 'requested'].includes(item.status)) return { ...item, status: 'interrupted' }
    if (final && item.type === 'agentMessage' && !item.phase && !final.has(item)) return { ...item, phase: 'commentary' as const }
    return item
  })
  const fold = !reading && (done || (conversation.engine === 'codex' && !live && output.some(isFinalAnswer)))
  const groups = native ? [] : conversationOutputGroups(output, live ? turnId : null, fold)
  if (!output.length && !plan && !document) return done ? null : <p className={styles.goal}>{native ? t('board.awaitOutput') : goal}</p>

  const openFile = async (path: string) => {
    setFileError('')
    if (!workspacePath) return
    const absolute = /^(?:[a-z]:[\\/]|[\\/])/i.test(path)
    const resolved = absolute ? path : workspacePath.replace(/[\\/]+$/, '') + '/' + path
    try {
      const result = await openFileForReading(resolved, workspacePath)
      if (result?.error) setFileError(result.error)
    } catch (error) { setFileError(String(error)) }
  }
  function renderItem(item: ConversationItem) {
    const completion = codexBrowserCompletion(item, conversation.engine)
    if (completion) return completion.state === 'completed' ? <ConversationBrowserCompletion key={item.id} title={completion.title} /> : null
    if (item.type === 'error' || item.type === 'turnError') return <ConversationNotice key={item.id} kind={item.type === 'error' ? 'error' : 'failure'} message={item.text} />
    if (item.type === 'agentMessage') return <Fragment key={item.id}>
      <MarkdownContent reply variant="conversation" content={item.text} workspacePath={workspacePath} streaming={item.status === 'inProgress'} />
      {item.truncated && <small>{t('superagent.streamTruncated')}</small>}
    </Fragment>
    return <ConversationToolCall key={item.id} item={item} openFile={openFile}
      defaultExpanded={item === firstEdit && item.files?.length === 1 && item.files[0].diff.length < 1200} />
  }
  const replyFirst = done && !reading && !native && !!final?.size
  const files = changed.length > 0 && <div className={styles.changes}>
    {changed.slice(0,3).map(path => <span key={path} title={path}><FileText size={12} />{path.split(/[\\/]/).at(-1)}</span>)}
    {changed.length > 3 && <small>+{changed.length - 3}</small>}
  </div>
  const renderGroup = (group: typeof groups[number], index: number) => group.process
    ? <WorkDisclosure key={group.key ?? index} stateKey={group.key} activity={done ? undefined : group.activity} summary={group.summary} settled={group.settled}>
        {() => group.items.map(renderItem)}
      </WorkDisclosure>
    : group.items.map(renderItem)
  return <WorkDisclosureScope scopeKey={turnId}>
    <div className={styles.turn} data-worker-turn={turnId}>
      {native && <div className={styles.author}>
        <TerminalPresetIcon preset={conversation.engine} style={{ width: 16, height: 16 }} />
        {conversation.engine === 'claude' ? 'Claude Code' : 'Codex'}
      </div>}
      {native ? output.map(item => item.type === 'agentMessage' ? renderItem(item) :
        <div key={item.id} data-worker-event={item.id} tabIndex={-1}>{renderItem(item)}</div>) : replyFirst ? <>
        {groups.filter(group => !group.process).map(renderGroup)}
        {files}
        {groups.filter(group => group.process).map(renderGroup)}
      </> : groups.map(renderGroup)}
      {!replyFirst && files}
      {fileError && <p role="alert">{fileError}</p>}
      {(plan || document) && <ConversationPlanPanel turnId={turnId} plan={plan} document={document?.text} connection={conversation.connection}
        historical={!live} workspacePath={workspacePath} readMore={document?.truncated && <small>{t('superagent.streamTruncated')}</small>} />}

    </div>
  </WorkDisclosureScope>
})
