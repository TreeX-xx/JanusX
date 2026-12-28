// weave:agent-superagent-engines — reserved selection, never persisted as an API credential.
export const CODEX_ENGINE = 'janusx:codex-chatgpt'
export const CODEX_DEFAULT = 'Codex · ChatGPT'
export const CODEX_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'] as const
export type CodexEffort = typeof CODEX_EFFORTS[number]
export function isCodexEffort(value: unknown): value is CodexEffort {
  return CODEX_EFFORTS.some(level => level === value)
}

export interface SuperAgentSelection {
  providerId: string
  modelId: string
  reasoningEffort?: CodexEffort
}
export interface CodexUsageWindow {
  usedPercent: number
  windowDurationMins: number
  resetsAt?: number
}

export type CodexStatus =
  | { state: 'ready'; models: string[]; plan?: string; defaultModel?: string; reasoningEffort?: CodexEffort; effortsByModel?: Record<string, CodexEffort[]>; defaultsByModel?: Record<string, CodexEffort> }
  | { state: 'missing-cli' | 'login-required' | 'route-unavailable' | 'unavailable' }

export function codexEfforts(status: CodexStatus | undefined, modelId: string): CodexEffort[] {
  if (status?.state !== 'ready') return []
  const id = modelId === CODEX_DEFAULT ? status.defaultModel : modelId
  const levels = id && status.effortsByModel?.[id]
  return Array.isArray(levels) ? levels : []
}

export function codexDefaultEffort(status: CodexStatus | undefined, modelId: string) {
  if (status?.state !== 'ready') return
  const id = modelId === CODEX_DEFAULT ? status.defaultModel : modelId
  const levels = codexEfforts(status, modelId)
  if (status.reasoningEffort && (!levels.length || levels.includes(status.reasoningEffort))) return status.reasoningEffort
  const fallback = id ? status.defaultsByModel?.[id] : undefined
  return fallback && levels.includes(fallback) ? fallback : undefined
}

export function codexSelection(status: CodexStatus | undefined, modelId: string, effort?: CodexEffort): SuperAgentSelection {
  return { providerId: CODEX_ENGINE, modelId,
    ...(effort && codexEfforts(status, modelId).includes(effort) && { reasoningEffort: effort }) }
}

// An absent binding means "follow Janus". A broken one must never do that implicitly.
export function superAgentSelection(value: unknown): SuperAgentSelection | undefined {
  if (!value || typeof value !== 'object') return
  const { providerId, modelId, reasoningEffort } = value as Partial<SuperAgentSelection>
  if (
    typeof providerId !== 'string' ||
    typeof modelId !== 'string' ||
    [providerId, modelId].some((id) => !id || id.length > 256 || id.trim() !== id || /[\r\n\0]/.test(id)) ||
    ['__proto__', 'constructor', 'prototype'].includes(providerId) ||
    (reasoningEffort !== undefined && (providerId !== CODEX_ENGINE || !isCodexEffort(reasoningEffort))) ||
    (providerId === CODEX_ENGINE && modelId !== CODEX_DEFAULT && !validCodexModel(modelId))
  )
    return
  return { providerId, modelId, ...(reasoningEffort && { reasoningEffort }) }
}

export const validCodexModel = (id: unknown): id is string => typeof id === 'string' && /^[\w.-]{1,120}$/.test(id)

export function codexModel(id = CODEX_DEFAULT) {
  if (id === CODEX_DEFAULT) return undefined
  if (!validCodexModel(id)) throw new Error('Invalid Codex model')
  return id
}
