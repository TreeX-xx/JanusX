import { ScrollArea } from '@janusx/ui'
import { ArrowRight, ChevronLeft } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { validateConversationAnswer, type ConversationQuestionAnswer, type ConversationQuestionRequest } from '../../../shared/conversation-questions'
import { RequestPanel } from './ConversationRequest'
import { QuestionAnswerInput } from './QuestionAnswerInput'
import styles from './ConversationQuestions.module.css'

type Draft = ConversationQuestionAnswer['answers'][number] & { custom: boolean }

// weave:workbench-conversation-native-chat — answer the waiting native request, never enqueue a prompt.
export function ConversationQuestions({ request, disabled, answer, petKey, showingReply }: {
  showingReply?: boolean
  petKey?: string
  request: ConversationQuestionRequest
  disabled: boolean
  answer: (value: ConversationQuestionAnswer) => void
}) {
  const { t } = useTranslation('terminal')
  const name = useId()
  const [step, setStep] = useState(0)
  const [drafts, setDrafts] = useState<Draft[]>(() => request.questions.map(q => ({
    id: q.id, selected: [], text: q.initialText ?? '', custom: !q.options.length || !!q.initialText,
  })))
  const [composing, setComposing] = useState(false)
  const field = useRef<HTMLFieldSetElement>(null)
  const moved = useRef(false)
  useLayoutEffect(() => {
    if (!moved.current) return
    moved.current = false
    field.current?.focus({ preventScroll: true })
    field.current?.scrollIntoView({ block: 'nearest' })
  }, [step])
  const question = request.questions[step]
  // Keep the step and drafts mounted so a refused submission can be corrected.
  if (!question || showingReply) return null
  const value = drafts[step]
  const update = (patch: Partial<Draft>) => setDrafts(previous => previous.map((row, i) => i === step ? { ...row, ...patch } : row))
  const answers = drafts.map(row => ({ id: row.id, selected: row.selected, ...(row.custom && row.text?.trim() ? { text: row.text } : {}) }))
  const last = step === request.questions.length - 1
  const submitting = request.status === 'submitting'
  const locked = disabled || submitting || request.status === 'unknown'
  let valid = true
  try {
    if (last) validateConversationAnswer(request, { answers })
    else validateConversationAnswer({ ...request, questions: [question] }, { answers: [answers[step]] })
  } catch { valid = false }
  const go = (index: number) => { moved.current = true; setStep(index) }
  const submit = () => {
    if (locked || !valid || composing) return
    if (last) answer({ answers })
    else go(step + 1)
  }
  const label = question.header || question.text
  const multiple = !!question.multiple
  const mode = question.options.length ? t(multiple ? 'conversation.request.multiple' : 'conversation.request.single') : ''
  const progress = request.questions.length > 1 ? `${step + 1} / ${request.questions.length}` : ''
  return <form tabIndex={petKey ? -1 : undefined} data-pet-request={petKey} className={styles.request} aria-label={t('conversation.question.heading')}
    onSubmit={event => { event.preventDefault(); submit() }}>
    <RequestPanel kind="question" meta={[mode, progress].filter(Boolean).join(' · ')}>
      <fieldset key={question.id} ref={field} tabIndex={-1} disabled={locked} className={styles.question}>
        <legend className={styles.title}>{question.header && <span className={styles.header}>{question.header}</span>}{question.text}</legend>
        {question.detail && <ScrollArea as="pre" className={styles.detail}>{question.detail}</ScrollArea>}
        {question.options.length > 0 && <div className={styles.options} role={multiple ? 'group' : 'radiogroup'} aria-label={label}>
          {question.options.map(option => {
            const selected = value.selected.includes(option.id)
            const recommendation = option.label.match(/\s*[(（](Recommended|推荐)[)）]\s*$/i)
            return <label className={styles.option} key={option.id}>
              <input type={multiple ? 'checkbox' : 'radio'} name={name} checked={selected}
                onChange={() => update(multiple
                  ? { selected: selected ? value.selected.filter(id => id !== option.id) : [...value.selected, option.id] }
                  : { selected: [option.id], custom: false })} />
              <span><strong>{recommendation ? option.label.slice(0, recommendation.index) : option.label}</strong>
                {recommendation && <span className={styles.recommended}>{recommendation[1]}</span>}
                {option.description && <small>{option.description}</small>}</span>
            </label>
          })}
          {question.allowText && <label className={styles.option}>
            <input type={multiple ? 'checkbox' : 'radio'} name={name} checked={value.custom}
              onChange={event => update({ custom: event.target.checked, ...(!multiple && { selected: [] }) })} />
            <span><strong>{t('conversation.question.other')}</strong></span>
          </label>}
        </div>}
        {question.allowText && value.custom && <div className={styles.custom}>
          <QuestionAnswerInput value={value.text ?? ''} label={t('conversation.question.customAria', { question: label })}
            placeholder={question.placeholder ?? t('conversation.question.placeholder')} multiline={Boolean(question.multiline || question.options.length)} secret={question.secret}
            disabled={locked} onComposingChange={setComposing} onSubmit={submit} onChange={text => update({ text })} />
        </div>}
      </fieldset>
      <div className={styles.actions}>
        {request.cancelable && <button type="button" className={styles.cancel} disabled={locked || composing}
          onClick={() => answer({ cancelled: true, answers: [] })}>{t('conversation.question.cancel')}</button>}
        {step > 0 && <button type="button" disabled={locked || composing} onClick={() => go(step - 1)}>
          <ChevronLeft size={14} aria-hidden />{t('conversation.request.previous')}
        </button>}
        <button type="submit" className={styles.submit} disabled={locked || !valid || composing}>
          {t(submitting ? 'conversation.question.submitting' : last ? 'conversation.question.submit' : 'conversation.request.next')}
          {!submitting && <ArrowRight size={14} aria-hidden />}
        </button>
      </div>
    </RequestPanel>
    {request.status === 'unknown' && <p role="alert">{t('conversation.question.unknown')}</p>}
  </form>
}
