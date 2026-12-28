// weave:agent-superagent-engines — reserved selection, never persisted as an API credential.
export const CODEX_ENGINE = 'janusx:codex-chatgpt'
export const CODEX_DEFAULT = 'Codex · ChatGPT'

export interface SuperAgentSelection {
  providerId: string
  modelId: string
}
export interface CodexUsageWindow {
  usedPercent: number
  windowDurationMins: number
  resetsAt?: number
}

export type CodexStatus =
  | { state: 'ready'; models: string[]; plan?: string; defaultModel?: string; reasoningEffort?: string }
  | { state: 'missing-cli' | 'login-required' | 'route-unavailable' | 'unavailable' }

// An absent binding means "follow Janus". A broken one must never do that implicitly.
export function superAgentSelection(value: unknown): SuperAgentSelection | undefined {
  if (!value || typeof value !== 'object') return
  const { providerId, modelId } = value as Partial<SuperAgentSelection>
  if (
    typeof providerId !== 'string' ||
    typeof modelId !== 'string' ||
    [providerId, modelId].some((id) => !id || id.length > 256 || id.trim() !== id || /[\r\n\0]/.test(id)) ||
    ['__proto__', 'constructor', 'prototype'].includes(providerId) ||
    (providerId === CODEX_ENGINE && modelId !== CODEX_DEFAULT && !validCodexModel(modelId))
  )
    return
  return { providerId, modelId }
}

export const validCodexModel = (id: unknown): id is string => typeof id === 'string' && /^[\w.-]{1,120}$/.test(id)

export function codexModel(id = CODEX_DEFAULT) {
  if (id === CODEX_DEFAULT) return undefined
  if (!validCodexModel(id)) throw new Error('Invalid Codex model')
  return id
}
