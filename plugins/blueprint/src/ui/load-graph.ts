import type { Blueprint } from '../shared/janus/types'
import type { BlueprintHome, GraphPacket } from '../shared/graph-opening'
import { call } from './client'

export function loadGraph(mode: 'home', signal: AbortSignal): Promise<BlueprintHome | null>
export function loadGraph(mode: 'gzip', signal: AbortSignal): Promise<{ blueprint: Blueprint }>
export async function loadGraph(mode: 'home' | 'gzip', signal: AbortSignal) {
  const packet = await call<GraphPacket | null>('blueprint.graph-open', mode, signal)
  if (!packet) return null
  let data: string
  if ('data' in packet) data = packet.data
  else {
    try {
      const parts: string[] = []
      for (let index = 0; index < packet.parts; index += 4) {
        signal.throwIfAborted()
        const batch = Array.from({ length: Math.min(4, packet.parts - index) }, (_, i) =>
          call<{ text: string }>('blueprint.graph-part', { id: packet.id, index: index + i }, signal))
        for (const part of await Promise.all(batch)) parts.push(part.text)
      }
      data = parts.join('')
    } finally { void call('blueprint.graph-close', packet.id).catch(() => {}) }
  }
  signal.throwIfAborted()
  const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
}
