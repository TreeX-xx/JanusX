import type { AgentTurnRecorder } from '../knowledge/agent-turn-recorder'
import { activeProfilePlugin, allowedProfile, callProfile } from './port'

type Terminal = Parameters<AgentTurnRecorder['registerTerminal']>[0]
const terminals = new Map<string, Terminal>()
let report: Parameters<AgentTurnRecorder['setEventSink']>[0]
export const profileTerminalRecorder = {
  registerTerminal(terminal: Terminal) { terminals.set(terminal.terminalId, terminal) },
  unregisterTerminal(id: string) {
    const terminal = terminals.get(id)
    terminals.delete(id)
    const service = terminal && activeProfilePlugin(terminal.workspaceId)
    if (service) void callProfile(service, 'host.terminal-close', id).catch(() => {})
  },
  setEventSink(sink: typeof report) { report = sink },
  dispose() {
    terminals.clear()
    const service = activeProfilePlugin()
    if (service) void callProfile(service, 'host.terminals-reset', null).catch(() => {})
  },
  async isCaptureEnabled(id: string) {
    const terminal = terminals.get(id)
    return Boolean(terminal && await allowedProfile('inferEngineeringHabits', terminal.workspaceId))
  },
  async handleHookPayload(...[payload, semantic]: Parameters<AgentTurnRecorder['handleHookPayload']>) {
    const terminal = payload.terminalId && terminals.get(payload.terminalId)
    if (!terminal) return
    const service = await allowedProfile('inferEngineeringHabits', terminal.workspaceId)
    if (!service) return
    await callProfile(service, 'host.terminal', { terminal, payload, semantic })
  },
}

export function reportProfileTerminalEvent(event: Parameters<NonNullable<typeof report>>[0]) { report?.(event) }
