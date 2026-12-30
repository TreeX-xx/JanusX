import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, CornerDownLeft, ShieldCheck, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea } from '@janusx/ui'
import { openFileForReading } from '@/lib/file-utils'
import { isWeaveDocumentPath, type WeaveApproval, type WeaveReceipt } from '../../../../shared/weave-document'
import { useWorkflowDraft } from './WorkflowDrafts'
import type { JanusResourceController } from './useJanusChat'
import styles from './SuperAgentApproval.module.css'

export const DockedWorkers = createContext<ReadonlySet<string>>(new Set())
export const ApprovalReturn = createContext<(() => void) | undefined>(undefined)

type Option = { id: string; label: string; detail?: string; confirm?: string }

// Selection is local to a single revision of one request. No option invokes
// its action until the user explicitly confirms it.
export function ApprovalOptions({ title, options, initial, disabled, unavailable, secondary, draftKey, onConfirm, status }: {
  status?: string
  title: string
  options: Option[]
  initial?: string
  draftKey?: string
  disabled: boolean
  unavailable?: boolean
  secondary?: ReactNode
  onConfirm(id: string): void
}) {
  const { t } = useTranslation('janus')
  const groupId = useId()
  const defer = useContext(ApprovalReturn)
  const [picked, setPicked] = useWorkflowDraft(draftKey, initial)
  const list = useRef<HTMLDivElement>(null)
  const selected = options.find(option => option.id === picked)
  if (!options.length) return <small>{t('terminal:conversation.request.terminal')}</small>
  return <div className={styles.controls} data-approval-controls=""
    onKeyDown={event => {
      if (!defer || secondary || event.key !== 'Escape' || disabled || event.nativeEvent.isComposing || event.defaultPrevented) return
      event.preventDefault()
      event.stopPropagation()
      defer()
    }}>
    <div ref={list} className={styles.options} role="radiogroup" aria-label={title}
      onKeyDown={event => {
        if (disabled || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        const index = options.indexOf(selected ?? options[0])
        const count = options.length
        const next = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? (index + 1) % count
          : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? (index + count - 1) % count
          : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1
          : /^[1-9]$/.test(event.key) ? Number(event.key) - 1 : -1
        if (event.key === 'Enter') {
          event.preventDefault()
          event.stopPropagation()
          if (selected && !event.repeat) onConfirm(selected.id)
        } else if (options[next]) {
          event.preventDefault()
          event.stopPropagation()
          setPicked(options[next].id)
          list.current?.querySelectorAll('button')[next]?.focus()
        }
      }}>
      {options.map((option, index) => <Button variant="plain" role="radio" key={option.id}
        data-choice={option.id} aria-label={option.label} aria-describedby={option.detail ? groupId + index : undefined}
        aria-checked={selected === option} tabIndex={(selected ?? options[0]) === option ? 0 : -1}
        disabled={disabled} onClick={() => setPicked(option.id)}>
        <span aria-hidden="true">{index + 1}.</span><span>{option.label}</span>
        {option.detail && <small id={groupId + index}>{option.detail}</small>}<Check size={15} aria-hidden />
      </Button>)}
    </div>
    <div className={styles.actions}>
      {(unavailable || disabled || status) && <span role="status">{unavailable ? t('approvalUI.offline') : disabled ? t('topics.submitted') : status}</span>}
      {secondary ?? (defer && <Button variant="plain" disabled={disabled} onClick={defer}>{t('approvalUI.later')}<kbd>Esc</kbd></Button>)}
      <Button variant="plain" data-approval-confirm="" className={styles.confirm} disabled={disabled || !selected}
        onClick={() => { if (selected) onConfirm(selected.id) }}>
        {selected?.confirm ?? t('approvalUI.confirm')}<CornerDownLeft size={14} aria-hidden />
      </Button>
    </div>
  </div>
}

export function OperationApproval({ title, action, disabled, onConfirm, selectOnce = false }: {
  title: string; action: string; disabled: boolean; selectOnce?: boolean; onConfirm(approved: boolean): void
}) {
  const { t } = useTranslation('janus')
  return <ApprovalOptions title={title} initial={selectOnce ? 'accept' : undefined} disabled={disabled}
    options={[
      { id:'accept', label:t('approvalUI.once'), confirm:action },
      { id:'decline', label:t('approvalUI.deny'), confirm:t('approvalUI.reject') },
    ]} onConfirm={choice => onConfirm(choice === 'accept')} />
}

// weave:agent-superagent-project-knowledge — proposal text is untrusted. Render only plain text.
export function WeaveRequest({ approval, pending, error, onConfirm }: {
  approval: WeaveApproval; pending: boolean; error: string; onConfirm(approved: boolean): void
}) {
  const { t } = useTranslation('janus')
  const heading = useId()
  const { document, detail, previous, root, path, ref } = approval
  const project = root.split(/[/\\]/).filter(Boolean).pop()
  const title = t('approvalUI.weaveWrite')
  const action = document?.action === 'create' ? t('approvalUI.weaveCreate')
    : document?.action === 'append' ? t('approvalUI.weaveAppend') : t('approvalUI.weaveUpdate')
  return <section role="region" className={styles.request} data-topic-approval={heading} data-weave-approval="" aria-labelledby={heading}>
    <div className={styles.title}><ShieldCheck size={17} /><strong id={heading}>{title}</strong>
      <code>{action} · {approval.label}</code>
    </div>
    <div className={styles.detail}>
      <strong className={styles.documentTitle}>{approval.title}</strong>
      <code title={root + '/' + path}><bdi>{project}</bdi> / <bdi>{path}</bdi>{!document && ' · ' + ref}</code>
      {previous && <details><summary>{t('approvalUI.weaveBefore')}</summary><ScrollArea as="pre">{previous}</ScrollArea></details>}
      <ScrollArea className={styles.proposal}>{detail}</ScrollArea>
      {document && <details><summary>{t('approvalUI.weavePreview')}</summary>
        <ScrollArea as="pre">{document.text}</ScrollArea>
      </details>}
    </div>
    {error && <span role="alert">{error}</span>}
    <OperationApproval title={title} action={approval.accept} disabled={pending} selectOnce onConfirm={onConfirm} />
  </section>
}

export function WeaveSaved({ receipt, workspacePath }: { receipt: WeaveReceipt; workspacePath?: string }) {
  const { t } = useTranslation('janus')
  const [failed, setFailed] = useState(false)
  const { title, path, root } = receipt
  const canOpen = !!workspacePath && workspacePath === root && isWeaveDocumentPath(path)
  return <div className={styles.receipt} role="status" data-weave-receipt="" title={path}>
    <Check size={14} />{t('approvalUI.weaveSaved')} ·
    {canOpen ? <Button variant="plain" className={styles.documentLink} onClick={async () => {
      setFailed(false)
      try { await openFileForReading(root + '/' + path, root) } catch { setFailed(true) }
    }}><span>{title}</span><ArrowUpRight size={13} /></Button> : <span>{title}</span>}
    {failed && <span role="alert">{t('approvalUI.weaveOpenFailed')}</span>}
  </div>
}

type Decision = { tool: string; approved: boolean }

// Keep a receipt in the same reply for the lifetime of this round. A positive
// acknowledgement confirms a decision, not the completion of the operation.
export function RuntimeApproval({ controller }: { controller: JanusResourceController }) {
  const { t } = useTranslation('janus')
  const [receipt, setReceipt] = useState<Decision>()
  const request = controller.pendingApprovals[0]
  if (request) return <PermissionRequest key={request.id} controller={controller} record={setReceipt} />
  if (!receipt) return null
  return <div className={styles.receipt} role="status" data-approval-receipt="">
    {receipt.approved ? <Check size={14}/> : <X size={14}/>}
    {t(receipt.approved ? 'approvalUI.allowed' : 'approvalUI.denied')} · {receipt.tool}
  </div>
}

function PermissionRequest({ controller, record }: { controller: JanusResourceController; record(decision: Decision): void }) {
  const { t } = useTranslation('janus')
  const heading = useId()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const approval = controller.pendingApprovals[0]
  if (!approval) return null
  const { preview } = approval
  const count = approval.toolName === 'workspace.edit' && approval.actionRisk === 'write' ? new Set(preview?.paths).size : 0
  const title = count ? t(count === 1 ? 'approvalUI.editFile' : 'approvalUI.editFiles', { count }) : t('approvalUI.permission')
  return <section role="region" className={styles.request} data-topic-approval={approval.id} aria-labelledby={heading}>
    <div className={styles.title}><ShieldCheck size={17} /><strong id={heading}>{title}</strong>
      <span>{approval.actionRisk === 'write' ? t('approvalUI.writeRisk') : approval.actionRisk}</span>
    </div>
    <div className={styles.detail}>
      {!count && <code>{approval.toolName}</code>}
      {preview && <>
        <p>{preview.summary}</p>
        {preview.paths.map((path, i) => <code key={i}>{path}</code>)}
        {preview.detail && <ScrollArea as="pre">{preview.detail}</ScrollArea>}
        {!!count && <details><summary>{t('approvalUI.toolDetails')}</summary><code>{approval.toolName} · {approval.actionRisk}</code></details>}
      </>}
    </div>
    {failed && <span role="alert">{t('approvalUI.failed')}</span>}
    <ApprovalOptions title={title} disabled={pending} initial="accept"
      options={[
        { id: 'accept', label: t('approvalUI.once'), confirm: t('approvalUI.allow') },
        { id: 'decline', label: t('approvalUI.deny'), confirm: t('approvalUI.reject') },
      ]}
      onConfirm={async choice => {
        if (pending) return
        setPending(true)
        setFailed(false)
        // The matching runtime event owns resumption, never the button or a timer.
        const approved = choice === 'accept'
        if (await controller.resolveApproval(approval.id, approved)) {
          record({ approved, tool: approval.toolName })
        } else {
          setFailed(true)
          setPending(false)
        }
      }} />
  </section>
}
