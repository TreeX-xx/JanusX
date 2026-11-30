import { useEffect, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { AgyInstallProgress } from '../../../shared/ipc/external-cli'
import cliStyles from './AgyInstallProgress.module.css'

type InstallProgress = AgyInstallProgress & { rate: number; lastDataAt: number }

export function useAgyInstallProgress(enabled: boolean) {
  const [agyProgress, setAgyProgress] = useState<InstallProgress | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const cancellable = agyProgress && ['checking', 'connecting', 'downloading'].includes(agyProgress.phase)
  useEffect(() => {
    if (!enabled) return
    return window.electron.externalCli.onAgyInstallProgress?.(progress => {
      if (!progress) { setAgyProgress(null); setCancelling(false); return }
      const at = Date.now()
      setAgyProgress(previous => {
        if (progress.phase !== 'downloading' || previous?.phase !== 'downloading') return { ...progress, rate: 0, lastDataAt: at }
        if (progress.receivedBytes === previous.receivedBytes) return { ...progress, rate: previous.rate, lastDataAt: previous.lastDataAt }
        const rate = (progress.receivedBytes - previous.receivedBytes) * 1000 / Math.max(1, at - previous.lastDataAt)
        return { ...progress, rate: previous.rate > 0 ? previous.rate * .75 + rate * .25 : rate, lastDataAt: at }
      })
    })
  }, [enabled])

  async function cancelDownload() {
    setCancelling(true)
    try {
      if (!await window.electron.externalCli.cancelAgyInstall?.()) setCancelling(false)
    } catch { setCancelling(false) }
  }

  return { agyProgress, cancellable, cancelling, cancelDownload }
}

function AgyDownloadProgress({ transfer }: { transfer: Extract<AgyInstallProgress, { phase: 'downloading' }> & { rate: number; lastDataAt: number } }) {
  const { t, currentLanguage } = useI18n('settings')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const stalled = now - transfer.lastDataAt > 15_000
  const { receivedBytes, totalBytes, rate } = transfer
  const bytes = (count: number) => {
    const large = count >= 1_000_000 || totalBytes !== undefined && count === receivedBytes
    return new Intl.NumberFormat(currentLanguage, {
      style: 'unit', unit: large ? 'megabyte' : 'kilobyte', maximumFractionDigits: 1,
    }).format(count / (large ? 1_000_000 : 1000))
  }
  const remaining = totalBytes && rate > 0 && !stalled ? Math.max(0, (totalBytes - receivedBytes) / rate) : undefined
  const unit = remaining !== undefined && remaining >= 3600 ? 'hour' : remaining !== undefined && remaining >= 60 ? 'minute' : 'second'
  const eta = remaining !== undefined && remaining > 0 ? new Intl.NumberFormat(currentLanguage, {
    style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 0,
  }).format(Math.ceil(remaining / (unit === 'hour' ? 3600 : unit === 'minute' ? 60 : 1))) : undefined
  return <>
    <span role="status">{t(stalled ? 'settings:cliTools.agyInstall.stalled' : 'settings:cliTools.agyInstall.downloading')}</span>
    <progress className={cliStyles.downloadTrack} aria-label={t('settings:cliTools.agyInstall.downloading')}
      max={totalBytes} value={totalBytes === undefined ? undefined : Math.min(receivedBytes, totalBytes)} />
    <div className={cliStyles.downloadDetails}>
      <span>{totalBytes ? t('settings:cliTools.agyInstall.receivedOfTotal', { received: bytes(receivedBytes), total: bytes(totalBytes) }) : bytes(receivedBytes)}</span>
      {!stalled && rate > 0 && <span>{t('settings:cliTools.agyInstall.speed', { size: bytes(rate) })}</span>}
      {eta && <span>{t('settings:cliTools.agyInstall.eta', { duration: eta })}</span>}
    </div>
  </>
}

export function AgyInstallStatus({ progress }: { progress: InstallProgress }) {
  const { t } = useI18n('settings')
  return <div className={cliStyles.download}>
    {progress.phase === 'downloading' ? <AgyDownloadProgress transfer={progress} />
      : <span role="status">{t(`settings:cliTools.agyInstall.${progress.phase}`)}</span>}
  </div>
}
