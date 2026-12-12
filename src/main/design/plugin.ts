// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { protocol } from 'electron'
import type { JsonValue } from '@janusx/plugin-sdk'
import { DESIGN_ORIGIN, DESIGN_PLUGIN } from '../../shared/design/plugin'
import type { PluginService } from '../plugins/service'

let service: PluginService | undefined
export const designAvailable = (projectId?: string) => Boolean(service?.designPackage(projectId))
export const designVersion = (projectId: string) => service?.designPackage(projectId)?.manifest.version
export function designAsset(name: string): Buffer
export function designAsset(name: string, required: false): Buffer | undefined
export function designAsset(name: string, required = true) {
  const bytes = service?.designPackage()?.files.get('dist/' + name)
  if (!bytes && required) throw new Error('DESIGN_PLUGIN_UNAVAILABLE')
  return bytes
}
export async function designCall<T = JsonValue>(method: string, input: JsonValue): Promise<T> {
  if (!service || !designAvailable()) throw new Error('DESIGN_PLUGIN_UNAVAILABLE')
  return await service.nativeCall(DESIGN_PLUGIN, method, input) as T
}

const panelFiles = new Map([['panel.html', 'text/html'], ['panel.css', 'text/css'], ['panel.js', 'text/javascript']])
export function configureDesignPackage(plugins: PluginService) {
  service = plugins
  // The host page can embed only this fixed origin. It never imports scripts into its own world.
  protocol.handle('janusx-plugin', request => {
    const url = new URL(request.url)
    const file = url.pathname.slice(1), mime = panelFiles.get(file)
    if (request.method !== 'GET' || url.href !== DESIGN_ORIGIN + '/' + file || !mime) return new Response(null, { status: 404 })
    const bytes = designAsset(file, false)
    if (!bytes) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src http://localhost:* http://127.0.0.1:* https://localhost:* https://127.0.0.1:*; object-src 'none'; base-uri 'none'; form-action 'none'",
    } })
  })
}
