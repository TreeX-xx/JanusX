// weave:terminal-usage-footer
import { isAccountQuotaFresh, QUOTA_FRESH_MS, QUOTA_MANUAL_MS, type CodexQuota,
  type CodexQuotaWindow, type QuotaReadReason } from '../../shared/codex-quota'
import type { CodexRpc } from './codex-managed-transport'

type RpcCall = (method: string, params: CodexRpc) => Promise<CodexRpc>
const slots = ['primary', 'secondary'] as const
const blank = (): CodexQuota => ({ source: 'account', primary: null, secondary: null, updatedAt: null, blocked: false, unavailable: false })

function officialEndpoint(value: unknown): boolean {
  if (value == null || value === '') return true
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      (url.hostname === 'api.openai.com' || url.hostname === 'chat.openai.com' || url.hostname === 'chatgpt.com' || url.hostname.endsWith('.chatgpt.com'))
  } catch { return false }
}

type Route = 'official' | 'local' | 'unsupported'
function endpointRoute(values: unknown[]): Route {
  let route: Route = 'official'
  for (const value of values) {
    if (officialEndpoint(value)) continue
    if (typeof value !== 'string' || !URL.canParse(value)) return 'unsupported'
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      !/^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname)) return 'unsupported'
    route = 'local'
  }
  return route
}

export function quotaLaunchRoute(env: NodeJS.ProcessEnv): Route {
  return endpointRoute([env.OPENAI_BASE_URL, env.CHATGPT_BASE_URL, env.CODEX_CHATGPT_BASE_URL])
}

function configRoute(config: CodexRpc | undefined, provider: string, launch: Route): Route {
  if (!config || launch === 'unsupported') return 'unsupported'
  const profile = config.profile ? config.profiles?.[config.profile] : undefined
  if ((profile?.model_provider ?? config.model_provider ?? provider) !== provider) return 'unsupported'
  const base = profile?.model_providers?.[provider]?.base_url ?? config.model_providers?.[provider]?.base_url
  if (provider !== 'openai') return endpointRoute([base]) === 'local' ? 'local' : 'unsupported'
  const route = endpointRoute([base, profile?.openai_base_url ?? config.openai_base_url, profile?.chatgpt_base_url ?? config.chatgpt_base_url])
  return route === 'official' ? launch : route
}

function quotaWindow(raw: CodexRpc | null, now: number): CodexQuotaWindow | null {
  if (!raw || typeof raw.usedPercent !== 'number' || !Number.isFinite(raw.usedPercent)) return null
  return {
    used: Math.max(0, Math.min(100, raw.usedPercent)),
    minutes: Number.isFinite(raw.windowDurationMins) && raw.windowDurationMins > 0 ? raw.windowDurationMins : null,
    resetsAt: Number.isFinite(raw.resetsAt) && raw.resetsAt > 0 ? raw.resetsAt * 1000 : null,
    updatedAt: now,
  }
}

function retryDelay(error: unknown, now: number): number {
  const err = error as { code?: number; data?: CodexRpc; message?: string } | null
  const data = err?.data
  const header = data?.headers?.['retry-after'] ?? data?.headers?.['Retry-After'] ?? data?.retryAfterSeconds ?? data?.retry_after_seconds
    ?? err?.message?.match(/retry-after[:=]\s*([\d.]+)/i)?.[1]
  const ms = header == null ? NaN : Number.isFinite(Number(header)) ? Number(header) * 1000 : Date.parse(String(header)) - now
  if (Number.isFinite(ms)) return Math.max(QUOTA_MANUAL_MS, ms)
  return err?.code === 429 || data?.status === 429 || /\b429\b/.test(err?.message ?? '') ? QUOTA_FRESH_MS : QUOTA_MANUAL_MS
}

// Order updates before awaiting identity or the network. A delayed first push can
// still fill an untouched window, even if a sibling already updated the other one.
let sequence = 0

class AccountReading {
  quota = blank()
  private pending?: Promise<boolean>
  private retryAt = 0
  private lastAttempt = -Infinity
  readonly listeners = new Set<() => void>()
  private revisions = { primary: 0, secondary: 0, credits: 0, restriction: 0 }
  private lastBroadcast = -Infinity
  private hasCredits = false
  private restricted = false

  private accept(field: keyof typeof this.revisions, revision: number): boolean {
    if (revision <= this.revisions[field]) return false
    this.revisions[field] = revision
    return true
  }

