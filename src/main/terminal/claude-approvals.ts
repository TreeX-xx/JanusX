// weave:workbench-conversation-native-chat
import { createHash } from 'node:crypto'
import type { ConversationApproval } from '../../shared/conversation-display'

type Json = Record<string, unknown>

// PermissionRequest may have no tool_use_id. Match the complete input from
// Mods, keeping only a fingerprint on the tool record, never a truncated key.
export function claudeMcpTarget(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const text = JSON.stringify(input, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)
  if (text.length <= 16000) return createHash('sha256').update(text).digest('hex')
}

const object = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

/** A native suggestion can also change modes or grant unrelated tools. Only
 * offer a scoped allow rule for this tool, with its actual destination. */
export function claudeRuleChoice(name: string, suggestions: unknown) {
  if (!Array.isArray(suggestions) || suggestions.length !== 1) return
  const update = suggestions[0]
  if (!object(update) || update.type !== 'addRules' || update.behavior !== 'allow' ||
      (update.destination !== 'session' && update.destination !== 'localSettings') ||
      !Array.isArray(update.rules) || update.rules.length !== 1) return
  if (Object.keys(update).some(key => !['type', 'behavior', 'destination', 'rules'].includes(key))) return
  const rule = update.rules[0]
  if (!object(rule) || Object.keys(rule).some(key => key !== 'toolName' && key !== 'ruleContent') || rule.toolName !== name || (rule.ruleContent !== undefined &&
      (typeof rule.ruleContent !== 'string' || !rule.ruleContent.trim()))) return
  if ((name === 'Bash' || name === 'PowerShell') && (!rule.ruleContent || rule.ruleContent === '*')) return
  const local = update.destination === 'localSettings'
  const choice = { id: local ? 'allowLocalRule' : 'allowSessionRule',
    label: local ? 'Always allow in this project' : 'Allow for this session',
    description: rule.ruleContent ? `${name}(${rule.ruleContent})` : name }
  const choices: ConversationApproval['choices'] = [
    { id: 'accept', label: 'Allow once' }, choice, { id: 'decline', label: 'Decline' },
  ]
  return { choices, id: choice.id, update: structuredClone(update) }
}
