import { Button, ScrollArea } from '@janusx/ui'
import { ArrowRight, Check, ChevronDown, FileCode2, MessageCircleQuestion, ShieldCheck, Terminal } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationEngine, ConversationItem, ConversationSnapshot } from '../../../shared/conversation-display'
import { countConversationPatch } from '../../../shared/conversation-file-changes'
import { providerLabel } from '../lib/terminal-labels'
import { DiffCounts } from './shared/DiffCounts'
import { useApprovalChoices } from './ConversationApprovalChoices'
import styles from './ConversationQuestions.module.css'

export interface RequestReceipt {
  key: string
  turnId?: string
  label: string
  tool?: string
}

export function ConversationReceipts({ rows }: { rows: RequestReceipt[] }) {
  const { t } = useTranslation('terminal')
  const latest = rows.at(-1)
  if (!latest) return null
  if (rows.length === 1) return <div role="status" className={styles.receipt} data-request-receipt="">
    <Check size={15} aria-hidden /><span>{t('conversation.request.decided', { choice: latest.label })}</span>
  </div>
  return <details className={styles.receipts} data-request-receipt="">
    <summary className={styles.receipt}>
      <Check size={15} aria-hidden />
      <span>{t('conversation.request.decisions', { total: rows.length, choice: latest.label })}</span>
      <ChevronDown size={14} aria-hidden />
    </summary>
    <ol>{rows.map(row => <li key={row.key}>{row.tool && <span>{row.tool} · </span>}{row.label}</li>)}</ol>
  </details>
}

export function RequestPanel({ kind, meta, children }: {
  kind: 'approval' | 'question'
  meta: ReactNode
  children: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const [open, setOpen] = useState(true)
  const id = useId()
  return <>
    <Button variant="plain" type="button" className={styles.heading} aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
      {kind === 'approval' ? <ShieldCheck className={styles.shield} size={16} aria-hidden /> : <MessageCircleQuestion size={16} aria-hidden />}
      <span>{t(kind === 'approval' ? 'conversation.approval' : 'conversation.question.heading')}</span>
      <span className={styles.meta}>{meta}</span>
      <ChevronDown className={styles.chevron} size={15} aria-hidden />
    </Button>
    <div id={id} hidden={!open}>{children}</div>
  </>
}

type Approval = ConversationSnapshot['approvals'][number]

export function ApprovalPatch({ path, diff, expanded, truncated }: {
  path: string; diff: string; expanded: boolean; truncated?: boolean
}) {
  const { t } = useTranslation('terminal')
  const [open, setOpen] = useState(expanded)
  const counts = useMemo(() => countConversationPatch(diff), [diff])
  return <details className={styles.patch} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><FileCode2 size={14} aria-hidden /> {path} {!truncated && counts.hasHunk && <DiffCounts {...counts} />}</summary>
    {open && (diff ? <ScrollArea as="pre">{diff.split('\n').map((line, i) => <span key={i}
      data-change={line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'delete' : undefined}>{line}{'\n'}</span>)}</ScrollArea>
      : <p>{t('conversation.diffUnavailable')}</p>)}
  </details>
}

export function ConversationApprovalCard({ approval, engine, item, disabled, petKey, onDecide }: {
  approval: Approval
  engine: ConversationEngine
  item?: ConversationItem
  disabled: boolean
  petKey: string
  onDecide(decision: string, label: string): void
}) {
  const { t } = useTranslation('terminal')
  const name = useId()
  const choices = useApprovalChoices(approval, engine)
  const [selected, setSelected] = useState<string>()
  const choice = choices.find(option => option.id === selected)
  const file = approval.kind === 'file'
  const files = file && item?.type === 'fileChange' ? item.files : undefined
  const title = approval.toolName ? t('conversation.approveTool', { tool: approval.toolName })
    : approval.permissionScope === 'turn' ? t('conversation.request.permissions')
      : t(file ? 'conversation.approveFile' : 'conversation.approveCommand')
  return <div className={styles.request} tabIndex={-1} data-pet-request={petKey} role="group" aria-label={t('conversation.approval')}>
    <RequestPanel kind="approval" meta={providerLabel(engine, t)}>
      <div className={styles.title}>{title}</div>
      {approval.description && <div className={styles.command}>
        {file ? <FileCode2 size={15} aria-hidden /> : <Terminal size={15} aria-hidden />}
        <ScrollArea as="pre">{approval.description}</ScrollArea>
      </div>}
      {files?.map((entry, index) => <ApprovalPatch key={entry.path + index} {...entry} expanded={files.length === 1} truncated={item?.truncated} />)}
      {files?.length && item?.truncated ? <p>{t('conversation.truncated')}</p> : null}
      {choices.length ? <>
        <div className={styles.options} role="radiogroup" aria-label={title}>
          {choices.map((option, index) => {
            const { rule } = option
            let hint = rule ? undefined : option.description
            if (!hint && engine === 'codex' && option.id === 'acceptForSession') hint = t('conversation.request.sessionHint')
            if (!hint && engine === 'codex' && option.id === 'acceptAlways') hint = t('conversation.request.alwaysHint')
            const hintId = hint || rule ? name + '-' + index : undefined
            return <div key={option.id}>
              <label className={styles.option}>
                <input type="radio" name={name} disabled={disabled} checked={choice?.id === option.id}
                  aria-label={option.label} aria-describedby={hintId} onChange={() => setSelected(option.id)} />
                <span><strong>{option.label}</strong>{hint && <small id={hintId}>{hint}</small>}</span>
              </label>
              {rule && <details className={styles.rule}>
                <summary id={hintId}>{t(option.prefix ? 'conversation.request.commandPrefix' : 'conversation.request.permissionRule')}</summary>
                <ScrollArea as="pre">{rule}</ScrollArea>
              </details>}
            </div>
          })}
        </div>
        <div className={styles.actions}>
          <Button variant="plain" className={styles.submit} type="button" disabled={disabled || !choice}
            onClick={() => { if (choice && !disabled) onDecide(choice.id, choice.actionLabel) }}>
            {choice ? t('conversation.request.confirm', { choice: choice.actionLabel }) : t('conversation.request.select')}
            <ArrowRight size={14} aria-hidden />
          </Button>
        </div>
      </> : <p>{t('conversation.request.terminal')}</p>}
    </RequestPanel>
  </div>
}
