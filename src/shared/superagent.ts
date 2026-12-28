// Engine-owned implementation. See weave:agent-superagent-recovery
export * from '@janus-agent/janus-agent/superagent/contracts/superagent'

// A host-reserved route key keeps the predecessor in the engine's immutable
// creation identity. No schema migration or title-based grouping is required.
export const implementationPrefix = 'janus-implement-'
export function analysisPredecessor(work: { creationId: string; sourceInputId: string }) {
  const prefix = work.sourceInputId + ':' + implementationPrefix
  if (!work.creationId?.startsWith(prefix)) return
  const id = work.creationId.slice(prefix.length)
  if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) return id
}