  private notify(): void {
    this.lastBroadcast = Date.now()
    for (const listener of this.listeners) listener()
  }

  push(raw: CodexRpc, revision: number): void {
    const now = Date.now()
    const next = { ...this.quota }
    let merged = false
    let changed = false
    for (const slot of slots) {
      const window = quotaWindow(raw[slot], now)
      if (!window || !this.accept(slot, revision)) continue
      const prior = next[slot]
      changed ||= !prior || prior.used !== window.used || prior.minutes !== window.minutes || prior.resetsAt !== window.resetsAt
      next[slot] = window
      merged = true
    }
    if (raw.credits && this.accept('credits', revision)) {
      this.hasCredits = raw.credits.hasCredits === true || raw.credits.unlimited === true
      merged = true
    }
    if (raw.rateLimitReachedType && this.accept('restriction', revision)) {
      this.restricted = true
      merged = true
    }
    if (!merged) return
    const blocked = this.restricted && !this.hasCredits
    changed ||= blocked !== next.blocked
    // A partial push alone must not suppress the first full read when the tab opens.
    const complete = next.updatedAt !== null || (next.primary !== null && next.secondary !== null)
    this.quota = { ...next, blocked, updatedAt: complete ? now : null }
    if (changed || now - this.lastBroadcast >= QUOTA_FRESH_MS) this.notify()
  }

  async read(reason: QuotaReadReason, fetch: () => Promise<CodexRpc>, current: () => boolean): Promise<void> {
    if (this.pending) {
      const applied = await this.pending
      if (!applied && current()) await this.read(reason, fetch, current)
      return
    }
    const now = Date.now()
    if (now < this.retryAt) return
    if (reason === 'manual' ? now - this.lastAttempt < QUOTA_MANUAL_MS : isAccountQuotaFresh(this.quota, reason, now)) return
    this.lastAttempt = now
    const revision = ++sequence
    this.pending = fetch().then(result => {
      if (!current()) return false
      const raw = result.rateLimitsByLimitId?.codex ?? result.rateLimits
      if (!raw || raw.limitId && raw.limitId !== 'codex') throw new Error('No Codex allowance')
      const updatedAt = Date.now()
      const next = { ...this.quota, updatedAt, unavailable: false }
      if (raw.credits && this.accept('credits', revision)) {
        this.hasCredits = raw.credits.hasCredits === true || raw.credits.unlimited === true
      }
      if ((typeof result.ordinaryUsageAllowed === 'boolean' || raw.rateLimitReachedType) && this.accept('restriction', revision)) {
        this.restricted = result.ordinaryUsageAllowed !== true
      }
      next.blocked = this.restricted && !this.hasCredits
      for (const slot of slots) {
        if (this.accept(slot, revision)) next[slot] = quotaWindow(raw[slot], updatedAt)
      }
      this.quota = next
      return true
    }).catch(error => {
      if (!current()) return false
      this.retryAt = Date.now() + retryDelay(error, Date.now())
      this.quota = { ...this.quota, unavailable: true }
      return true
    }).then(applied => {
      if (!applied) this.lastAttempt = -Infinity
      return applied
    }).finally(() => { this.pending = undefined; this.notify() })
    await this.pending
  }
}

const accounts = new Map<string, AccountReading>()
type Binding = { source: 'session' } | { source: 'account'; key: string; accountId?: string }

/** A binding belongs to one live Codex connection. Only sanitized windows leave the main process. */
export class CodexQuotaSession {
  private generation = 0
  private key?: string
  private account?: AccountReading
  private binding?: { scope: string; expires: number; result: Promise<Binding | null> }
  private reported?: CodexQuota | null
  private reportRevision = 0
  private readonly publish = () => this.emit(this.account?.quota ?? null)
  constructor(private readonly id: string, private readonly call: RpcCall, private readonly emit: (q: CodexQuota | null, recheck?: boolean) => void) {}

  invalidate(recheck = false): void {
    this.generation++
    this.binding = undefined
    this.reported = undefined
    this.detach()
    this.emit(null, recheck)
  }

  private detach(): void {
    this.account?.listeners.delete(this.publish)
    if (this.key && this.account?.listeners.size === 0) accounts.delete(this.key)
    this.key = undefined
    this.account = undefined
  }

