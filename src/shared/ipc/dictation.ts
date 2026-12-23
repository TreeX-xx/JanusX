export const DICTATION = {
  command: 'dictation:command', update: 'dictation:update',
  component: 'dictation:component', progress: 'dictation:progress',
} as const
export type DictationComponentAction = 'status' | 'install' | 'cancel' | 'remove'
export type DictationComponentState = 'missing' | 'ready' | 'busy' | 'failed' | 'corrupt' | 'cancelled'
  | 'downloadFailed' | 'diskFull' | 'integrityFailed'
export interface DictationComponent {
  manage(action: DictationComponentAction): Promise<DictationComponentState>
  onProgress(listener: (percent: number) => void): () => void
}
export type DictationCommand =
  | { id: string; action: 'start'; locale: 'zh-CN' | 'en-US' }
  | { id: string; action: 'stop' | 'cancel' }
export type DictationUpdate = {
  id: string
  state: 'recording' | 'preview' | 'final' | 'error'
  text: string
}
export interface DictationAPI {
  component?: DictationComponent
  command(command: DictationCommand): void
  onUpdate(listener: (update: DictationUpdate) => void): () => void
}
