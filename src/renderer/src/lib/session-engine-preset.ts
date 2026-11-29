import type { TerminalPreset } from '@/types'
import { isTerminalPreset } from '../../../shared/terminalLaunch'

export function sessionEnginePreset(engine: string): TerminalPreset {
  return isTerminalPreset(engine) ? engine : 'shell'
}