  private async identity(cwd: string, provider: string, launch: Route): Promise<Binding | null> {
    const { config } = await this.call('config/read', { cwd, includeLayers: false })
    const route = configRoute(config, provider, launch)
    if (route === 'local') return { source: 'session' }
    if (route !== 'official') return null
    const result = await this.call('account/read', { refreshToken: false })
    if (result.account?.type !== 'chatgpt' || result.requiresOpenaiAuth === false || !officialEndpoint(result.workspaceRouting?.backendOrigin)) return null
    // The account type also covers externally supplied ChatGPT tokens. Ask for the mode only.
    const status = await this.call('getAuthStatus', { includeToken: false, refreshToken: false })
    if (status.authMethod !== 'chatgpt') return null
    let accountId: string | undefined = result.workspaceRouting?.chatgptAccountId
    const user = result.userId || result.account.email
    if (!accountId && user) {
      // Older CLIs omit routing metadata. Use an exact active workspace when available.
      const list = await this.call('accountSession/list', { refreshWorkspaceMetadata: false }).catch(() => null)
      const active = list?.sessions?.find((s: CodexRpc) => s.isActive && s.sessionId === list.activeSessionId &&
        (result.userId ? s.userId === result.userId : s.email === user))
      accountId = active?.selectedWorkspaceAccountId ?? undefined
    }
    // Never share by email or workspace display name alone.
    const key = accountId && user ? [accountId, user] : ['terminal', this.id, user, accountId, result.account.workspaceName]
    return { source: 'account', key: JSON.stringify(key), accountId }
  }

  private async bind(cwd: string, provider: string, launch: Route): Promise<Binding | null> {
    const scope = JSON.stringify([cwd, provider, launch])
    if (this.binding && this.binding.scope !== scope) this.invalidate()
    if (!this.binding || Date.now() >= this.binding.expires) {
      this.binding = { scope, expires: Infinity, result: this.identity(cwd, provider, launch).catch(() => null) }
    }
    const binding = this.binding
    const identity = await binding.result
    if (binding !== this.binding) return null
    // Only the first waiter attaches the binding. Cache hits don't extend its lifetime.
    if (binding.expires !== Infinity) return identity
    binding.expires = Date.now() + (identity ? QUOTA_FRESH_MS : QUOTA_MANUAL_MS)
    if (!identity) {
      this.detach()
      this.reported = undefined
      this.emit(null)
      return null
    }
    if (identity.source === 'session') {
      if (this.account) this.emit(null)
      this.detach()
      this.reported ??= null
      return identity
    }
    this.reported = undefined
    if (this.key !== identity.key) {
      this.detach()
      this.key = identity.key
      this.account = accounts.get(this.key) ?? new AccountReading()
      accounts.set(this.key, this.account)
      this.account.listeners.add(this.publish)
    }
    return identity
  }

  async read(cwd: string, reason: QuotaReadReason, provider = 'openai', launch: Route = 'official',
    readReport?: (current: () => boolean) => Promise<CodexQuota | null>): Promise<void> {
    const binding = this.bind(cwd, provider, launch)
    const epoch = this.generation
    const revision = ++this.reportRevision
    const identity = await binding
    if (!identity || epoch !== this.generation) return
    if (identity.source === 'session') {
      const currentReport = () => epoch === this.generation && revision === this.reportRevision
      if (!currentReport()) return
      const report = await readReport?.(currentReport)
      if (currentReport()) {
        this.reported = report ?? null
        this.emit(this.reported)
      }
      return
    }
    const account = this.account!
    this.publish()
    const current = () => epoch === this.generation && this.account === account
    await account.read(reason, async () => {
      const result = await this.call('account/rateLimits/read', { excludeResetCreditDetails: true })
      if (current() && identity.accountId && result.accountId && result.accountId !== identity.accountId) this.invalidate()
      return result
    }, current)
  }

  async push(raw?: CodexRpc, cwd?: string, provider = 'openai', launch: Route = 'official'): Promise<void> {
    if (!raw || (raw.limitId && raw.limitId !== 'codex') || this.usesReportedQuota || provider !== 'openai' || launch !== 'official') return
    const revision = ++sequence
    // An unselected terminal can be the first to report usage. Bind it without polling.
    if (!this.account && cwd) {
      const identity = await this.bind(cwd, provider, launch)
      if (identity?.source !== 'account' || identity.key !== this.key) return
    }
    this.account?.push(raw, revision)
  }

  get usesReportedQuota(): boolean { return this.reported !== undefined }

  recheckReport(): void {
    if (this.reported !== undefined) this.emit(this.reported, true)
  }
}
