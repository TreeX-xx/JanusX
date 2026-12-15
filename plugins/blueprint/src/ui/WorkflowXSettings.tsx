import { useEffect, useId, useState } from 'react'
import { Button, SettingsFieldset, SettingsGroup, SettingsRow, settingsStyles } from '@janusx/ui'
import { call } from './client'
import { t } from './i18n'
import styles from './BlueprintSettingsPanel.module.css'

export function WorkflowXSettings() {
  const id = useId()
  const [status, setStatus] = useState<'available' | 'installed' | 'enabled'>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const refresh = () => { void call<'available' | 'installed' | 'enabled'>('workflowx.status').then(value => {
      if (active) { setStatus(value); setFailed(false) }
    }).catch(() => { if (active) setFailed(true) }) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [])
  return <SettingsFieldset className={`${settingsStyles.section} ${styles.section}`} aria-labelledby={id}>
    <h3 className={settingsStyles.sectionTitle} id={id}>WorkflowX</h3>
    <SettingsGroup><SettingsRow className={settingsStyles.row}>
      <div>{t('蓝图可直接阅读和维护项目 Note。安装 WorkflowX 后，终端和已开启此选项的 Worker 也能按相同的工程标准维护 Note。')}</div>
      <Button type="button" onClick={() => { setFailed(false); void call('workflowx.open').catch(() => setFailed(true)) }}>
        {status === 'enabled' ? t('打开 WorkflowX 设置') : status === 'installed' ? t('管理 WorkflowX') : t('在插件市场查看 WorkflowX')}
      </Button>
    </SettingsRow></SettingsGroup>
    {failed && <p role="alert">{t('无法访问 WorkflowX 插件管理。')}</p>}
  </SettingsFieldset>
}
