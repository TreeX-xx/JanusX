import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronUp } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { dismissLocalCliInstall, installLocalCli, useLocalCliInstall } from '@/stores/cli-readiness'
import type { ExternalCliToolId } from '../../../shared/ipc/external-cli'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { AgyInstallStatus, useAgyInstallProgress } from './AgyInstallProgress'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './BackgroundCliInstall.module.css'

const READY_TIMEOUT_MS = 10_000

interface BackgroundCliInstallProps {
  host?: HTMLDivElement | null
  onOpenTerminal?: (tool: ExternalCliToolId) => Promise<boolean>
}

// Note: .agents/notes/terminal/cli/cc-switch-multi-terminal.md
export function BackgroundCliInstall({ host, onOpenTerminal }: BackgroundCliInstallProps) {
  const active = useLocalCliInstall(state => state.activeTool)
  const completed = useLocalCliInstall(state => state.completed)
  const toolId = active ?? completed?.result.toolId
  const { t, currentLanguage } = useI18n('settings')
  const { agyProgress, cancellable, cancelling, cancelDownload } = useAgyInstallProgress(true)
  const [expandedTool, setExpandedTool] = useState<ExternalCliToolId>()
  const [triggerFocused, setTriggerFocused] = useState(false)
  const [opening, setOpening] = useState(false)
  const [openError, setOpenError] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const detailsId = useId()
  const expanded = Boolean(toolId && expandedTool === toolId)
  const success = completed?.result.success

  useEffect(() => {
    if (!completed || !success || expanded || triggerFocused) return
    const timer = window.setTimeout(() => dismissLocalCliInstall(completed), READY_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [completed, expanded, success, triggerFocused])

  if (!toolId) return null

  const progress = active === 'agy' ? agyProgress : null
  const transfer = progress?.phase === 'downloading' ? progress : null
  const percent = transfer?.totalBytes
    ? new Intl.NumberFormat(currentLanguage, { style: 'percent' }).format(Math.min(1, transfer.receivedBytes / transfer.totalBytes))
    : null
  const error = completed?.result.error
  const cancelled = error === 'AGY_INSTALL_CANCELLED'
  const status = active ? t('settings:cliTools.backgroundInstall.installing')
    : success ? t('settings:cliTools.backgroundInstall.ready')
      : cancelled ? t('settings:cliTools.backgroundInstall.cancelled') : t('settings:cliTools.backgroundInstall.failed')
  const message = error === 'AGY_MANIFEST_TIMEOUT' ? t('settings:cliTools.agyInstall.manifestTimeout')
    : error === 'AGY_DOWNLOAD_TIMEOUT' ? t('settings:cliTools.agyInstall.downloadTimeout') : error
  const name = getTerminalPresetMeta(toolId).label

  async function openTerminal() {
    if (!completed || !toolId || !onOpenTerminal || opening) return
    setOpening(true)
    setOpenError(false)
    try {
      if (await onOpenTerminal(toolId)) {
        setExpandedTool(undefined)
        dismissLocalCliInstall(completed)
      } else setOpenError(true)
    } catch {
      setOpenError(true)
    } finally {
      setOpening(false)
    }
  }

  const footer = (
    <footer className={styles.footer} data-background-cli-install onKeyDown={event => {
      if (event.key !== 'Escape' || !expanded) return
      event.preventDefault()
      event.stopPropagation()
      setExpandedTool(undefined)
      trigger.current?.focus()
    }}>
      <button type="button" ref={trigger} className={styles.trigger}
        aria-label={t('settings:cliTools.backgroundInstall.status', { tool: name, status: percent ? `${status} ${percent}` : status })}
        aria-controls={detailsId} aria-expanded={expanded}
        onFocus={() => setTriggerFocused(true)} onBlur={() => setTriggerFocused(false)}
        onClick={() => { setOpenError(false); setExpandedTool(expanded ? undefined : toolId) }}>
        <TerminalPresetIcon preset={toolId} />
        <span>{name}</span>
        <span className={styles.state} data-status={success ? 'ready' : completed && !cancelled ? 'failed' : undefined}>{percent ?? status}</span>
        <ChevronUp className={styles.chevron} aria-hidden="true" />
      </button>
      <span className="sr-only" role="status">{name} {status}</span>
      <section id={detailsId} className={styles.details} hidden={!expanded} aria-label={t('settings:cliTools.backgroundInstall.details', { tool: name })}>
        {expanded && <>
          {progress ? <AgyInstallStatus progress={progress} />
            : <p>{active ? status : success ? t('settings:cliTools.backgroundInstall.complete')
              : cancelled ? t('settings:cliTools.agyInstall.cancelled') : message || status}</p>}
          {openError && <p role="alert">{t('common:navigation.launchError')}</p>}
          {progress && cancellable && <button type="button" className={styles.action} disabled={cancelling}
            onClick={() => void cancelDownload()}>{t(cancelling ? 'settings:cliTools.agyInstall.cancelling' : 'settings:cliTools.agyInstall.cancel')}</button>}
          {completed && <div className={styles.actions}>
            {success && onOpenTerminal && <button type="button" className={styles.action} disabled={opening}
              onClick={() => void openTerminal()}>{t('settings:cliTools.backgroundInstall.open')}</button>}
            {!success && <button type="button" className={styles.action}
              onClick={() => void installLocalCli(toolId, completed.options)}>{t('settings:cliTools.backgroundInstall.retry')}</button>}
            <button type="button" className={styles.action} onClick={() => {
              setExpandedTool(undefined)
              dismissLocalCliInstall(completed)
            }}>{t('settings:cliTools.backgroundInstall.dismiss')}</button>
          </div>}
        </>}
      </section>
    </footer>
  )
  return host ? createPortal(footer, host) : footer
}
