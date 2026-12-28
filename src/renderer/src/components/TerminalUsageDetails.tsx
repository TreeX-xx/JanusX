// direct usage content and terminal lifetime — see weave:terminal-usage-usage-panel
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { Terminal } from '@/types'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import type { OutputSpeedReading } from '../../../shared/ipc/terminal'
import { resolveContextWindows } from '@/lib/runtime-telemetry'
import { contextPercentLabel, contextRatio, formatTokenCount, modelLabel, providerLabel, useContextRatioColor } from '@/lib/terminal-labels'
import { getTerminalStatusVisual } from '@/lib/terminal-sidebar-visual'
import { cacheSplitFor, formatUsageRate } from '@/lib/usage-stats'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { TerminalStatusLight } from './ui/TerminalStatusLight'
import { FooterUsagePopover, useFooterUsagePopover } from './FooterUsagePopover'
import { useReducedMotion } from './shared/CardFrame'
import styles from './TerminalUsageDetails.module.css'

const tokenCount = (value?: number) => value === undefined ? '–' : value.toLocaleString('en-US')

/**
 * 运行时间：本次终端实例从 telemetryStartedAt 到当前的时长。异常退出且保留的
 * 终端以退出时的 updatedAt 为结束时间；启动时间缺失时显示「–」。
 */
