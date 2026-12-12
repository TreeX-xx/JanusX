import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { ConversationApproval, ConversationEngine } from '../../../shared/conversation-display'

// See .agents/notes/agent/superagent/superagent-interface.md — Claude's permission hook
// sends a binary decision without a choice list. Explicit native choices always win.
const claudeChoices: NonNullable<ConversationApproval['choices']> = [
  { id: 'decline', label: 'Decline' },
  { id: 'accept', label: 'Allow once' },
]

export function ConversationApprovalChoices({ approval, engine, disabled, onDecide, primaryClass }: {
  approval: ConversationApproval
  engine: ConversationEngine
  disabled: boolean
  onDecide: (decision: string) => void
  primaryClass?: string
}) {
  const { t } = useTranslation('terminal')
  const choices = approval.choices ?? (engine === 'claude' ? claudeChoices : [])
  return <>{choices.map(choice => {
    const key = approval.permissionScope === 'turn' && choice.id === 'accept' ? 'acceptForTurn' : choice.id
    // ACP option IDs are opaque. An ID such as "accept" need not mean "allow once".
    const label = engine === 'agy' ? choice.label : t(`conversation.approvalChoices.${key}`, { defaultValue: choice.label })
    return <Button key={choice.id} variant="plain" title={choice.description}
      className={choice.id === 'accept' ? primaryClass : undefined} disabled={disabled}
      onClick={() => onDecide(choice.id)}>{label}</Button>
  })}</>
}
