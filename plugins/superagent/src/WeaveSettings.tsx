import { useEffect, useState } from 'react'
import { Button, SettingsCheckbox, SettingsRow, SettingsSection, settingsStyles as styles } from '@janusx/ui'
import type { SettingsCall } from './WorkerSettings'

type Props = { call: SettingsCall; zh: boolean; checked: boolean; onChange(checked: boolean): void }

export function WeaveSettings({ call, zh, checked, onChange }: Props) {
  const [status, setStatus] = useState<'available' | 'installed' | 'enabled'>()
  const [failed, setFailed] = useState(false)
  const text = (en: string, cn: string) => zh ? cn : en
  useEffect(() => {
    let revision = 0
    async function refresh() {
      const current = ++revision
      try {
        const value = await call('weave.status')
        if (current !== revision) return
        if (value !== 'available' && value !== 'installed' && value !== 'enabled') throw new Error()
        setStatus(value)
        setFailed(false)
      } catch {
        if (current === revision) { setStatus(undefined); setFailed(true) }
      }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { revision++; window.removeEventListener('focus', refresh) }
  }, [call])

  return <SettingsSection heading="Weave">
    <SettingsRow><div className={styles.label}>
      <label className={styles.labelText} htmlFor="worker-weave">{text('Use Weave by default for Workers', 'Worker 默认使用 Weave')}</label>
      <p className={styles.hint}>{text('Install and enable Weave to use its engineering rules for new Workers.', '安装并启用 Weave 插件后，新启动的 Worker 可默认使用其工程规则。')}</p>
    </div><SettingsCheckbox id="worker-weave" checked={checked} disabled={!checked && status !== 'enabled'}
      onChange={event => onChange(event.target.checked)} /></SettingsRow>
    <Button type="button" onClick={() => { setFailed(false); void call('weave.open').catch(() => setFailed(true)) }}>
      {status === 'enabled' ? text('Open Weave settings', '打开 Weave 设置') : status === 'installed'
        ? text('Manage Weave', '管理 Weave') : text('View Weave in the marketplace', '在插件市场查看 Weave')}
    </Button>
    {failed && <p role="alert">{text('Weave plugin management is unavailable.', '无法访问 Weave 插件管理。')}</p>}
  </SettingsSection>
}
