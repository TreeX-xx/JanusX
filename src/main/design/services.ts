// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { unwatchDesign } from './history'
import { startDesignPreview } from './preview'

interface Service {
  controller: AbortController
  clients: Set<string>
  ready: Promise<string>
  url?: string
}

const services = new Map<string, Service>()
type Client = { key: string; service: Service } | { document: string; resourcePrefix?: string; dispose: () => void }
const clients = new Map<string, Client | null>()
function ownedService(lease: string) {
  const client = clients.get(lease)
  return client && 'service' in client ? client.service : undefined
}

export function reservePreview(lease: string) {
  if (typeof lease !== 'string' || !/^[a-f0-9-]{36}$/.test(lease) || clients.has(lease)) throw new Error('Invalid preview request.')
  clients.set(lease, null)
}

export async function connectPreview(lease: string, workspaceId: string, root: string, source: string, temp: string, stopped: (id: string) => void, snapshot?: string) {
  if (!clients.has(lease)) throw new Error('Preview closed.')
  const key = JSON.stringify([workspaceId, root, source, snapshot])
  let service = services.get(key)
  if (!service) {
    const controller = new AbortController()
    const active: Set<string> = new Set()
    const ready = startDesignPreview(root, source, temp, controller.signal, () => {
      if (services.get(key)?.controller !== controller) return
      services.delete(key)
      for (const id of active) { unwatchDesign(id); clients.delete(id); stopped(id) }
      active.clear()
    }, snapshot)
    service = { controller, clients: active, ready }
    services.set(key, service)
  }
  service.clients.add(lease)
  clients.set(lease, { key, service })
  try {
    const url = await service.ready
    if (ownedService(lease) !== service) throw new Error('Preview closed.')
    service.url = url
    return url
  } catch (error) {
    if (ownedService(lease) === service) closePreview(lease)
    throw error
  }
}

export function connectDocument(lease: string, url: string, dispose: () => void, resourcePrefix?: string) {
  if (!clients.has(lease)) { dispose(); throw new Error('Preview closed.') }
  clients.set(lease, { document: url, dispose, resourcePrefix })
  return url
}

export function previewUrl(lease: string) {
  const client = clients.get(lease)
  return client && 'document' in client ? client.document : ownedService(lease)?.url
}

export function matchesPreviewDocument(lease: string, href: string) {
  const client = clients.get(lease)
  const url = previewUrl(lease)
  if (!client || !url || !URL.canParse(href)) return false
  const target = new URL(href), expected = new URL(url)
  if (target.origin !== expected.origin) return false
  if ('service' in client) return target.pathname === expected.pathname
  return !client.resourcePrefix || target.pathname.startsWith(client.resourcePrefix)
}

export function closePreview(lease: string) {
  unwatchDesign(lease)
  const client = clients.get(lease)
  clients.delete(lease)
  if (!client) return
  if ('document' in client) { client.dispose(); return }
  const { key, service } = client
  service.clients.delete(lease)
  if (service.clients.size === 0) { services.delete(key); service.controller.abort() }
}

export function stopDesignPreviews() {
  for (const id of clients.keys()) closePreview(id)
}
