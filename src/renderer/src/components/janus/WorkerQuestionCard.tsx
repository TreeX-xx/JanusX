import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, SettingsCheckbox, Textarea } from '@janusx/ui'
import { ArrowRight } from 'lucide-react'
import { QuestionAnswerInput } from '../QuestionAnswerInput'
import { parseWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import type { SuperAgentInput, SuperAgentReport } from '../../../../shared/superagent'
import { verificationTargets, type SuperAgentWorkflow } from '../../../../shared/superagent-workflow'
import type { WorkView } from './useSuperAgentWorkFeed'
import { AdvicePanel } from './WorkerAdvice'
import type { WorkerAdvice } from '../../../../shared/worker-advice'
import { WorkerReportCard } from './WorkerReportCard'
import { useWorkflowDraft } from './WorkflowDrafts'
import styles from './SuperAgentWork.module.css'

/** Only verbatim alternatives or a closed question can have quick replies. */
function replyOptions(question: string, yes: string, no: string) {
  const offered = /(?:^|\n)\s*(?:选项|options)\s*[:：]([^\n]+)$/i.exec(question)?.[1]
  if (offered) {
    const values = offered.split(/[|｜]/).map(value => value.trim())
    return values.length >= 2 && values.length <= 5 && new Set(values).size === values.length
      && values.every(value => value && value.length <= 60) ? values : []
  }
  if (/哪|什么|多少|怎么|如何|为什么|何时|还是|或者|\b(?:or|which|what|how|why|where|when|who)\b/i.test(question)) return []
  return /是否|要不要|能否|可否|吗[？?]?\s*$|^(?:should|can|do|is|would|may|are|will|does|could|did)\b/i.test(question) ? [yes, no] : []
}

/** Host questions reuse the work input path; they never impersonate a native RPC request. */
export function WorkerQuestionCard({ report, title, conversationId, workflow, priorAnswers = [], refresh, embedded, advice }: {
  advice?: WorkerAdvice
  embedded?: boolean
  report: SuperAgentReport; title: string; conversationId: string; workflow?: SuperAgentWorkflow
  priorAnswers?: SuperAgentInput[]; refresh(): Promise<void>
}) {
  const { t } = useTranslation('janus'), api = window.electron.superAgent!
  const key = JSON.stringify([report.workspaceId, conversationId, workflow?.id, report.workId, report.id])
  const [questions, setQuestions] = useWorkflowDraft<string[] | undefined>(key + '/questions', undefined)
  const [answer, setAnswer] = useWorkflowDraft(key + '/text', '')
  const [error, setError] = useState('')
  const targets = workflow ? verificationTargets(workflow.nodes, report.workId) : []
  const [scope, setSelected] = useWorkflowDraft<string[]>(key + '/scope', [])
  const selected = scope.filter(id => targets.some(row => row.workId === id))
  const [quick, setQuick] = useWorkflowDraft(key + '/quick', '')
  const question = questions?.[0] ?? report.summary
  const options = !questions || questions.length > 1 ? [] : replyOptions(question, t('orchestration.answerYes'), t('orchestration.answerNo'))
  const prompt = options.length ? question.replace(/\n\s*(?:选项|options)\s*[:：][^\n]+$/i, '').trim() : question
  const picked = options.includes(quick) ? quick : ''
  const response = picked ? (answer.trim() ? picked + '\n' + answer : picked) : answer
  const [replacement, setReplacement] = useWorkflowDraft<string | undefined>(key + '/replace', undefined)
  const previous = selected.length ? priorAnswers.filter(input => {
    const ids = input.answerTo?.shareWithWorkIds
    return ids?.length === selected.length && ids.every(id => selected.includes(id))
  }).at(-1) : undefined
  type Payload = { eventId: string; text: string; shareWithWorkIds?: string[]; replacesInputId?: string }
  const [receipt, setReceipt] = useWorkflowDraft<{ payload: Payload; status: 'sending' | 'sent' | 'failed'; error?: string } | undefined>(key + '/receipt', undefined)
  const busy = !!receipt && receipt.status !== 'failed'
  const locked = useRef(false)
  useEffect(() => {
    if (questions) return
    let cancelled = false
    void api.readResource(report.workspaceId, report.resourceId).then(body => {
      if (!cancelled) setQuestions(parseWorkerReport(body.text)?.report.questions ?? [])
    }).catch(value => { if (!cancelled) setError(String(value)) })
    return () => { cancelled = true }
  }, [api, report.workspaceId, report.resourceId, questions, setQuestions])
  const submit = async (text: string, recipients = selected) => {
    if (busy || locked.current || (!receipt && !text.trim())) return
    locked.current = true; setError('')
    // A failed/unknown delivery keeps exactly the same identity and payload on retry.
    const payload = receipt?.payload ?? { eventId: crypto.randomUUID(), text, ...(recipients.length ? { shareWithWorkIds: recipients } : {}),
      ...(previous && replacement === previous.id ? { replacesInputId: previous.id } : {}) }
    setReceipt({ payload, status: 'sending' })
    try {
      await api.continueWorker({ ...payload, workspaceId: report.workspaceId, workId: report.workId,
        conversationId, replyToReportId: report.id })
      setReceipt({ payload, status: 'sent' })
      // A refresh failure after acceptance is not a failed submission.
      await refresh().catch(value => setError(String(value)))
    } catch (value) { setReceipt({ payload, status: 'failed', error: String(value) }) }
    finally { locked.current = false }
  }
  const placeholder = t(picked ? 'orchestration.extraAnswer' : options.length ? 'board.customAnswer' : 'superagent.questionAnswer')
  return <section className={styles.question} aria-label={t('superagent.reportQuestion')} data-worker-question="" data-inline={embedded || undefined}>
    {!embedded && <div className={styles.questionHeader}>
      <strong>{t('superagent.reportQuestion')}</strong>
      <WorkerReportCard workId={report.workId} title={title} summary={report.summary} workspaceId={report.workspaceId} resourceId={report.resourceId} buttonOnly="action" />
    </div>}
    {questions && report.summary !== prompt && !questions.includes(report.summary) && <small>{report.summary}</small>}
    {questions && questions.length > 1 ? <ul>{questions.map((question, index) => <li key={index}>{question}</li>)}</ul>
      : <p>{prompt}</p>}
    {!receipt && <AdvicePanel advice={advice} fill={!picked && !answer ? setAnswer : undefined} />}
    <form onSubmit={event => { event.preventDefault(); void submit(response) }}>
      {!receipt && options.length > 0 &&
        <div className={styles.quickAnswers} data-worker-quick="" title={t('orchestration.answerHint')}>{options.map(value =>
          <Button variant="plain" type="button" key={value} aria-pressed={quick === value} disabled={busy}
            onClick={() => setQuick(current => current === value ? '' : value)}>{value}</Button>)}</div>}
      {embedded
        ? <QuestionAnswerInput label={t('superagent.questionAnswer')} placeholder={placeholder}
          value={receipt?.payload.text ?? answer} disabled={!!receipt} onChange={setAnswer} onSubmit={() => void submit(response)} />
        : <Textarea aria-label={t('superagent.questionAnswer')} placeholder={placeholder}
          rows={2} value={receipt?.payload.text ?? answer} disabled={!!receipt} onChange={event => setAnswer(event.target.value)} />}
      <div className={styles.answerActions}>
        {targets.length > 0 && <div className={styles.answerTargets}>
          {targets.map(({ workId, title: target }) => <label key={workId}>
            <SettingsCheckbox disabled={!!receipt} checked={selected.includes(workId)}
              onChange={event => {
                setReplacement(undefined)
                setSelected(event.target.checked ? [...selected, workId] : selected.filter(id => id !== workId))
              }} />
            <span>{t('superagent.shareAnswer')} · {target}</span>
          </label>)}
          {selected.length > 0 && <small>{t('superagent.shareAnswerHint')}</small>}
          {previous && <>
            <label>
              <SettingsCheckbox disabled={!!receipt} checked={replacement === previous.id}
                onChange={event => setReplacement(event.target.checked ? previous.id : undefined)} />
              {t('superagent.replaceSharedAnswer')}
            </label>
            <OriginalAnswer key={previous.id} input={previous} label={t('superagent.previousSharedAnswer')} />
          </>}
        </div>}
        {!receipt && !selected.length && (!embedded || (!options.length && !response.trim())) && <Button variant="ghost" size="small" disabled={busy}
          onClick={() => void submit(t('superagent.recoverContextInput'), [])}>{t('superagent.recoverContext')}</Button>}
        <Button type="submit" variant={embedded ? 'plain' : 'primary'} size="small" disabled={busy || (!receipt && !response.trim())}>
          {t(receipt?.status === 'failed' ? 'superagent.retryAnswer' : receipt?.status === 'sent' ? 'board.answerSaved'
            : busy ? 'terminal:conversation.question.submitting' : 'superagent.answerAndContinue')}
          {embedded && !busy && <ArrowRight size={13} aria-hidden />}
        </Button>
      </div>
    </form>
    {(receipt?.error || error) && <p role="alert">{receipt?.error || error}</p>}
  </section>
}

/** weave:agent-superagent-handoff. Expand in place and read the immutable original only on demand. */
function OriginalAnswer({ input, label }: { input: SuperAgentInput; label: string }) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false), [text, setText] = useState<string>(), [error, setError] = useState(false)
  useEffect(() => {
    if (!open || text !== undefined) return
    let current = true
    setError(false)
    void window.electron.superAgent!.readResource(input.workspaceId, input.resourceId)
      .then(body => { if (current) setText(body.text) })
      .catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [open, input.workspaceId, input.resourceId, text])
  return <details className={styles.originalAnswer} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}</summary>
    {open && (error ? <small role="alert">{t('superagent.answerUnavailable')}</small>
      : <p>{text ?? t('superagent.loadingContent')}</p>)}
  </details>
}

