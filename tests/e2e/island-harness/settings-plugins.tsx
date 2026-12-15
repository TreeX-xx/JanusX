// Real plugin React views behind the public SDK's MessagePort transport. No native services run.
import React from 'react'
import { createRoot } from 'react-dom/client'
import { connectPlugin } from '@janusx/plugin-sdk'
import { SettingsSurface } from '@janusx/ui'
import { getThemeDefinition } from '../../../src/shared/theme/registry'
import { DEFAULT_BLUEPRINT_REVIEW_SETTINGS } from '../../../plugins/blueprint/src/shared/blueprint-review-settings'
import { normalizeCpaSettings } from '../../../plugins/cpa/src/shared/cpa'

const params = new URLSearchParams(location.search)
const kind = params.get('plugin') ?? 'blueprint'
const locale = params.get('lang') === 'zh-CN' ? 'zh-CN' : 'en'
const theme = getThemeDefinition(params.get('theme'))
document.documentElement.dataset.theme = theme.id
for (const [key, value] of Object.entries(theme.tokens)) document.documentElement.style.setProperty(`--${key}`, value)
const viewId = params.get('view') ?? 'settings'
const settingsEntries: Partial<Record<string, () => Promise<unknown>>> = {
  'superagent/settings': () => import('../../../plugins/superagent/src/settings-entry'),
  'notion/settings': () => import('../../../plugins/notion/src/view'),
  'figma/settings': () => import('../../../plugins/figma/src/view'),
  'feishu/settings': () => import('../../../plugins/feishu/src/settings'),
  'feishu-docs/settings': () => import('../../../plugins/feishu-docs/src/view'),
  'personal-profile/settings': () => import('../../../plugins/personal-profile/src/view'),
  'workflowx/settings': () => import('../../../plugins/workflowx/settings'),
}
const key = kind + '/' + viewId
const pluginEntry = settingsEntries[key]
if (!pluginEntry && key !== 'blueprint/settings' && key !== 'cpa/settings') {
  throw new Error(`Add the real settings entry and its SDK fixture for ${kind}/${viewId}`)
}
// In Electron the settings view receives this stylesheet through its preload.
if (params.has('frame')) await import('@janusx/ui/settings-page.css')
if (!params.has('frame') || !pluginEntry) {
  await import('../../../src/renderer/src/styles/globals.css')
  await import('../../../src/renderer/src/styles/themes.generated.css')
  document.body.style.cssText = 'margin:0;background:var(--shell-canvas);color:var(--shell-text);font-family:system-ui'
}

