// weave:workbench-browser
import { randomUUID } from 'node:crypto'
import type { PreviewSource } from '../../shared/ipc/window-preview'

// A CLI name or a working directory cannot distinguish two splits running the same agent.
// This ephemeral routing key grants no authority over the controller.
const terminals = new Map<string, string>()
let listener: ((owner: string, run: string, source?: PreviewSource) => void) | undefined

export function bindPreviewTerminal(id: string) {
  const token = randomUUID()
  terminals.set(id, token)
  return token
}
export function previewOwner(token?: string) {
  if (token) for (const [id, key] of terminals) if (key === token) return 'terminal:' + id
}
export function forgetPreviewTerminal(id: string) {
  terminals.delete(id)
  listener?.('terminal:' + id, '')
}
export function onComputerPreview(handler: NonNullable<typeof listener>) {
  listener = handler
}
export function computerPreview(owner: string | undefined, run: string, source?: PreviewSource) {
  if (owner) listener?.(owner, run, source)
}
