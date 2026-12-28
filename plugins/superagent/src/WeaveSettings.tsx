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

  return <SettingsSection heading={text('Project knowledge', '项目知识')}>
    <SettingsRow><div className={styles.label}>
      <label className={styles.labelText} htmlFor="worker-weave">{text('Connect project knowledge', '接入项目知识')}</label>
      <p className={styles.hint} id="worker-weave-hint">{text(
        'SuperAgent and new Workers use Weave in authorized projects. When available, Blueprint Plus adds dependency analysis and progress and acceptance tracking.',
        'SuperAgent 和新启动的 Worker 可在获授权的项目中使用脉络。蓝图 Plus 可用时，自动结合项目依赖、进度和验收结果安排工作。'
      )}</p>
    </div><SettingsCheckbox id="worker-weave" aria-describedby="worker-weave-hint" checked={checked} disabled={!checked && status !== 'enabled'}
      onChange={event => onChange(event.target.checked)} /></SettingsRow>
    {checked && status && status !== 'enabled' && <p role="status" className={styles.hint}>
      {text('Weave is unavailable. Tasks without required references can continue.', '脉络暂不可用，未指定必要依据的任务可继续执行。')}
    </p>}
    <Button type="button" onClick={() => { setFailed(false); void call('weave.open').catch(() => setFailed(true)) }}>
      {status === 'enabled' ? text('Open Weave settings', '打开脉络设置') : status === 'installed'
        ? text('Manage Weave', '管理脉络') : text('View Weave in the marketplace', '在插件市场查看脉络')}
    </Button>
    {failed && <p role="alert">{text('Weave plugin management is unavailable.', '无法访问脉络插件管理。')}</p>}
  </SettingsSection>
}
