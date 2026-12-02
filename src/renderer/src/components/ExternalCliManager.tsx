import { Button as SettingsButton } from '@janusx/ui'
import { useCallback, useEffect, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { installLocalCli, probeCli, useCliReadiness, useLocalCliInstall } from '@/stores/cli-readiness'
import { useI18n } from '@/i18n/useI18n'
import {
  EXTERNAL_CLI_TOOL_META,
  isCliUpdateAvailable,
  openCodeChannel,
  type ExternalCliDetectResult,
  type ExternalCliInstallOptions,
  type ExternalCliLatestResult,
  type ExternalCliToolId,
} from '../../../shared/ipc/external-cli'
import { externalCliService } from '@/services/external-cli'
import { AgyInstallStatus, useAgyInstallProgress } from './AgyInstallProgress'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import styles from './AppSettingsModal.module.css'
import cliStyles from './ExternalCliManager.module.css'

type RowState = 'not-installed' | 'broken' | 'ready' | 'update-available'

const STATE_LABEL_KEY: Record<RowState, string> = {
  'not-installed': 'settings:cliTools.state.notInstalled',
  'broken': 'settings:cliTools.state.broken',
  'ready': 'settings:cliTools.state.ready',
  'update-available': 'settings:cliTools.state.updateAvailable',
}

function toRowState(detect: ExternalCliDetectResult | undefined, latestVersion: string | undefined): RowState {
  if (!detect || !detect.installed) return 'not-installed'
  if (!detect.runnable) return 'broken'
  if (isCliUpdateAvailable(detect.version, latestVersion)) return 'update-available'
  return 'ready'
}

export function ExternalCliManager({
  toolId,
  visible,
  onVisibleChange,
}: {
  toolId: ExternalCliToolId
  /** 是否在新建终端入口显示；置灰的图标即由此驱动。 */
  visible: boolean
  onVisibleChange: (visible: boolean) => void
}) {
  const { t } = useI18n('settings')
  const meta = EXTERNAL_CLI_TOOL_META[toolId]
  const detect = useCliReadiness(s => s.probes[`local:${toolId}`])
  const [latest, setLatest] = useState<ExternalCliLatestResult>()
  const [loading, setLoading] = useState(true)
  const installing = useLocalCliInstall(s => s.activeTool === toolId)
  const { agyProgress, cancellable, cancelling, cancelDownload } = useAgyInstallProgress(toolId === 'agy')
  const busy = installing || agyProgress !== null
  const [refreshing, setRefreshing] = useState(false)
  const [iconFailed, setIconFailed] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [justInstalled, setJustInstalled] = useState(false)

  // refresh 只更新探测数据，从不碰 error/notice：调用方自己决定何时清错，
  // 否则安装失败信息会被随后一次重探洗掉。
  // 最新版查询独立于本地探测：注册表往返可达 15 秒，行内先按本地结果首绘。
  const refreshDetect = useCallback(async () => {
    await probeCli(toolId, undefined, true)
    setLoading(false)
  }, [toolId])

  const refreshLatest = useCallback(async () => {
    const latestResult = await externalCliService.latest(toolId)
    setLatest(latestResult)
  }, [toolId])

  const refresh = useCallback(async () => {
    await refreshDetect()
    await refreshLatest()
  }, [refreshDetect, refreshLatest])

  const refreshQuiet = useCallback(() => {
    void refresh().catch((refreshError: unknown) => {
      setError(refreshError instanceof Error ? refreshError.message : String(refreshError))
      setLoading(false)
    })
  }, [refresh])

  // 手动重测必须有可见反馈：置 refreshing 态禁用按钮并转菊花，
  // 否则探测太快、值不变时用户会误以为点击无反应。
  // 菊花只跟本地探测走；latest 后台跟进，到了静默点亮徽标。
  const handleRefresh = useCallback(() => {
    setRefreshing(true)
    setError('')
    void refreshDetect()
      .then(() => refreshLatest().catch(() => undefined))
      .catch((refreshError: unknown) => {
        setError(refreshError instanceof Error ? refreshError.message : String(refreshError))
      })
      .finally(() => {
        setRefreshing(false)
      })
  }, [refreshDetect, refreshLatest])

  useEffect(() => {
    refreshQuiet()
  }, [refreshQuiet])

  const handleInstall = useCallback(async (options?: ExternalCliInstallOptions) => {
    setError('')
    setNotice('')
    try {
      const result = await installLocalCli(toolId, options)
      if (result.error === 'AGY_INSTALL_CANCELLED') {
        setNotice(t('settings:cliTools.agyInstall.cancelled'))
      } else if (!result.success) {
        const installError = result.error === 'AGY_MANIFEST_TIMEOUT' ? t('settings:cliTools.agyInstall.manifestTimeout')
          : result.error === 'AGY_DOWNLOAD_TIMEOUT' ? t('settings:cliTools.agyInstall.downloadTimeout') : result.error ?? ''
        setError(installError)
      } else {
        setJustInstalled(true)
        setNotice(t('settings:cliTools.notice.installed'))
      }
      if (!result.success) await refreshDetect()
      await refreshLatest()
    } catch (installError: unknown) {
      setError(installError instanceof Error ? installError.message : String(installError))
    }
  }, [refreshDetect, refreshLatest, t, toolId])

  const channel = toolId === 'opencode' ? openCodeChannel(detect?.version) : undefined
  const installChannel = channel ?? (!detect?.installed ? 'v2' : undefined)
  const latestVersion = toolId === 'opencode'
    ? installChannel && latest?.versions?.[installChannel]
    : latest?.latestVersion
  const installOptions = toolId === 'opencode' && installChannel && latestVersion
    ? { channel: installChannel, version: latestVersion }
    : undefined
  const v2Version = toolId === 'opencode' && channel !== 'v2' ? latest?.versions?.v2 : undefined
  const state = toRowState(detect, latestVersion)
  const hint = (state === 'not-installed' || state === 'broken') ? detect?.hint : undefined
  const versionLine = [detect?.version, latestVersion && latestVersion !== detect?.version ? `→ ${latestVersion}` : '', detect?.source]
    .filter(Boolean)
    .join(' · ')
  const visibilityLabel =
    !visible ? t('settings:cliTools.visibility.hidden') : t('settings:cliTools.visibility.visible')

  // Brand is decorative; visibility has an explicit eye control.
  const brandIcon = iconFailed ? (
    <span
      className={styles.lsToolIcon}
      style={{ background: 'var(--shell-hover)', borderColor: 'var(--shell-border)', color: 'var(--shell-text)' }}
      aria-hidden="true"
    >
      {meta.monogram}
    </span>
  ) : (
    <TerminalPresetIcon
      className={cliStyles.logo}
      preset={toolId}
      onError={() => setIconFailed(true)}
    />
  )

  return (
    <div className={cliStyles.client} role="group" aria-label={meta.displayName} data-cli-tool={toolId}>
      <div className={cliStyles.main}>
        <div className={cliStyles.identity}>
          <span
            className={cliStyles.icon}
            data-tool={toolId}
          >
            {brandIcon}
          </span>
          <div className={cliStyles.info}>
            <div className={cliStyles.heading}>
              <span>{meta.displayName}</span>
              {!loading && <span className={cliStyles.status} data-state={state}>{t(STATE_LABEL_KEY[state])}</span>}
            </div>
            {loading
              ? (
                <span className={styles.lsLoadingRow}>
                  <span className={styles.lsSpinner} aria-hidden="true" />
                  <span className={cliStyles.meta}>{t('settings:cliTools.loading')}</span>
                </span>
              )
              : versionLine
                ? <span className={cliStyles.meta}>{versionLine}</span>
                : <span className={cliStyles.meta}>{t(`settings:cliTools.tools.${toolId}.desc`)}</span>}
          </div>
        </div>
        <span className={`${styles.lsToolRowActions} ${cliStyles.actions}`}>
          <SettingsButton type="button" className={cliStyles.visibility} aria-label={visibilityLabel}
            aria-pressed={visible} title={visibilityLabel} onClick={() => onVisibleChange(!visible)}>
            {visible ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
            <span>{t(visible ? 'settings:cliTools.visibility.shown' : 'settings:cliTools.visibility.notShown')}</span>
          </SettingsButton>
          {!loading && state === 'not-installed' && !busy && (toolId !== 'opencode' || installOptions) && (
            <SettingsButton variant="primary"
              type="button"
              className={`${styles.lsButton} ${styles.lsButtonPrimary}`}
              onClick={() => void handleInstall(installOptions)}
            >
              {toolId === 'opencode' ? t('settings:cliTools.action.installV2') : t('settings:cliTools.action.install')}
            </SettingsButton>
          )}
          {!loading && state === 'update-available' && !busy && (
            <SettingsButton variant="primary"
              type="button"
              className={`${styles.lsButton} ${styles.lsButtonPrimary}`}
              onClick={() => void handleInstall(installOptions)}
            >
              {channel ? t('settings:cliTools.action.updateLine', { channel }) : t('settings:cliTools.action.upgrade')}
            </SettingsButton>
          )}
          {!loading && detect?.installed && v2Version && !busy && (
            <SettingsButton variant="ghost"
              type="button"
              className={`${styles.lsButton} ${styles.lsButtonGhost}`}
              onClick={() => void handleInstall({ channel: 'v2', version: v2Version })}
            >
              {t('settings:cliTools.action.upgradeV2', { version: v2Version })}
            </SettingsButton>
          )}
          {!loading && (state === 'ready' || state === 'broken' || toolId === 'opencode') && !busy && !refreshing && (
            <SettingsButton variant="ghost"
              type="button"
              className={`${styles.lsButton} ${styles.lsButtonGhost}`}
              onClick={handleRefresh}
            >
              {t('settings:cliTools.action.refresh')}
            </SettingsButton>
          )}
          {refreshing && (
            <span className={styles.lsLoadingRow}>
              <span className={styles.lsSpinner} aria-hidden="true" />
              <span className={styles.lsBusyText}>
                {t('settings:cliTools.action.refreshing')}
              </span>
            </span>
          )}
          {cancellable && <SettingsButton type="button" variant="ghost" disabled={cancelling} onClick={() => void cancelDownload()}>
            {t(cancelling ? 'settings:cliTools.agyInstall.cancelling' : 'settings:cliTools.agyInstall.cancel')}
          </SettingsButton>}
          {busy && !agyProgress && (
            <span className={styles.lsBusyText}>
              {t('settings:cliTools.action.working')}
            </span>
          )}
        </span>
      </div>

      {agyProgress && <AgyInstallStatus progress={agyProgress} />}
      {hint && <div className={`${styles.lsCardHint} ${cliStyles.feedback}`}>{hint}</div>}
      {notice && (
        <div className={`${styles.lsCardMeta} ${cliStyles.feedback}`}>
          <span className={styles.lsMetaItem}>{notice}</span>
        </div>
      )}
      {error && <div className={`${styles.lsCardError} ${cliStyles.feedback}`} role="alert">{error}
        {toolId !== 'agy' && <div><a href="https://nodejs.org/en/download" target="_blank" rel="noreferrer" onClick={event => {
          event.preventDefault()
          void window.electron.file.openPreviewLink('https://nodejs.org/en/download').catch(reason => setError(String(reason)))
        }}>{t('settings:cliTools.action.manualRuntime')}</a></div>}
      </div>}
      {justInstalled && state === 'ready' && (
        <div className={`${styles.lsCardMeta} ${cliStyles.feedback}`}>
          <span className={styles.lsMetaItem}>{t('settings:cliTools.notice.existingTerminal')}</span>
        </div>
      )}
    </div>
  )
}
