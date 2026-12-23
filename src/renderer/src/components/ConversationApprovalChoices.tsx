import { Button } from '@janusx/ui'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationApproval, ConversationEngine } from '../../../shared/conversation-display'

// See weave:agent-superagent-work-items — Claude's permission hook
// sends a binary decision without a choice list. Explicit native choices always win.
const claudeChoices: NonNullable<ConversationApproval['choices']> = [
  { id: 'decline', label: 'Decline' },
  { id: 'accept', label: 'Allow once' },
]

export function useApprovalChoices(approval: ConversationApproval, engine: ConversationEngine) {
  const { t } = useTranslation('terminal')
  const choices = approval.choices ?? (engine === 'claude' ? claudeChoices : [])
  return choices.map(choice => {
    const key = approval.permissionScope === 'turn' && choice.id === 'accept' ? 'acceptForTurn' : choice.id
    // ACP IDs and policy choices are opaque. Only translate known native decisions.
    const known = ['accept', 'acceptForSession', 'decline', 'cancel'].includes(choice.id)
    const label = engine === 'agy' || !known ? choice.label : t(`conversation.approvalChoices.${key}`, { defaultValue: choice.label })
    return { ...choice, label }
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
