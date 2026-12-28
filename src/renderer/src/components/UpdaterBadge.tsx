import { useEffect, useState, type MouseEvent } from 'react'
import { useI18n } from '@/i18n/useI18n'
import type { UpdaterState } from '../../../shared/ipc/updater'
import { applyUpdaterEvent, resolveUpdaterBadge } from '@/lib/updater-badge'
import styles from './UpdaterBadge.module.css'

/**
 * 标题栏 运行状态球右侧的更新徽标：仅在有新版动作价值时出现。
 * 点击打开设置关于页，查看更新说明并选择下载、重试或重启安装。
 */
export function UpdaterBadge({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { t } = useI18n('settings')
  const [state, setState] = useState<UpdaterState | null>(null)

  useEffect(() => {
    const api = window.electron?.updater
    if (!api) return
    let disposed = false
    void api.getState().then((initial) => {
      if (!disposed) setState(initial)
    }).catch(() => {})
    const off = api.onEvent((event) => {
      if (!disposed) setState((prev) => applyUpdaterEvent(prev, event))
    })
    return () => {
      disposed = true
      off()
    }
  }, [])

  const badge = resolveUpdaterBadge(state)
  if (!badge) return null

  const verifying = badge.kind === 'downloading' && badge.percent === 100
  const retry = state?.phase === 'error'
  const title = retry ? t('settings:updater.badge.error') : verifying ? t('settings:updater.verifying') : badge.kind === 'available'
    ? t('settings:updater.badge.available', { version: badge.version ?? '' })
    : badge.kind === 'downloading'
      ? t('settings:updater.badge.downloading', { percent: badge.percent ?? 0 })
      : t('settings:updater.badge.downloaded', { version: badge.version ?? '' })
  const kind = retry ? 'error' : verifying ? 'verifying' : badge.kind

  const handleClick = (event: MouseEvent) => {
    event.stopPropagation()
    onOpenSettings()
  }

  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={handleClick}
      className={styles.badge}
      data-state={kind}
    >
      <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'available' && <path d="M4 19.5h16M12 15.5V3.8M6.5 9.3 12 3.8l5.5 5.5" strokeWidth="2" />}
        {(kind === 'downloading' || kind === 'verifying') && <circle cx="12" cy="12" r="9.1" opacity=".23" />}
        {kind === 'downloading' && (
          <>
            <circle className={styles.progress} cx="12" cy="12" r="9.1" pathLength="100"
              strokeDasharray="100" strokeDashoffset={100 - (badge.percent ?? 0)} transform="rotate(-90 12 12)" />
            <path d="M12 7.6v8.8m-3.6-3.6 3.6 3.6 3.6-3.6" />
          </>
        )}
        {kind === 'verifying' && (
          <>
            <path className={styles.spinner} d="M12 2.9a9.1 9.1 0 0 1 9.1 9.1M12 21.1a9.1 9.1 0 0 1-9.1-9.1" />
            <path d="m9 12 2 2 4-4" />
          </>
        )}
        {kind === 'downloaded' && (
          <>
            <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
            <path d="m7.6 12 3 3 5.9-6" stroke="var(--shell-canvas)" strokeWidth="2" />
          </>
        )}
        {kind === 'error' && (
          <>
            <circle cx="12" cy="12" r="9.1" />
            <path d="M12 7.1v6.1M12 16.6v.1" />
          </>
        )}
      </svg>
    </button>
  )
}
