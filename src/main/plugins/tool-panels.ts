import { protocol } from 'electron'
import { isOptionalTool } from '../../shared/optional-tools'
import type { PluginService } from './service'

// Note: .agents/notes/workbench/plugin-contract-v1.md
const files = new Map([['panel.html', 'text/html'], ['panel.js', 'text/javascript'], ['panel.css', 'text/css']])
export function configureToolPanels(service: PluginService) {
  protocol.handle('janusx-plugin', async request => {
    const url = new URL(request.url)
    const name = url.pathname.slice(1), type = files.get(name)
    if (request.method !== 'GET' || !type || !isOptionalTool(url.hostname) ||
      url.href !== 'janusx-plugin://' + url.hostname + '/' + name) return new Response(null, { status: 404 })
    const bytes = await service.readOptionalToolAsset(url.hostname, 'dist/' + name).catch(() => undefined)
    if (!bytes) return new Response(null, { status: 404 })
    const images = url.hostname === 'official.repository' ? "'self' data: https:" : "'self' data:"
    return new Response(new Uint8Array(bytes), { headers: {
      'Content-Type': type + '; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src " + images + "; object-src 'none'; base-uri 'none'; form-action 'none'",
    } })
  })
}
