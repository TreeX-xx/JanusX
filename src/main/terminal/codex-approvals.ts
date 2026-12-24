// weave:workbench-conversation-native-chat
import { isDeepStrictEqual } from 'node:util'
import type { ConversationSnapshot } from '../../shared/conversation-display'
import type { CodexRpc } from './codex-managed-transport'
import { codexApprovalChoices } from './codex-questions'

type Approval = ConversationSnapshot['approvals'][number]

/** Only the empty Codex tool consent form is a decision. Keep actual forms and URL flows in the TUI. */
export function codexToolApproval(id: Approval['id'], params: CodexRpc) {
  const { mode, serverName, _meta: meta, requestedSchema: schema } = params
  if (typeof params.threadId !== 'string' || !params.threadId || mode !== 'form' || meta?.codex_approval_kind !== 'mcp_tool_call' ||
      typeof serverName !== 'string' || !serverName.trim() || typeof meta.tool_name !== 'string' || !meta.tool_name.trim() ||
      schema?.type !== 'object' || !schema.properties || typeof schema.properties !== 'object' ||
      Array.isArray(schema.properties) || Object.keys(schema.properties).length ||
      Object.keys(schema).some(key => !['type', 'properties', 'required', '$schema', 'additionalProperties', 'title', 'description'].includes(key)) ||
      (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.length))) return

  const persist = Array.isArray(meta.persist) ? meta.persist : []
  const decisions = new Map<string, unknown>()
  const choices: NonNullable<Approval['choices']> = []
  function allow(key: string, label: string, scope?: 'session' | 'always') {
    if (scope && !persist.includes(scope)) return
    choices.push({ id: key, label })
    decisions.set(key, { action: 'accept', content: null, _meta: scope ? { persist: scope } : null })
  }
  allow('accept', 'Allow once')
  allow('acceptForSession', 'Allow for this session', 'session')
  allow('acceptAlways', 'Always allow', 'always')
  choices.push({ id: 'cancelTool', label: 'Cancel tool call' })
  decisions.set('cancelTool', { action: 'cancel', content: null, _meta: { codex_approval_cancellation_reason: 'user' } })

  const args = meta.tool_params
  const description = [params.message, args && Object.keys(args).length ? JSON.stringify(args, null, 2) : undefined]
    .filter(value => typeof value === 'string' && value).join('\n')
  if (description.length > 32000) return
  const approval: Approval = {
    id, itemId: params.itemId ?? `mcp:${id}`, kind: 'command', toolName: `${serverName}.${meta.tool_name}`, description, choices,
  }
  return { approval, decisions }
}

/** Keep the exact native decision payload separate from its short display label. */
export function codexCommandChoices(params: CodexRpc, file: boolean) {
  const { availableDecisions, ...proposal } = params
  const { choices, decisions } = codexApprovalChoices(proposal, file)
  if (Array.isArray(availableDecisions)) {
    // The engine's default order is fixed. Follow Codex's order and ignore unknown grants.
    const ordered = new Set<typeof choices[number]>()
    for (const decision of availableDecisions) {
      const choice = choices.find(row => isDeepStrictEqual(decisions.get(row.id), decision))
      if (choice) ordered.add(choice)
    }
    for (const choice of choices) if (!ordered.has(choice)) decisions.delete(choice.id)
    choices.splice(0, choices.length, ...ordered)
  }
  for (const choice of choices) {
    if (choice.id === 'execpolicy') {
      choice.label = 'Always allow matching commands'
      // JSON preserves argument boundaries, including embedded spaces and quotes.
      choice.description = JSON.stringify(params.proposedExecpolicyAmendment)
    }
  }
  return { choices, decisions }
}
