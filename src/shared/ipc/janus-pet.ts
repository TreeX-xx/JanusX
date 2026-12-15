// Note: .agents/notes/workbench/island/ideas/janus-functional-character.md
export const PET = {
  defer: 'janus-pet:defer', state: 'janus-pet:state', changed: 'janus-pet:changed', panel: 'janus-pet:panel',
  move: 'janus-pet:move', hit: 'janus-pet:hit', menu: 'janus-pet:menu',
  act: 'janus-pet:act', command: 'janus-pet:command', ack: 'janus-pet:ack',
} as const

export type PetPanel = 'closed' | 'input' | 'request'
export interface PetRequest {
  key: string
  kind: 'approval' | 'question'
  native?: boolean
  worker?: { workId: string; conversationId: string }
  terminalId: string
  workspaceId: string
  source: string
  summary: string
}
export interface PetLayout { left: number; top: number; above: boolean; size: number }
export interface PetState { deferred: string[]; requests: PetRequest[]; layout: PetLayout }
export type PetAction = { type: 'ask'; text: string } | { type: 'reveal'; key: string }
export type PetCommand = { type: 'ask'; text: string } | { type: 'reveal'; request: PetRequest }
export interface JanusPetAPI {
  state(): Promise<PetState>
  onChanged(callback: (state: PetState) => void): () => void
  defer(key: string): void
  panel(panel: PetPanel): void
  move(x: number, y: number, save: boolean): void
  hit(interactive: boolean): void
  menu(labels: { place: string; pending: string }): Promise<'place' | 'pending' | null>
  act(action: PetAction): Promise<boolean>
  onCommand(callback: (command: PetCommand) => Promise<boolean>): () => void
}

export function petRequestKey(terminalId: string, threadId: string | null, kind: PetRequest['kind'], id: string | number) {
  return JSON.stringify([terminalId, threadId, kind, id])
}
