// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
import { startDesignPreview } from './preview'

interface Service {
  controller: AbortController
  clients: Set<string>
  ready: Promise<string>
  url?: string
}

const services = new Map<string, Service>()
const clients = new Map<string, { key: string; service: Service } | null>()

export function reservePreview(lease: string) {
  if (typeof lease !== 'string' || !/^[a-f0-9-]{36}$/.test(lease) || clients.has(lease)) throw new Error('Invalid preview request.')
  clients.set(lease, null)
}

export async function connectPreview(lease: string, workspaceId: string, root: string, source: string, temp: string, stopped: (id: string) => void) {
  if (!clients.has(lease)) throw new Error('Preview closed.')
  const key = JSON.stringify([workspaceId, root, source])
  let service = services.get(key)
  if (!service) {
    const controller = new AbortController()
    const active: Set<string> = new Set()
    const ready = startDesignPreview(root, source, temp, controller.signal, () => {
      if (services.get(key)?.controller !== controller) return
      services.delete(key)
      for (const id of active) { clients.delete(id); stopped(id) }
      active.clear()
    })
    service = { controller, clients: active, ready }
    services.set(key, service)
  }
  service.clients.add(lease)
  clients.set(lease, { key, service })
  try {
    const url = await service.ready
    if (clients.get(lease)?.service !== service) throw new Error('Preview closed.')
    service.url = url
    return url
  } catch (error) {
    if (clients.get(lease)?.service === service) closePreview(lease)
    throw error
  }
}

export function previewUrl(lease: string) { return clients.get(lease)?.service.url }

export function closePreview(lease: string) {
  const client = clients.get(lease)
  clients.delete(lease)
  if (!client) return
  const { key, service } = client
  service.clients.delete(lease)
  if (service.clients.size === 0) { services.delete(key); service.controller.abort() }
}

export function stopDesignPreviews() {
  for (const id of clients.keys()) closePreview(id)
}
