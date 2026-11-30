import type { IPty } from 'node-pty'
import type { ResolvedLaunch } from '../platform/runtime-context'

export type TerminalPreset = 'shell' | 'claude' | 'codex' | 'opencode' | 'janus' | 'pi' | 'dsh' | 'agy'

export interface TerminalConfig {
  id: string
  workspaceId: string
  cwd: string
  shell: string
  /** When set, spawn this program directly instead of a shell. */
  program?: string
  programArgs?: string[]
  /** Main-only launch snapshot; never accepted from a renderer DTO. */
  launch?: ResolvedLaunch
  /** Set when the PTY output is captured without an xterm renderer. */
  headless?: boolean
  providerStorePath?: string
  cols?: number
  rows?: number
  env?: Record<string, string>
}

export interface TerminalInstance {
  /** Backend owned by this terminal, released on explicit close/replacement/shutdown. */
  disposeRuntime?: () => void | Promise<void>
  id: string
  pty: Pick<IPty, 'pid' | 'write' | 'resize' | 'kill' | 'onData' | 'onExit'>
  /** Remote processes outlive the desktop. Detach never signals the process. */
  remote?: { detach(): void; end(): Promise<void> }
  config: TerminalConfig
  status: 'idle' | 'running' | 'exited'
  createdAt: number
  outputBuffer: string
  outputSeq: number
  lastCols?: number
  lastRows?: number
}

export interface TerminalPresetConfig {
  name: string
  preset: TerminalPreset
  command?: string
  args?: string[]
  description: string
}
