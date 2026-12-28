// Engine-owned implementation. See weave:agent-superagent-recovery
export * from '@janus-agent/janus-agent/superagent/contracts/superagent-worker'

export function codexHistoryFailure(diagnostic?: string) {
  return !!diagnostic && /thread_history_\d+\.sqlite\b/i.test(diagnostic) &&
    /database disk image is malformed|file is not a database/i.test(diagnostic)
}
