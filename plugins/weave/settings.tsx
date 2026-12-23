import { useCallback, useEffect, useRef, useState } from 'react'
import { mountSettingsPage, type PluginSettingsProps } from '../shared/settings-page'
import { Button, SettingsLoading, SettingsRow, SettingsSection, settingsStyles as styles } from '@janusx/ui'
import './settings.css'

type Client = 'codex' | 'claude'
type State = 'registered' | 'absent' | 'conflict' | 'unavailable'
type Row = { client: Client; state: State; revision: string }
const names = { codex: 'Codex', claude: 'Claude Code' }

function Settings({ api, zh, active }: PluginSettingsProps) {
  const [rows, setRows] = useState<Row[]>()
  const [pending, setPending] = useState<Client | 'refresh' | undefined>('refresh')
  const busy = pending !== undefined
  const [error, setError] = useState<'read' | 'write'>()
  const t = (en: string, cn: string) => zh ? cn : en
  const hints = {
    registered: t('Registered for new CLI sessions', '已注册，新开的终端会话可使用'),
    absent: t('Not registered', '未注册'),
    conflict: t('Another configuration uses this name. Check your CLI config, then refresh.', '同名配置已存在。请检查终端配置后刷新。'),
    unavailable: t('Cannot read the CLI config. Check the file and its permissions, then refresh.', '无法读取终端配置。请检查文件和权限后刷新。'),
  }
  const reads = useRef(0), changing = useRef(false)
  const refresh = useCallback(async () => {
    const sequence = ++reads.current
    try {
      const rows = await api.native.call({ method: 'clients.status', input: {} }) as unknown as Row[]
      if (reads.current === sequence) setRows(rows)
    } catch { if (reads.current === sequence) { setRows(undefined); setError('read') } }
    finally { if (reads.current === sequence) setPending(undefined) }
  }, [api])
  useEffect(() => {
    if (active && !changing.current) { setPending('refresh'); setError(undefined); void refresh() }
  }, [active, refresh])

  function reload() {
    setPending('refresh'); setError(undefined)
    void refresh()
  }
  async function change(row: Row) {
    changing.current = true
    setPending(row.client); setError(undefined)
    try {
      await api.native.call({ method: 'clients.change', input: {
        client: row.client, revision: row.revision, register: row.state === 'absent',
      } })
    } catch { setError('write') }
    await refresh()
    changing.current = false
  }
  if (!rows && busy) return <SettingsLoading label={t('Loading…', '加载中…')} />
  return <>
    <p className={styles.hint}>{t('Register Weave for CLI sessions you start outside JanusX. JanusX project chats and terminals connect automatically when the plugin is enabled.',
      '为自己启动的终端注册脉络 Weave。项目知识保存在 .weave/。启用插件后，JanusX 内的项目聊天和终端会自动连接。')}</p>
    <SettingsSection heading={t('External terminals', '外部终端')}>
      {rows?.map(row => {
        const name = names[row.client]
        const registered = row.state === 'registered'
        const blocked = row.state === 'conflict' || row.state === 'unavailable'
        const action = pending === row.client
          ? registered ? t('Removing…', '正在撤销…') : t('Registering…', '正在注册…')
          : registered ? t('Remove registration', '撤销注册') : t('Register', '注册')
        return <SettingsRow key={row.client}>
          <div className={styles.clientIdentity}>
            <span aria-hidden="true" className={styles.clientIcon}><i data-client={row.client} /></span>
            <div className={styles.label}>
              <strong className={styles.labelText}>{name}</strong>
              <span id={row.client + '-state'} role="status" className={styles.hint}>{hints[row.state]}</span>
            </div>
          </div>
          <Button size="small" variant={registered ? 'secondary' : 'primary'} disabled={busy || blocked}
            aria-label={action + ' · ' + name} aria-describedby={row.client + '-state'} onClick={() => void change(row)}>{action}</Button>
        </SettingsRow>
      })}
    </SettingsSection>
    {error && <p role="alert" className={styles.statusError}>{error === 'read'
      ? t('Could not read registration status. Refresh to retry.', '无法读取注册状态，请刷新重试。')
      : t('Could not change registration. Check the current configuration and retry.', '注册变更失败，请核对当前配置后重试。')}</p>}
    <div className={styles.actions}><Button size="small" disabled={busy} onClick={reload}>{pending === 'refresh'
      ? t('Refreshing…', '刷新中…') : t('Refresh status', '刷新状态')}</Button></div>
  </>
}

mountSettingsPage(Settings)
