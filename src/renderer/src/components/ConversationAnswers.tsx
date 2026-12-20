import { Check, ChevronDown, LoaderCircle } from 'lucide-react'
import { useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { questionAnswerValues, type ConversationQuestionAnswer, type ConversationQuestionRequest } from '../../../shared/conversation-questions'
import { LazyDetails } from './chat/VirtualHistory'
import styles from './AgentSessionPane.module.css'

interface Reply {
  questionItemId?: string
  question: string
  answer?: string
}

interface Submission {
  scope: string
  key: string
  requestId: string | number
  version: number
  after?: string
  replies: Reply[]
  accepted: boolean
}

// weave:workbench-conversation-native-chat — this view never sends a second chat message.
// A request can leave the pending list well before Codex emits its userMessage.
export function useConversationAnswers(snapshot: ConversationSnapshot | null, terminalId: string, pid: number | null | undefined, active: boolean) {
  const [rows, setRows] = useState<Submission[]>([])
  const scope = JSON.stringify([terminalId, pid, snapshot?.threadId])

  const begin = (key: string, request: ConversationQuestionRequest, answer: ConversationQuestionAnswer) => {
    const asyncCodex = snapshot?.engine === 'codex' && request.itemId && request.id === `async:${request.turnId}:${request.itemId}`
    const replies = request.questions.map(question => {
      const value = answer.answers.find(row => row.id === question.id)!
      return {
        questionItemId: asyncCodex ? JSON.stringify(['request_user_input_async', request.itemId, Number(question.id)]) : undefined,
        question: question.text,
        answer: question.secret ? undefined : questionAnswerValues(question, value).join('\n'),
      }
    })
    // Plans render in the attachment panel, outside the transcript groups.
    const items = snapshot?.items ?? []
    let index = items.length - 1
    while (items[index]?.type === 'plan') index--
    const row = { scope, key, requestId: request.id, version: request.version, after: items[index]?.id, replies, accepted: false }
    setRows(previous => [...previous, row])
    return (ok: boolean) => setRows(previous => previous.flatMap(item => {
      if (item.key !== key || item.scope !== scope) return [item]
      return ok ? [{ ...item, accepted: true }] : []
    }))
  }

  const visible = useMemo(() => {
    if (!rows.length) return rows
    if (!snapshot) return []
    const echoes = new Set<string>()
    const anchors = new Set<string>()
    for (const item of snapshot.items) {
      anchors.add(item.id)
      for (const reply of item.questionReplies ?? []) echoes.add(reply.questionItemId)
    }
    return rows.flatMap(row => {
      if (row.scope !== scope) return []
      // Hidden panes carry a stale or compact snapshot until the next activation.
      if (!active) return [row]
      if (row.after && !anchors.has(row.after)) return []
      const request = snapshot.questions?.find(q => q.id === row.requestId && q.version === row.version)
      if (request?.status === 'unknown' || (row.accepted && request && request.status !== 'submitting')) return []
      const replies = row.replies.filter(reply => !reply.questionItemId || !echoes.has(reply.questionItemId))
      if (!replies.length) return []
      return [replies.length === row.replies.length ? row : { ...row, replies }]
    })
  }, [rows, snapshot, active, scope])
  // Forget reconciled replies permanently, including when older rows leave the display window.
  useLayoutEffect(() => {
    if (visible.length !== rows.length || visible.some((row, index) => row !== rows[index])) setRows(visible)
  }, [visible, rows])

  const byAnchor = new Map<string | undefined, Submission[]>()
  for (const row of visible) {
    const group = byAnchor.get(row.after) ?? []
    group.push(row)
    byAnchor.set(row.after, group)
  }
  const renderAfter = (id?: string) => byAnchor.get(id)?.map(row => {
    const pending = !row.accepted || snapshot?.questions?.some(q => q.id === row.requestId && q.version === row.version)
    return <div className={styles.userMessage} key={row.key}>
      <div className={styles.user}><ConversationAnswer replies={row.replies} stateKey={row.key} pending={pending} /></div>
    </div>
  })
  return { begin, renderAfter, has: (key: string) => visible.some(row => row.key === key), count: visible.length }
}

export function ConversationAnswer({ replies, stateKey, pending = false }: { replies: Reply[]; stateKey: string; pending?: boolean }) {
  const { t } = useTranslation('terminal')
  const display = (reply: Reply) => reply.answer === undefined ? t('conversation.question.hidden') : reply.answer || '—'
  const status = pending ? t('conversation.question.submitting') : t('conversation.request.answered')
  return <div className={styles.questionReply} data-question-reply={pending ? 'submitting' : 'answered'}>
    {replies.length === 1 ? <span>{display(replies[0])}</span> :
      <LazyDetails stateKey={replies[0].questionItemId ?? stateKey} summary={<summary>
        <span>{replies.map(display).join(' · ')}</span><span>{t('conversation.question.answer')}</span><ChevronDown size={14} aria-hidden />
      </summary>}>
        {() => <dl>{replies.map((reply, index) => <div key={index}><dt>{reply.question}</dt><dd>{display(reply)}</dd></div>)}</dl>}
      </LazyDetails>}
    <span role="status" title={status} className={styles.replyStatus}>
      {pending ? <LoaderCircle size={14} aria-hidden /> : <Check size={14} aria-hidden />}
      <span className={styles.srOnly}>{status}</span>
    </span>
  </div>
}
