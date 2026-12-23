import { createRoot } from 'react-dom/client'
import { connectPlugin, type JsonValue } from '@janusx/plugin-sdk'
import { Remote } from './Remote'
import type { PanelResponse, Snapshot } from '../shared'
import { locale, tr } from './i18n'
import './style.css'

const container = document.getElementById('root')!

async function mount() {
  const api = await connectPlugin()
  const root = createRoot(container)
  let current: Snapshot | undefined
  let active = true, failure = '', epoch = 0
  let scheduled: ReturnType<typeof setTimeout> | undefined
  function appearance(info: { theme?: { id: string; tokens: Record<string, string> }; locale?: string }) {
    if (info.theme) {
      const html = document.documentElement
      html.dataset.theme = info.theme.id
      html.dataset.tone = info.theme.tokens['--theme-color-scheme'] === 'light' ? 'light' : 'dark'
      for (const [key, value] of Object.entries(info.theme.tokens)) {
        if (/^--[a-z0-9-]+$/i.test(key)) html.style.setProperty(key, value)
      }
    }
    if (info.locale) { document.documentElement.lang = info.locale; locale(info.locale) }
  }
  function render() {
    const state = current
    root.render(<Remote key={state?.session ?? 'loading'} state={state} active={active}
      failure={failure} run={(op, args) => request(op, args, state)} />)
  }
  function invalidate() {
    epoch++
    current = undefined
    failure = ''
    render()
  }
  function refresh() {
    if (scheduled || !active) return
    scheduled = setTimeout(() => { scheduled = undefined; if (active) void request('snapshot') }, 40)
  }
  async function request(op: string, args?: unknown, state?: Snapshot): Promise<Snapshot | undefined> {
    if (!active || (op !== 'snapshot' && (!state || state.session !== current?.session))) return
    const issued = epoch
    const input: JsonValue = op === 'snapshot' ? { op } : { op, args: (args ?? {}) as JsonValue, session: state!.session, revision: state!.revision }
    try {
      const result = await api.native.call({ method: 'remote.panel', input }) as PanelResponse
      if (epoch !== issued) return
      if (result.error === 'STALE_TARGET') { invalidate(); refresh(); return }
      if (result.snapshot && (!current || result.snapshot.session !== current.session || result.snapshot.updated >= current.updated)) {
        current = result.snapshot
      }
      if (op !== 'snapshot' || failure === 'OFFLINE') failure = result.error || ''
      if (!result.snapshot) failure = result.error || 'OFFLINE'
      render()
      return result.ok ? current : undefined
    } catch {
      if (epoch === issued) { failure = 'OFFLINE'; render() }
    }
  }
  appearance(await api.app.getInfo())
  await api.context.subscribe(change => {
    appearance(change)
    if (typeof change.active === 'boolean') active = change.active
    if (active) refresh()
    render()
  })
  await api.native.watch(event => {
    if (event.name === 'remote.focus') invalidate()
    if (event.name === 'remote.focus' || event.name === 'remote.changed') refresh()
  })
  await request('snapshot')
}

void mount().catch(() => {
  container.textContent = tr('Remote 暂不可用，请重新打开面板。', 'Remote is unavailable. Reopen the panel.')
})
