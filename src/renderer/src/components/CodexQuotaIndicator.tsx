import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { create } from 'zustand'
import { FooterUsagePopover, useFooterUsagePopover } from './FooterUsagePopover'
import { isAccountQuotaFresh, QUOTA_DETAILS_MS, type CodexQuota, type CodexQuotaEvent, type CodexQuotaWindow, type QuotaReadReason } from '../../../shared/codex-quota'
import styles from './CodexQuotaIndicator.module.css'

// Main verifies which terminals share a subscription and sends each its own copy.
// Never infer membership from the previously focused terminal.
const snapshots = new Map<string, CodexQuota>()
const pending = new Map<string, Promise<void>>()
const useFooterQuota = create<{ id: string | null; quota: CodexQuota | null }>(() => ({ id: null, quota: null }))

function requestQuota(id: string, reason: QuotaReadReason) {
  if (!foreground()) return
  const quota = snapshots.get(id)
  if (quota && isAccountQuotaFresh(quota, reason, Date.now())) return
  if (pending.has(id) && (reason === 'visible' || reason === 'details')) return
  const request = window.electron.terminal.readCodexQuota?.(id, reason)
  if (!request) return
  pending.set(id, request)
  void request.catch(() => {}).finally(() => {
    if (pending.get(id) === request) pending.delete(id)
  })
  return request
}

// Stay subscribed across tab changes so hidden terminals receive updates and sign-outs.
export function useCodexQuotaEvents() {
  useLayoutEffect(() => {
    const receive = ({ id, quota, recheck }: CodexQuotaEvent) => {
      if (quota) snapshots.set(id, quota)
      else {
        snapshots.delete(id)
        pending.delete(id)
      }
      if (useFooterQuota.getState().id !== id) return
      useFooterQuota.setState({ quota })
      if (recheck) requestQuota(id, 'visible')
    }
    const off = window.electron.terminal.onCodexQuota?.(receive)
    const exit = window.electron.terminal.onExit(({ id }) => receive({ id, quota: null }))
    return () => {
      off?.()
      exit()
      snapshots.clear()
      pending.clear()
    }
  }, [])
}

export function CodexQuotaNotice({ id }: { id: string }) {
  const { t, i18n } = useTranslation('terminal')
  const quota = useFooterQuota(state => state.id === id && state.quota?.blocked ? state.quota : null)
  if (!quota) return null
  const resets = [quota.primary, quota.secondary].flatMap(w =>
    w && w.used >= 100 && w.resetsAt && w.resetsAt > Date.now() ? [w.resetsAt] : [])
  return <p role="status" className={styles.notice}>{t('quota.blocked')}
    {resets.length > 0 && ' ' + t('quota.nextReset', { time: formatTime(Math.min(...resets), i18n.language) })}</p>
}

