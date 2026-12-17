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
    <h3 className={settingsStyles.sectionTitle} id={id}>Weave</h3>
    <SettingsGroup><SettingsRow className={settingsStyles.row}>
      <div>{t('蓝图 Plus 通过脉络读取和编辑 .weave/ 中的项目知识。请为两个插件授权同一项目。')}</div>
      <Button type="button" onClick={() => { setFailed(false); void call('workflowx.open').catch(() => setFailed(true)) }}>
        {status === 'enabled' ? t('打开 Weave 设置') : status === 'installed' ? t('管理 Weave') : t('在插件市场查看 Weave')}
      </Button>
    </SettingsRow></SettingsGroup>
    {failed && <p role="alert">{t('无法访问 Weave 插件管理。')}</p>}
  </SettingsFieldset>
}