if (!params.has('frame')) {
  const frame = document.createElement('iframe')
  frame.title = 'Plugin settings'
  frame.style.cssText = 'display:block;width:100%;height:100vh;border:0'
  let settings = structuredClone(DEFAULT_BLUEPRINT_REVIEW_SETTINGS), revision = 0
  let cpa = normalizeCpaSettings({ mode: 'managed', enabled: false, port: 8317, autoUpdate: true })
  let tokenConfigured = false
  const registrations: Record<string, string> = { codex: 'absent', claude: params.get('claude') ?? 'absent' }
  let failRead = params.has('fail-read'), failWrite = params.has('fail-write')
  const stored = new Map<string, { revision: number; value: unknown }>()
  const calls: Array<{ method: string; input?: unknown }> = []
  Object.assign(window, { settingsCalls: calls })
  const heldSettings = params.has('hold-settings')
    ? new Promise<void>(resolve => window.addEventListener('release-fixture-settings', () => resolve(), { once: true }))
    : Promise.resolve()
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.data !== 'fixture-ready') return
    const channel = new MessageChannel()
    channel.port1.onmessage = async event => {
      const request = event.data
      if (request.type !== 'request') return
      const native = request.method === 'native.call'
      const method = native ? request.params.method : request.method
      const input = native ? request.params.input : request.params
      calls.push(method === 'token.save' ? { method } : { method, input })
      if (method === 'settings.snapshot' || method === 'settings.read') await heldSettings
      let result: unknown = null
      if (method === 'app.getInfo') result = {
        locale, pluginApiVersion: '1', capabilities: [],
        theme: { id: theme.id, tokens: Object.fromEntries(Object.entries(theme.tokens).map(([key, value]) => [`--${key}`, value])) },
      }
      else if (method === 'clients.status' || method === 'clients.change') {
        await heldSettings
        if (method === 'clients.status' ? failRead : failWrite) {
          if (method === 'clients.status') failRead = false
          else failWrite = false
          channel.port1.postMessage({ protocol: 1, type: 'response', requestId: request.requestId, ok: false,
            error: { code: 'INVALID_REQUEST', message: 'Configuration changed' }, contextRevision: 0 })
          return
        }
        if (method === 'clients.change') registrations[input.client] = input.register ? 'registered' : 'absent'
        else result = Object.entries(registrations).map(([client, state]) => ({ client, state, revision: state === 'registered' ? 'b'.repeat(64) : 'a'.repeat(64) }))
      }
      else if (method === 'workspace.getContext') result = { project: null, active: true }
      else if (kind === 'notion' && method === 'account.status') result = { connected: false, pending: false, session: '' }
      else if (kind === 'feishu-docs' && method === 'account.status') result = { appId: '' }
      else if (kind === 'personal-profile' && method === 'settings.read') result = { ok: true, value: { episodeTtlDays: 30 } }
      else if (method === 'context.subscribe') result = { subscriptionId: 'fixture-context' }
      else if (kind === 'superagent' && method === 'settings.read') result = {
        workflowx: false, defaultBackend: 'codex', enabled: ['codex', 'claude'], capacity: 3, idle: 30,
        profiles: { codex: { model: null, effort: null }, claude: { model: null, effort: null } },
      }
      else if (kind === 'superagent' && method === 'settings.models') result = []
      else if (kind === 'feishu' && method === 'settings.read') result = { ok: true, data: {
        settings: { enabled: false, providers: { feishu: { enabled: false, mode: 'webhook', inboundControlEnabled: false } } },
        connection: { state: 'disconnected' }, control: { enabled: false },
      } }
      else if (method === 'token.status') result = { configured: tokenConfigured }
      else if (method === 'token.save' && input.token === 'invalid fixture') result = { error: 'invalid-token' }
      else if (method === 'token.save' || method === 'token.remove') {
        tokenConfigured = method === 'token.save'
        result = { configured: tokenConfigured }
      }
      else if (method === 'storage.get') result = stored.get(input.key) ?? { revision: 0, value: null }
      else if (method === 'storage.set') { result = { revision: (stored.get(input.key)?.revision ?? 0) + 1, value: input.value }; stored.set(input.key, result as { revision: number; value: unknown }) }
      else if (method === 'models.catalog') result = [{ id: 'local', name: 'Local provider', models: [{ id: 'model-a', name: 'Model A' }, { id: 'model-b', name: 'Model B' }] }]
      else if (method === 'settings.snapshot') result = { value: settings, revision: revision.toString(16).padStart(64, '0') }
      else if (method === 'settings.update') { settings = input.value; revision++ }
      else if (method === 'settings.credential-status' || method === 'settings.credential-set') result = { configured: false }
      else if (method === 'settings.check') result = { generation: { status: 'ready' }, jev: { status: 'disabled' } }
      else if (method === 'migration.status') result = { steps: {} }
      else if (method === 'workflowx.status') result = params.get('workflowx') ?? 'available'
      else if (method === 'workflowx.open') result = null
      else if (method === 'legacy.list') result = [{ id: 'legacy', name: 'Legacy blueprint', nodes: 1 }]
      else if (method === 'legacy.preview') result = { token: 'preview-1', notes: [{ uri: 'note://fixture', title: 'Imported note', kind: 'decision' }], warnings: [], documents: [] }
      else if (method === 'legacy.apply') result = { ok: true }
      else if (method === 'settings.read') result = cpa
      else if (method === 'settings.save') cpa = input.settings
      else if (method === 'runtime.status') result = { phase: 'stopped', busy: false, revision: 0 }
      channel.port1.postMessage({ protocol: 1, type: 'response', requestId: request.requestId, ok: true, result: kind === 'cpa' && native ? { ok: true, data: result } : result, contextRevision: 0 })
    }
    frame.contentWindow!.postMessage({ type: 'janusx:plugin-port', contextRevision: 0 }, location.origin, [channel.port2])
  })
  frame.src = location.pathname + location.search + '&frame=1'
  document.getElementById('root')!.append(frame)
} else if (pluginEntry) {
  document.body.dataset.view = viewId
  await pluginEntry()
  window.parent.postMessage('fixture-ready', location.origin)
} else {
  let content: React.ReactNode
  if (kind === 'blueprint') {
    const [{ connect }, { Settings }, { LegacyImport }, { setLocale }] = await Promise.all([
      import('../../../plugins/blueprint/src/ui/client'), import('../../../plugins/blueprint/src/ui/Settings'),
      import('../../../plugins/blueprint/src/ui/LegacyImport'), import('../../../plugins/blueprint/src/ui/i18n'),
    ])
    const connection = connect()
    window.parent.postMessage('fixture-ready', location.origin)
    await connection; setLocale(locale)
    content = <>
      <Settings />
      {!params.has('settings-only') && <LegacyImport changed={() => { document.body.dataset.imported = 'true' }} />}
    </>
  } else {
    const [{ setApi }, { CpaSettingsPanel }, { setLocale }] = await Promise.all([
      import('../../../plugins/cpa/src/ui/bridge'), import('../../../plugins/cpa/src/ui/CpaSettingsPanel'), import('../../../plugins/cpa/src/ui/i18n'),
    ])
    const connection = connectPlugin()
    window.parent.postMessage('fixture-ready', location.origin)
    setApi(await connection); setLocale(locale)
    content = <CpaSettingsPanel />
  }
  createRoot(document.getElementById('root')!).render(<SettingsSurface scrollable style={{ height: '100vh' }}>{content}</SettingsSurface>)
}