function foreground() { return !document.hidden && document.hasFocus() }
function formatTime(ms: number, language: string) {
  return new Date(ms).toLocaleString(language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function compactPeriod(minutes: number | null) {
  if (!minutes) return '–'
  if (minutes % 1440 === 0) return `${minutes / 1440}d`
  if (minutes % 60 === 0) return `${minutes / 60}h`
  return `${minutes}m`
}

function quotaReading(window: CodexQuotaWindow) {
  const remaining = 100 - window.used
  const level = remaining < 5 ? 'danger' : remaining < 20 ? 'warning' : 'normal'
  const value = remaining > 0 && remaining < 0.1 ? '<0.1' : Number(remaining.toFixed(1))
  return { remaining, level, value }
}

function QuotaBar({ remaining }: { remaining: number }) {
  return <span className={styles.track} aria-hidden="true"><span style={{ width: `${remaining}%` }} /></span>
}

export function CodexQuotaIndicator({ id }: { id: string }) {
  const { t, i18n } = useTranslation('terminal')
  const quota = useFooterQuota(s => s.id === id ? s.quota : null)
  const popover = useFooterUsagePopover()
  const { open, close } = popover
  const [front, setFront] = useState(foreground)
  const [now, setNow] = useState(Date.now)
  const [refresh, setRefresh] = useState<'pending' | 'failed' | CodexQuota | null>(null)
  const read = useCallback((reason: QuotaReadReason) => requestQuota(id, reason), [id])
  useEffect(() => {
    if (refresh === null || refresh === 'pending') return
    if (!open) { setRefresh(null); return }
    const timer = window.setTimeout(() => setRefresh(null), 3000)
    return () => clearTimeout(timer)
  }, [open, refresh])
  useLayoutEffect(() => {
    useFooterQuota.setState({ id, quota: snapshots.get(id) ?? null })
    let mounted = true
    const visibility = () => {
      setFront(foreground())
      if (foreground()) { setNow(Date.now()); read('visible') }
    }
    // Wait for the workspace listener and skip transient mounts during rapid switches.
    queueMicrotask(() => { if (mounted) visibility() })
    window.addEventListener('focus', visibility)
    window.addEventListener('blur', visibility)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      mounted = false
      window.removeEventListener('focus', visibility)
      window.removeEventListener('blur', visibility)
      document.removeEventListener('visibilitychange', visibility)
      if (useFooterQuota.getState().id === id) useFooterQuota.setState({ id: null, quota: null })
    }
  }, [id, read])

  useLayoutEffect(() => {
    if (quota) setNow(Date.now())
    else close()
  }, [quota, close])

  useEffect(() => {
    if (open) { setNow(Date.now()); read('visible') }
  }, [open, read])
  useEffect(() => {
    if (!open || !front) return
    const fallback = window.setInterval(() => read('details'), QUOTA_DETAILS_MS)
    return () => clearInterval(fallback)
  }, [open, front, read])

  const windows = [quota?.primary, quota?.secondary].filter(w => w != null)
  const primaryReset = quota?.primary?.resetsAt
  const secondaryReset = quota?.secondary?.resetsAt
  useEffect(() => {
    if (!front) return
    const timers = new Set<number>()
    const schedule = (reset: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        if (Date.now() < reset) schedule(reset)
        else {
          setNow(Date.now())
          if (!timers.size) clearInterval(clock)
          read('reset')
        }
      }, Math.min(reset - Date.now(), 2_147_483_647))
      timers.add(timer)
    }
    for (const reset of new Set([primaryReset, secondaryReset])) {
      if (reset && reset > Date.now()) schedule(reset)
    }
    // The accessible countdown advances locally. Only a reset deadline triggers a read.
    const clock = timers.size ? window.setInterval(() => setNow(Date.now()), 30_000) : undefined
    return () => { clearInterval(clock); timers.forEach(window.clearTimeout) }
  }, [primaryReset, secondaryReset, front, read])

  if (!quota) return null
  const period = (minutes: number | null) => {
    if (!minutes) return t('quota.window')
    let duration = t('quota.minutes', { n: minutes })
    if (minutes % 1440 === 0) duration = t('quota.days', { n: minutes / 1440 })
    else if (minutes % 60 === 0) duration = t('quota.hours', { n: minutes / 60 })
    return t('quota.period', { duration })
  }
  const countdown = (reset: number | null) => {
    if (reset === null) return t('quota.resetUnknown')
    if (reset <= now) return t('quota.awaitingUpdate')
    const totalMinutes = Math.floor((reset - now) / 60_000)
    const days = Math.floor(totalMinutes / 1440)
    const hours = Math.floor(totalMinutes / 60) % 24
    const minutes = totalMinutes % 60
    if (days) return t('quota.days', { n: days }) + ' ' + t('quota.hours', { n: hours })
    if (hours) return t('quota.hours', { n: hours }) + ' ' + t('quota.minutes', { n: minutes })
    if (minutes) return t('quota.minutes', { n: minutes })
    return t('quota.lessThanMinute')
  }
  const title = t(quota.source === 'session' ? 'quota.sessionTitle' : 'quota.title')
  const refreshQuota = () => {
    if (refresh === 'pending') return
    const request = read('manual')
    if (!request) return
    setRefresh('pending')
    void request.then(() => setRefresh(quota.source === 'session' ? quota : null), () => setRefresh('failed'))
  }
  let status: string | undefined
  if (refresh === 'pending') status = t('quota.loading')
  else if (refresh === 'failed' || quota.unavailable) status = t('quota.unavailable')
  else if (!windows.length) status = t(quota.updatedAt === null ? 'quota.loading' : 'quota.unavailable')
  // The IPC reply and the new snapshot may arrive in either order.
  else if (quota.source === 'session' && refresh && refresh !== quota && refresh.updatedAt === quota.updatedAt) {
    status = t('quota.noNewReport')
  }
  const tightest = windows.reduce((a, b) => a.used >= b.used ? a : b, windows[0])
  const stamp = (ms: number) => formatTime(ms, i18n.language)
  return <FooterUsagePopover state={popover} kind="quota" label={title}
    trigger={<>
      <span className={styles.label}>{windows.length ? t('quota.remaining') : title}</span>
      {windows.map((w, i) => {
        const duration = countdown(w.resetsAt)
        const { remaining, level, value } = quotaReading(w)
        return <span key={i} className={styles.meter} data-level={level} data-tightest={w === tightest}>
          <span aria-hidden="true">{compactPeriod(w.minutes)}</span>
          <span className="sr-only">{period(w.minutes)}</span>
          <QuotaBar remaining={remaining} />
          <strong>{value}%</strong>
          <span className="sr-only"> · {w.resetsAt !== null && w.resetsAt > now ? t('quota.resetsIn', { duration }) : duration}</span>
        </span>
      })}
    </>}>
    {open && <>
      <header><strong>{title}</strong><button type="button" className={styles.refresh} aria-label={t('quota.refresh')} title={t('quota.refresh')}
        aria-busy={refresh === 'pending'} onClick={refreshQuota}><RefreshCw size={13} aria-hidden="true" /></button></header>
      {windows.map((w, i) => {
        const reset = w.resetsAt === null ? null : new Date(w.resetsAt)
        const { remaining, level, value } = quotaReading(w)
        return <div className={styles.row} key={i} data-level={level}>
          <div className={styles.rowHeading}><span>{period(w.minutes)}</span><strong>{t('quota.left', { n: value })}</strong></div>
          <QuotaBar remaining={remaining} />
          <dl className={styles.resetDetails}>
            {reset && <>
              <dt>{t('quota.resetDate')}</dt><dd>{reset.toLocaleDateString(i18n.language, { dateStyle: 'long' })}</dd>
              <dt>{t('quota.resetTime')}</dt><dd>{reset.toLocaleTimeString(i18n.language, { timeStyle: 'short' })}</dd>
            </>}
            <dt>{t('quota.timeUntilReset')}</dt><dd>{countdown(w.resetsAt)}</dd>
          </dl>
        </div>
      })}
      {status && <p role="status">{status}</p>}
      {quota.updatedAt !== null && <small className={styles.updated}>{t('quota.updated', { time: stamp(quota.updatedAt) })}</small>}
    </>}
  </FooterUsagePopover>
}
