import { Button } from '@janusx/ui'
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

export function ConversationApprovalChoices({ approval, engine, disabled, onDecide, primaryClass }: {
  approval: ConversationApproval
  engine: ConversationEngine
  disabled: boolean
  onDecide: (decision: string) => void
  primaryClass?: string
}) {
  const choices = useApprovalChoices(approval, engine)
  return <>{choices.map(choice => {
    return <Button key={choice.id} variant="plain" title={choice.description}
      className={choice.id === 'accept' ? primaryClass : undefined} disabled={disabled}
      onClick={() => onDecide(choice.id)}>{choice.label}</Button>
  })}</>
}
