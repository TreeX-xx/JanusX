// Note: .agents/notes/workspace/projects/runtime-drawer-cards-resize.md
export type QuotaReadReason = 'visible' | 'details' | 'manual' | 'reset'
export const QUOTA_FRESH_MS = 60_000
export const QUOTA_DETAILS_MS = 5 * 60_000
export const QUOTA_MANUAL_MS = 10_000

export interface CodexQuotaWindow {
  used: number
  minutes: number | null
  resetsAt: number | null // Unix milliseconds
  updatedAt: number
}
export interface CodexQuota {
  source: 'account' | 'session'
  primary: CodexQuotaWindow | null
  secondary: CodexQuotaWindow | null
  updatedAt: number | null
  unavailable: boolean
  blocked: boolean
}
export interface CodexQuotaEvent {
  id: string
  quota: CodexQuota | null
  recheck?: boolean
}

// A push can update just one window. The other window still has its own deadline.
export function isAccountQuotaFresh(quota: CodexQuota, reason: QuotaReadReason, now: number): boolean {
  if (quota.source !== 'account' || quota.unavailable || reason === 'manual' || quota.updatedAt === null) return false
  const maxAge = reason === 'details' ? QUOTA_DETAILS_MS : QUOTA_FRESH_MS
  return now - quota.updatedAt < maxAge && [quota.primary, quota.secondary].every(window =>
    !window || (now - window.updatedAt < maxAge &&
      !(window.resetsAt !== null && window.updatedAt < window.resetsAt && window.resetsAt <= now)))
}