export function WorkerAnswerDetails({ view }: { view: WorkView }) {
  const { t } = useTranslation('janus')
  const { detail: { work, inputs, deliveries }, workflow, schedule } = view
  const latest = work.questionResponses?.at(-1)
  const answer = latest && inputs.find(input => input.id === latest.inputId)
  const delivery = answer && deliveries.find(row => row.inputId === answer.id)
  const required = work.assignment?.requirementInputIds ?? []
  if (!answer && !required.length) return null
  const byId = new Map(inputs.map(row => [row.id, row]))
  const replaced = (work.questionResponses ?? []).flatMap(row => {
    const id = byId.get(row.inputId)?.answerTo?.replacesInputId
    const original = id && byId.get(id)
    return original ? [original] : []
  })
  const status = delivery?.status === 'pending' && schedule?.status === 'queued' ? 'queued' : delivery?.status ?? 'pending'
  return <div className={styles.answers} data-worker-answers="">
    {answer && !required.includes(answer.id) && <OriginalAnswer key={answer.id} input={answer} label={t(`superagent.answerStatus.${status}`)} />}
    {replaced.map((input, index) => <OriginalAnswer key={input.id} input={input}
      label={t('superagent.replacedAnswer', { number: index + 1 })} />)}
    {required.length > 0 && <div data-worker-requirements="">
      <strong>{t('superagent.receivedRequirements')}</strong>
      {required.map((id, index) => {
        const input = byId.get(id)
        const source = workflow?.nodes.find(node => node.workId === input?.answerTo?.workId)
        const label = t('superagent.answerSource', { source: source?.title ?? work.title })
        return input ? <OriginalAnswer key={id} input={input} label={required.length === 1 ? label : `${index + 1}. ${label}`} />
          : <small key={id}>{t('superagent.answerUnavailable')}</small>
      })}
    </div>}
  </div>
}