export function formatRuntimeDuration(terminal: Terminal, now: number = Date.now()): string {
  const startedAt = terminal.telemetryStartedAt
  const end = terminal.exitCode === undefined ? now : terminal.updatedAt
  const seconds = startedAt === undefined || end === undefined ? undefined : Math.max(0, Math.floor((end - startedAt) / 1000))
  return seconds === undefined
    ? '–'
    : `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

// One tick for the whole drawer lets React commit all running clocks together.
const runtimeClocks = new Set<(now: number) => void>()
let runtimeTimer: number | undefined

export function TerminalRuntime({ terminal, live = true }: { terminal: Terminal; live?: boolean }) {
  const { t } = useI18n('terminal')
  const [now, setNow] = useState(Date.now)
  const startedAt = terminal.telemetryStartedAt
  useEffect(() => {
    if (!live || startedAt === undefined || terminal.exitCode !== undefined) return
    setNow(Date.now())
    runtimeClocks.add(setNow)
    if (runtimeTimer === undefined) {
      runtimeTimer = window.setInterval(() => {
        const now = Date.now()
        for (const update of runtimeClocks) update(now)
      }, 1000)
    }
    return () => {
      runtimeClocks.delete(setNow)
      if (!runtimeClocks.size) {
        window.clearInterval(runtimeTimer)
        runtimeTimer = undefined
      }
    }
  }, [startedAt, terminal.exitCode, live])
  return <span className="shrink-0 tabular-nums text-[10px] text-[var(--shell-muted)]">{t('terminal:context.row.runtime')} {formatRuntimeDuration(terminal, now)}</span>
}

/**
 * 会话累计缓存命中率：与设置页统计共用 `cacheSplitFor` 口径（命中为缓存读取，
 * 未命中为新鲜输入加缓存写入，输出不入分母），只是范围收窄到本终端绑定的会话。
 * 缺少缓存读取或新鲜输入字段时显示「–」，明确的零命中显示 `0.0%`。
 */
function cacheHitRateLabel(terminal: Terminal): string {
  const { cacheReadTokens, inputTokens, cacheWriteTokens } = terminal
  if (cacheReadTokens === undefined || inputTokens === undefined) return '–'
  const split = cacheSplitFor(cacheReadTokens, inputTokens, cacheWriteTokens ?? 0)
  return formatUsageRate(split.rate)
}

/**
 * 用量统计的唯一定义：抽屉卡片（grid）与悬浮提示（rows）都从这里取数，
 * 两边内容不会漂移。展开态一律用精确值；紧凑值只属于折叠徽章。
 */
function usageStatEntries(terminal: Terminal, t: (key: string) => string) {
  return [
    { key: 'cacheHitRate', label: t('terminal:context.row.cacheHitRate'), value: cacheHitRateLabel(terminal) },
    { key: 'cacheRead', label: t('terminal:context.row.cacheRead'), value: tokenCount(terminal.cacheReadTokens) },
    { key: 'cacheWrite', label: t('terminal:context.row.cacheWrite'), value: tokenCount(terminal.cacheWriteTokens) },
    { key: 'sessionTotal', label: t('terminal:context.row.sessionTotal'), value: tokenCount(terminal.totalTokens) },
    { key: 'inputOutput', label: t('terminal:context.row.inputOutput'), value: `${tokenCount(terminal.inputTokens)} / ${tokenCount(terminal.outputTokens)}` },
  ]
}

/** Cards add the confirmed compaction count to the same cumulative statistics. */
export function TerminalUsageStats({ terminal, layout }: { terminal: Terminal; layout: 'grid' | 'rows' }) {
  const { t } = useI18n('terminal')
  const stats = usageStatEntries(terminal, t)

  if (layout === 'rows') {
    return (
      <span className="grid gap-0.5">
        {stats.map((stat) => (
          <span key={stat.key} className="flex items-baseline justify-between gap-4">
            <span className="text-[10px] text-[var(--shell-muted)]">{stat.label}</span>
            <span className="text-[var(--shell-text)]">{stat.value}</span>
          </span>
        ))}
      </span>
    )
  }

  return (
    <span className={styles.metrics}>
      {[...stats, { key: 'compactions', label: t('terminal:context.row.compactions'), value: tokenCount(terminal.compactionCountConfidence === 'exact' ? terminal.compactionCount ?? 0 : undefined) }].map((stat) => (
        <span key={stat.key}>
          <span>{stat.label}</span>
          <strong>{stat.value}</strong>
        </span>
      ))}
    </span>
  )
}

/** 悬浮提示的上下文明细：占用/窗口与占比、剩余、运行窗口、模型容量、压缩次数。 */
function TerminalContextFacts({ terminal, moreOnly = false }: { terminal: Terminal; moreOnly?: boolean }) {
  const { t } = useI18n('terminal')
  const windows = resolveContextWindows(terminal.preset, terminal.detectedModel, terminal.contextWindowTokens)
  const color = useContextRatioColor(contextRatio(terminal))
  const remaining = windows.effectiveWindow === undefined || terminal.contextTokens === undefined
    ? undefined : Math.max(0, windows.effectiveWindow - terminal.contextTokens)
  const facts: Array<{ key: string; label: string; value: string; accent?: string }> = [
    { key: 'context', label: t('terminal:context.row.context'), value: `${tokenCount(terminal.contextTokens)} / ${tokenCount(windows.effectiveWindow)}`, accent: color },
    { key: 'remaining', label: t('terminal:context.row.remaining'), value: tokenCount(remaining) },
    { key: 'runtimeWindow', label: t('terminal:context.row.runtimeWindow'), value: tokenCount(windows.runtimeWindow) },
    { key: 'modelCapacity', label: t('terminal:context.row.modelCapacity'), value: tokenCount(windows.modelCapacity) },
    { key: 'compactions', label: t('terminal:context.row.compactions'), value: tokenCount(terminal.compactionCountConfidence === 'exact' ? terminal.compactionCount ?? 0 : undefined) },
  ]
  return (
    <span className="grid gap-0.5">
      {facts.filter(fact => !moreOnly || (fact.key !== 'context' && fact.key !== 'compactions')).map((fact) => (
        <span key={fact.key} className="flex items-baseline justify-between gap-4">
          <span className="text-[10px] text-[var(--shell-muted)]">{fact.label}</span>
          <span className="flex items-baseline gap-1.5">
            <span className="text-[var(--shell-text)]">{fact.value}</span>
            {fact.accent && windows.effectiveWindow !== undefined && <span style={{ color: fact.accent }}>{contextPercentLabel(terminal)}</span>}
          </span>
        </span>
      ))}
    </span>
  )
}

function useOutputSpeed(terminal: Terminal) {
  const enabled = useConversationPreferences(s => s.showOutputSpeed)
  const id = enabled && terminal.exitCode === undefined && (terminal.preset === 'codex' || terminal.preset === 'claude')
    ? terminal.id : undefined
  const [sample, setSample] = useState<{ id: string; speed: OutputSpeedReading }>()
  useLayoutEffect(() => {
    if (!id || !window.electron.terminal.onOutputSpeed) return
    let off: (() => void) | undefined
    const subscribe = () => {
      off?.()
      if (document.hidden) setSample(undefined)
      off = document.hidden ? undefined : window.electron.terminal.onOutputSpeed?.(setSample, id)
    }
    subscribe()
    document.addEventListener('visibilitychange', subscribe)
    return () => {
      document.removeEventListener('visibilitychange', subscribe)
      off?.()
      setSample(undefined)
    }
  }, [id])
  if (!id || sample?.id !== id) return
  if (terminal.status === 'needs-input' || terminal.status === 'needs-approval' || terminal.status === 'error' || terminal.status === 'degraded') {
    return { ...sample.speed, live: undefined, recent: false }
  }
  return sample.speed
}

const speedText = (value: number) => `≈${value.toFixed(1)} tok/s`

function OutputSpeedLabel({ rate }: { rate?: number }) {
  const reduced = useReducedMotion()
  const [last, setLast] = useState(rate)
  if (rate !== undefined && last !== rate) setLast(rate)
  if (last === undefined || (rate === undefined && reduced)) return null
  return <span className={styles.speed} data-output-speed="" data-idle={rate === undefined}
    onAnimationEnd={() => { if (rate === undefined) setLast(undefined) }}>{speedText(last)}</span>
}

function OutputSpeedDetails({ speed }: { speed: OutputSpeedReading }) {
  const { t } = useI18n('terminal')
  const rows = (['live', 'current', 'previous'] as const).filter(key => speed[key] !== undefined)
  if (!rows.length) return null
  return <div className="grid gap-0.5 border-t pt-1.5" style={{ borderColor: 'var(--shell-border-soft)' }}>
    <span className="text-[10px] text-[var(--shell-muted)]">{t('terminal:context.speed.title')}</span>
    {rows.map(key => <span key={key} className="flex items-baseline justify-between gap-4">
      <span className="text-[10px] text-[var(--shell-muted)]">{t(`terminal:context.speed.${key}`)}</span>
      <span className="text-[var(--shell-text)]">{speedText(speed[key]!)}</span>
    </span>)}
  </div>
}

function TerminalContextDetails({ terminal, speed }: { terminal: Terminal; speed?: OutputSpeedReading }) {
  const { t } = useI18n('terminal')
  return <div className="grid min-w-0 gap-1.5">
    <header className="flex items-baseline justify-between gap-3">
      <strong className="min-w-0 truncate font-semibold text-[var(--shell-text)]">
        {providerLabel(terminal.preset, t)} · {terminal.detectedModel ?? '–'}
      </strong>
      <span className="shrink-0 text-[10px] text-[var(--shell-muted)]">{t('terminal:context.row.runtime')} {formatRuntimeDuration(terminal)}</span>
    </header>
    <TerminalContextFacts terminal={terminal} />
    {speed && <OutputSpeedDetails speed={speed} />}
    <span className="border-t pt-1.5" style={{ borderColor: 'var(--shell-border-soft)' }}>
      <TerminalUsageStats terminal={terminal} layout="rows" />
    </span>
  </div>
}

// Share one animated value between the arc and its number. Retarget from the last frame.
function useContextProgress(target: number) {
  const [progress, setProgress] = useState(target)
  const current = useRef(target)
  const reduced = useReducedMotion()
  useLayoutEffect(() => {
    const from = current.current
    if (from === target) return
    if (reduced) {
      current.current = target
      setProgress(target)
      return
    }
    const start = performance.now()
    let frame: number
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 220))
      current.current = target + (from - target) * (1 - t) ** 3
      setProgress(current.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, reduced])
  return progress
}

/** Footer context ring and visible output speed — see weave:terminal-usage-footer */
export function TerminalContextIndicator({ terminal }: { terminal: Terminal }) {
  const { t } = useI18n('terminal')
  const speed = useOutputSpeed(terminal)
  const rate = speed?.recent ? speed.previous : speed?.live
  const popover = useFooterUsagePopover()
  const ratio = contextRatio(terminal)
  const progress = useContextProgress(ratio ?? 0)
  const color = useContextRatioColor(ratio)
  const used = terminal.contextTokens === undefined ? '–' : formatTokenCount(terminal.contextTokens)
  return <FooterUsagePopover state={popover} kind="context" label={`${t('terminal:context.row.context')} · ${ratio === undefined ? tokenCount(terminal.contextTokens) : contextPercentLabel(terminal)}`}
    trigger={<>
      {speed && <OutputSpeedLabel key={terminal.id} rate={rate} />}
      <svg className={styles.ring} width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"
        style={{ color: ratio !== undefined && ratio <= 0.7 ? 'var(--shell-muted)' : color }}>
        <circle className={styles.ringTrack} cx="10" cy="10" r="7" />
        {progress > 0 && <circle className={styles.ringValue} cx="10" cy="10" r="7" pathLength="100"
          strokeDasharray={`${progress * 100} 100`} />}
      </svg>
      <span className={styles.contextLabel}>{t('terminal:context.row.context')}</span>
      <span className={styles.percent} data-context-percent="">{ratio === undefined ? used : `${(progress * 100).toFixed(1)}%`}</span>
    </>}>
    <TerminalContextDetails terminal={terminal} speed={speed} />
  </FooterUsagePopover>
}

export const TerminalUsageCard = memo(function TerminalUsageCard({ terminal, active, visible, mounted, workspaceName, onSelect }: {
  terminal: Terminal; active: boolean; visible: boolean; mounted: boolean; workspaceName?: string; onSelect: (id: string) => void
}) {
  // Preserve disclosure state per terminal, but release the metrics and their
  // subscriptions once the drawer's exit animation finishes.
  const [expanded, setExpanded] = useState(false)
  const { t } = useI18n('terminal')
  if (!mounted) return null
  const ratio = contextRatio(terminal)
  const windows = resolveContextWindows(terminal.preset, terminal.detectedModel, terminal.contextWindowTokens)
  const status = t(getTerminalStatusVisual(terminal.status).labelKey)
  return <article className={styles.card} data-runtime-card="" data-current={active}>
    <button type="button" className={styles.cardMain} aria-current={active ? 'true' : undefined}
      aria-label={`${providerLabel(terminal.preset, t)} · ${status} · ${terminal.cwd}`} onClick={() => onSelect(terminal.id)}>
      <span className={styles.cardTop}>
        <span className={styles.identity}>
          <TerminalPresetIcon preset={terminal.preset} className="h-[19px] w-[19px] shrink-0" />
          <span><strong>{providerLabel(terminal.preset, t)}</strong><span title={modelLabel(terminal, t)}>{modelLabel(terminal, t)}</span></span>
        </span>
        <span className={styles.status}><TerminalStatusLight status={terminal.status} compact />{status}</span>
      </span>
      <ThemedTooltip variant="panel" label={<TerminalContextDetails terminal={terminal} />}>
        <span className={styles.context}>
          <span className={styles.contextHead}><span>{t('terminal:context.row.context')}</span><strong>{tokenCount(terminal.contextTokens)} / {tokenCount(windows.effectiveWindow)}</strong><span>{ratio === undefined ? '–' : contextPercentLabel(terminal)}</span></span>
          <span className={styles.contextTrack}><span style={{ width: `${(ratio ?? 0) * 100}%` }} /></span>
        </span>
      </ThemedTooltip>
      <TerminalUsageStats terminal={terminal} layout="grid" />
      <span className={styles.cardFoot}><span title={terminal.cwd}>{workspaceName ?? terminal.cwd}</span><TerminalRuntime terminal={terminal} live={visible} /></span>
    </button>
    <details className={styles.more} open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><ChevronRight size={11} aria-hidden="true" />{t('terminal:context.moreStats')}</summary>
      {expanded && <TerminalContextFacts terminal={terminal} moreOnly />}
    </details>
  </article>
})
