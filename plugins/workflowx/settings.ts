import { connectPlugin } from '@janusx/plugin-sdk'
import '@janusx/plugin-sdk/theme.css'
import './settings.css'

type Row = { client: 'codex' | 'claude'; state: 'registered' | 'absent' | 'conflict' | 'unavailable'; revision: string }
async function mount() {
  const api = await connectPlugin()
  const info = await api.app.getInfo()
  const zh = info.locale.startsWith('zh')
  const t = (en: string, cn: string) => zh ? cn : en
  document.documentElement.lang = info.locale
  for (const [key, token] of Object.entries(info.theme.tokens)) document.documentElement.style.setProperty(key, token)
  document.querySelector('h2')!.textContent = t('External terminals', '外部终端')
  document.querySelector('#description')!.textContent = t('Janus project chats and terminals use the enabled plugin automatically. Register it here to use it when starting a CLI yourself.', 'JanusX 项目聊天和终端会自动使用已启用的插件。若要在自行启动的终端中使用，可在这里注册。')
  const area = document.querySelector('section')!
  const status = document.querySelector<HTMLElement>('[role=status]')!
  async function render() {
    const rows = await api.native.call({ method: 'clients.status', input: {} }) as unknown as Row[]
    area.replaceChildren()
    for (const row of rows) {
      const item = document.createElement('div'), label = document.createElement('span'), button = document.createElement('button')
      label.textContent = row.client === 'codex' ? 'Codex' : 'Claude Code'
      button.disabled = row.state === 'conflict' || row.state === 'unavailable'
      button.textContent = row.state === 'registered' ? t('Remove registration', '撤销注册') : row.state === 'conflict' ? t('Name in use', '同名配置已存在') : row.state === 'unavailable' ? t('Configuration unavailable', '配置不可读取') : t('Register', '注册')
      button.onclick = async () => {
        button.disabled = true
        try {
          await api.native.call({ method: 'clients.change', input: { client: row.client, revision: row.revision, register: row.state !== 'registered' } })
          status.textContent = ''
        } catch (error) { status.textContent = String(error) }
        await render()
      }
      item.append(label, button); area.append(item)
    }
  }
  await render()
}
void mount().catch(error => { document.querySelector('[role=status]')!.textContent = String(error) })
