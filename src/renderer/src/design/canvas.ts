// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { z } from 'zod'
import { isStandalone } from '../../../shared/design/standalone'
import { useWorkspaceStore } from '@/stores/workspace'
import { viewportSize, type CanvasQuery, type CanvasSnapshot } from '../../../shared/design/panel'
import { designSessionKey, initialDesignSession, useDesignSessions } from './session-state'

const region = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().positive(), height: z.number().positive() })
const panelReply = z.object({
  lease: z.string().uuid().optional(), ready: z.boolean(), error: z.string().max(2048).optional(),
  region: region.optional(), viewport: viewportSize.optional(), inspecting: z.boolean(),
})

type Reader = (source: string, query: CanvasQuery) => Promise<z.infer<typeof panelReply> | null>
const panels = new Map<string, { active: () => boolean; read: Reader }>()

export function registerCanvas(owner: string, channel: MessagePort, leases: Map<string, string>, active: () => boolean) {
  const read: Reader = (source, query) => new Promise(resolve => {
    const { port1, port2 } = new MessageChannel()
    const timer = setTimeout(() => { port1.close(); resolve(null) }, 1500)
    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      port1.close()
      const reply = panelReply.safeParse(data)
      if (!active() || !reply.success || (reply.data.lease && leases.get(reply.data.lease) !== source)) return resolve(null)
      resolve(reply.data)
    }
    channel.postMessage({ event: 'canvas', source, viewport: query.viewport, reload: query.reload }, [port2])
  })
  panels.set(owner, { active, read })
  return () => { if (panels.get(owner)?.read === read) panels.delete(owner) }
}

export async function readCanvas(query: CanvasQuery): Promise<CanvasSnapshot | null> {
  const owner = designSessionKey(query, query.terminalId)
  const session = () => useDesignSessions.getState().sessions[owner] ?? initialDesignSession
  const current = session()
  if (query.expectedSource && query.expectedSource !== current.source) return null
  const selected = () => {
    const state = useWorkspaceStore.getState()
    return state.activeWorkspaceId === query.workspaceId && state.activeTerminalId === query.terminalId
  }
  const result = { page: current.page, mode: current.mode ?? 'interaction', source: current.source, viewport: current.viewport }
  if (isStandalone(current.source) && query.standalone !== current.source) return { ...result, active: false }
  const panel = panels.get(owner)
  if (!panel?.active() || !selected() || current.page !== 'preview') return { ...result, active: false }
  const reply = await panel.read(current.source, query)
  const latest = session()
  if (!reply || !selected() || panel !== panels.get(owner) || latest.page !== 'preview' || latest.source !== current.source || latest.mode !== current.mode) return null
  return { ...result, ...reply, active: true, selection: query.selection && reply.inspecting && latest.mode === 'design' ? latest.selection : undefined }
}
