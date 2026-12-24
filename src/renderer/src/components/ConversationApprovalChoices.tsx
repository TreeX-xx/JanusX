import { Button } from '@janusx/ui'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationApproval, ConversationEngine } from '../../../shared/conversation-display'

// Claude defaults to one-time consent unless the hook offers a scoped rule.
const claudeChoices: NonNullable<ConversationApproval['choices']> = [
  { id: 'decline', label: 'Decline' },
  { id: 'accept', label: 'Allow once' },
]

export function useApprovalChoices(approval: ConversationApproval, engine: ConversationEngine) {
  const { t } = useTranslation('terminal')
  const choices = approval.choices ?? (engine === 'claude' ? claudeChoices : [])
  return choices.map(choice => {
    const key = approval.permissionScope === 'turn' && choice.id === 'accept' ? 'acceptForTurn' : choice.id
    // Never infer authority from a label or an opaque ACP choice ID.
    const prefix = engine === 'codex' && choice.id === 'execpolicy' && !!choice.description
    const claudeRule = engine === 'claude' && ['allowSessionRule', 'allowLocalRule'].includes(choice.id)
    const known = ['accept', 'acceptForSession', 'decline', 'cancel'].includes(choice.id) ||
      prefix || claudeRule || engine === 'codex' && ['acceptAlways', 'cancelTool'].includes(choice.id)
    const label = engine === 'agy' || !known ? choice.label : t(`conversation.approvalChoices.${key}`, { defaultValue: choice.label })
    const actionLabel = prefix ? t('conversation.approvalChoices.acceptAlways') : label
    const rule = prefix || claudeRule ? choice.description : undefined
    return { ...choice, label, actionLabel, rule, prefix }
  })
}

export function ConversationApprovalChoices({ approval, engine, disabled, onDecide, inline }: {
  inline?: boolean
  approval: ConversationApproval
  engine: ConversationEngine
  disabled: boolean
  onDecide: (decision: string) => void
}) {
  const { t } = useTranslation('terminal')
  const choices = useApprovalChoices(approval, engine)
  if (!choices.length) return <small>{t('conversation.request.terminal')}</small>
  // Keep every native option, including policy-specific grants. Put the two
  // common actions last in both keyboard and visual order.
  if (inline) {
    const rank = (id: string) => id === 'accept' ? 2 : id === 'decline' ? 1 : 0
    choices.sort((a, b) => rank(a.id) - rank(b.id))
  }
  return <>{choices.map(choice => {
    const variant = choice.id === 'accept' ? 'primary' : choice.id === 'cancel' ? 'danger' : 'secondary'
    const hint = choice.description || (choice.id === 'acceptForSession' ? t('conversation.request.sessionHint') : undefined)
    return <Button key={choice.id} variant={inline ? 'plain' : variant} size="small" data-choice={choice.id}
      title={hint} disabled={disabled} onClick={() => onDecide(choice.id)}>
      {choice.label}{inline && choice.id === 'accept' && <ArrowRight size={13} aria-hidden />}
    </Button>
  })}</>
}
