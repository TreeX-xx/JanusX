export type ConnectionPhase = 'idle' | 'signal' | 'direct' | 'pending' | 'online' | 'offline' | 'expired' | 'denied' | 'revoked' | 'timeout' | 'camera' | 'error'
export type Appearance = 'system' | 'light' | 'dark'

export interface Session {
  id: string
  title: string
  pid: number
  alive: boolean
}

export interface WorkbenchState {
  screen: 'device' | 'sessions' | 'terminal'
  phase: ConnectionPhase
  notice: string
  terminalStatus: string
  lanOnly: boolean
  remembered: boolean
  retryable: boolean
  workspace: string
  desktop: string
  phone: string
  appearance: Appearance
  dark: boolean
  creating: boolean
  sending: boolean
  selected: string
  sessions: Session[]
}

export const initialState: WorkbenchState = {
  screen: 'device', phase: 'idle', notice: '', terminalStatus: '', lanOnly: true,
  remembered: false, retryable: false, workspace: '', desktop: '', phone: 'Android',
  appearance: 'system', dark: false, creating: false, sending: false, selected: '', sessions: [],
}

export type Action = 'scan' | 'pair' | 'reconnect' | 'disconnect' | 'pairing' | 'sessions' | 'device' | 'create' | 'select' | 'input' | 'key' | 'sync' | 'log' | 'diagnostics' | 'appearance'
export type Dispatch = (action: Action, value?: string) => void

declare global {
  interface Window {
    mobileWorkbench: {
      update(state: WorkbenchState): void
      delivered(id: string, text: string): void
      back(): boolean
    }
  }
}
