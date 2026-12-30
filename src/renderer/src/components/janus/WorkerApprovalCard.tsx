import { ScrollArea } from '@janusx/ui'
import { FilePenLine, ShieldQuestion, Terminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationApproval, ConversationSnapshot } from '../../../../shared/conversation-display'
import { ApprovalOptions } from './SuperAgentApproval'
import { useApprovalChoices } from '../ConversationApprovalChoices'
import { ApprovalPatch } from '../ConversationRequest'
import styles from './WorkerApprovalCard.module.css'

type Conversation = Pick<ConversationSnapshot, 'items' | 'turnId' | 'connection'>

// weave:agent-superagent-entry — the adapter joins cwd, command, reason and any extra grants with newlines.
// Only split at an exact match to the live item. Never fold permissions into the command.
function commandParts(approval: ConversationApproval, item?: Conversation['items'][number]) {
  if (item?.type !== 'commandExecution' || item.truncated) return
  const command = item.text.replace(/\n$/, '')
  if (!command) return
  const raw = approval.description
  const first = raw.split('\n', 1)[0]
  const cwd = /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(first) && raw.startsWith(first + '\n' + command) ? first : ''
  const body = cwd ? raw.slice(cwd.length + 1) : raw
  if (body !== command && !body.startsWith(command + '\n')) return
  return { cwd, command, note: body.slice(command.length + 1) }
}

// Describe observable script references, never infer a read-only or sandbox guarantee.
function weaveOperation(command: string) {
  if (!/\bnode\b/.test(command) || !/\bweave(?:-mcp)?\.cjs\b/.test(command)) return
  if (/['"]weave_(?:get|context)['"]/.test(command)) return 'weaveTopics'
  if (/['"]weave_list['"]/.test(command)) return 'weaveSearch'
  if (/\.listTools\(/.test(command)) return 'weaveTools'
}

export function WorkerApprovalCard({ approval, conversation, engine, petKey, disabled, onDecide, embedded }: {
  embedded?: boolean
  approval: ConversationApproval
  conversation: Conversation
  engine: 'codex' | 'claude'
  petKey: string
  disabled: boolean
  onDecide(decision: string): void
}) {
  const { t } = useTranslation('janus')
  const choices = useApprovalChoices(approval, engine)
  const kind = approval.permissionScope === 'turn' ? 'turn' : approval.kind
  const Icon = kind === 'file' ? FilePenLine : kind === 'command' ? Terminal : ShieldQuestion
  const title = t('superagent.nativeApproval', { engine: engine === 'claude' ? 'Claude Code' : 'Codex' })
  const { turnId } = conversation
  const item = turnId && approval.itemId ? conversation.items.find(row => row.turnId === turnId
    && (row.id === approval.itemId || row.id === turnId + ':' + approval.itemId)) : undefined
  const parts = engine === 'codex' && kind === 'command' ? commandParts(approval, item) : undefined
  const files = kind === 'file' && item?.type === 'fileChange' ? item.files : undefined
  const command = parts?.command
  const folded = command && command.length > 120
  const operation = folded && weaveOperation(command)
  const original = <ScrollArea as="pre" axis="y" className={styles.original}>{command || approval.description}</ScrollArea>

  return <section className={styles.request} tabIndex={-1} data-pet-request={petKey} data-worker-approval={kind ?? 'request'}
    data-inline={embedded || undefined} aria-label={title}>
    <div className={styles.heading}>
      <Icon size={14} aria-hidden />{files?.length && !item?.truncated
        ? <strong>{t(files.length === 1 ? 'approvalUI.editFile' : 'approvalUI.editFiles', { count: files.length })}</strong>
        : (!embedded || !kind) && <strong>{title}</strong>}
      {kind && (!files?.length || item?.truncated) && <span>{t(`superagent.approvalCard.${kind}`)}</span>}
    </div>
    {folded && <div className={styles.summary}>
      {operation ? t(`superagent.approvalCard.${operation}`) : <code>{command.slice(0, 100)}…</code>}
    </div>}
    {parts?.note && <div className={styles.note}><span>{t('superagent.approvalCard.note')}</span>{parts.note}</div>}
    {folded ? <details className={styles.details}>
      <summary>{t('superagent.approvalCard.fullCommand', { length: Array.from(command).length })}
        <span>{t('superagent.approvalCard.scope')}</span>
      </summary>
      {original}
    </details> : approval.description && !(files?.length === 1 && files[0].path === approval.description) && original}
    {!!files?.length && <div className={styles.patches}>
      {files.map((file, index) => <ApprovalPatch key={file.path + index} {...file} expanded={files.length === 1} truncated={item?.truncated} />)}
      {item?.truncated && <small>{t('superagent.diffTruncated')}</small>}
    </div>}
    {parts?.cwd && <div className={styles.location}><span>{t('superagent.approvalCard.cwd')}</span><code>{parts.cwd}</code></div>}
    <div className={styles.actions}>
      <ApprovalOptions title={title} draftKey={`approval/${petKey}`} disabled={disabled} unavailable={conversation.connection !== 'ready'} initial={choices.find(option => option.id === 'accept')?.id}
        options={choices.map(choice => ({
          id: choice.id, label: choice.label,
          detail: choice.description ?? (choice.id === 'acceptForSession' ? t('terminal:conversation.request.sessionHint') : undefined),
          confirm: choice.id === 'decline' ? t('approvalUI.reject') : choice.id === 'accept' ? t('approvalUI.allow') : t('approvalUI.confirm'),
        }))} onConfirm={onDecide} />
    </div>
  </section>
}
