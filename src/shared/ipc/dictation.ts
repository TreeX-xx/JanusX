export const DICTATION = { command: 'dictation:command', update: 'dictation:update' } as const
export type DictationCommand =
  | { id: string; action: 'start'; locale: 'zh-CN' | 'en-US' }
  | { id: string; action: 'stop' | 'cancel' }
export type DictationUpdate = {
  id: string
  state: 'recording' | 'preview' | 'final' | 'error'
  text: string
}
export interface DictationAPI {
  command(command: DictationCommand): void
  onUpdate(listener: (update: DictationUpdate) => void): () => void
}
