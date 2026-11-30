import type { RoundtableEventEnvelope, RoundtableState, RoundtableWorkspaceResource } from '../../shared/roundtable/events'
import { exportRoundtableMarkdown } from '../../shared/roundtable/export'
import { markInterrupted, migrateRoundtableState } from '../../shared/roundtable/state'
import { realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { RoundtableAccess } from '../plugins/roundtable-workflow'
import { createModelAgents } from './model-agents'
import { buildArtifactBundle, resolveBundleRetry, snapshotSourceFacts, staleSnapshotDiagnostic, type ArtifactBundle } from './artifact-bundle'
import { harnessNoteService } from '../harness/service'
import { validateBundle, validateChangeSet } from '@janus-agent/harness-core'
import { RoundtableRuntime } from './runtime'
import { roundtableStore } from './store'
import { app } from 'electron'
import { join } from 'node:path'
import { resolveRegisteredWorkspace } from '../companion/workspace-registry'
import { noteAuthoringContext } from '@janusx/note-tools'

export class RoundtableService {
  private readonly sessions = new Map<string, RoundtableRuntime>()
  private readonly writes = new WeakMap<RoundtableRuntime, Promise<void>>()

  constructor(private readonly access: RoundtableAccess, private readonly publish: (event: RoundtableEventEnvelope) => void) {}

  async start(input: string | { prompt: string; workspaceResources?: RoundtableWorkspaceResource[]; toolTimeoutMs?: number }, onStarted?: (state: RoundtableState) => void): Promise<RoundtableState> {
    const runtime = this.createRuntime(typeof input === 'string' ? undefined : input.toolTimeoutMs, onStarted)
    return this.run(runtime, () => runtime.start(input))
  }

  private async resolveWorkspace(id: string) {
    this.access.authorizeWorkspace(id)
    const registered = await resolveRegisteredWorkspace(join(app.getPath('userData'), 'janusx', 'workspaces'), id)
    this.access.signal.throwIfAborted()
    return { path: registered.path, name: registered.name }
  }

  private createRuntime(toolTimeoutMs?: number, onStarted?: (state: RoundtableState) => void): RoundtableRuntime {
    this.access.signal.throwIfAborted()
    const runtime = new RoundtableRuntime(createModelAgents(this.access.program), this.access.program, {
      toolTimeoutMs, resolveWorkspace: id => this.resolveWorkspace(id),
    })
    runtime.onEvent(event => {
      if (event.type === 'session:created') this.sessions.set(event.sessionId, runtime)
      const snapshot = runtime.getState()
      const saved = (this.writes.get(runtime) ?? Promise.resolve()).then(async () => {
        try { await roundtableStore.append(event.sessionId, event, snapshot) }
        catch (cause) {
          runtime.cancel()
          // An early start receipt may already be visible. Report the write failure separately from saved history.
          if (!this.access.signal.aborted) this.publish({ type: 'session:save-failed', sessionId: event.sessionId, eventId: randomUUID(), occurredAt: new Date().toISOString() })
          throw cause
        }
        if (!this.access.signal.aborted) {
          if (event.type === 'round:started' && event.trigger === 'initial-input') onStarted?.(snapshot)
          this.publish(event)
        }
      })
      this.writes.set(runtime, saved)
      void saved.catch(() => runtime.cancel())
    })
    return runtime
  }

  private async run(runtime: RoundtableRuntime, operation: () => Promise<RoundtableState> | RoundtableState) {
    const cancel = () => runtime.cancel()
    this.access.signal.throwIfAborted()
    this.access.signal.addEventListener('abort', cancel, { once: true })
    try {
      return await operation()
    } finally {
      this.access.signal.removeEventListener('abort', cancel)
      await this.writes.get(runtime)
    }
  }

  private async require(sessionId: string): Promise<RoundtableRuntime> {
    const active = this.sessions.get(sessionId)
    if (active) return active
    const state = await this.restore(sessionId)
    if (!state) throw new Error('Unknown roundtable session: ' + sessionId)
    // Concurrent restores of one meeting share the same command state.
    const existing = this.sessions.get(sessionId)
    if (existing) return existing
    const runtime = this.createRuntime()
    runtime.hydrate(state)
    this.sessions.set(sessionId, runtime)
    return runtime
  }

  async advance(sessionId: string, input = '', requestId?: string): Promise<RoundtableState> {
    const runtime = await this.require(sessionId)
    const state = runtime.getState()
    if (requestId && state.advanceKeys && Object.hasOwn(state.advanceKeys, requestId)) return this.run(runtime, () => runtime.advance(input, requestId))
    if (state.workflowId && (state.workflowId !== this.access.program.id || state.workflowVersion !== this.access.program.version)) {
      throw new Error('This meeting requires workflow ' + state.workflowId + ' ' + state.workflowVersion)
    }
    for (const resource of state.workspaceResources) {
      const current = await this.resolveWorkspace(resource.workspaceId)
      if (await realpath(current.path) !== resource.workspacePath) throw new Error('The attached workspace has moved. Start a new meeting to use it.')
    }
    return this.run(runtime, () => runtime.advance(input, requestId))
  }

  async end(sessionId: string): Promise<RoundtableState> {
    const runtime = await this.require(sessionId)
    return this.run(runtime, () => runtime.end())
  }

  async restore(sessionId: string): Promise<RoundtableState | null> {
    const active = this.sessions.get(sessionId)
    if (active) {
      const snapshot = active.getState()
      await this.writes.get(active)
      return snapshot
    }
    const saved = await roundtableStore.load(sessionId, true)
    this.access.signal.throwIfAborted()
    if (saved) for (const resource of saved.state.workspaceResources) this.access.authorizeWorkspace(resource.workspaceId)
    return saved ? markInterrupted(migrateRoundtableState(saved.state)) : null
  }

  async exportMarkdown(sessionId: string): Promise<string> {
    return exportRoundtableMarkdown((await this.require(sessionId)).getState())
  }
  /**
   * Builds a native `harness-bundle/1` proposal from session facts without
   * touching `.agents/notes`. Only diagnostic-free bundles are persisted;
   * callers must refuse to apply anything else. `exportMarkdown` stays the
   * explicit meeting-log export and never becomes a note asset.
   */
  async buildBundle(
    sessionId: string,
    input: {
      factIds?: string[]
      repoId: string
      root?: string
      bundleId?: string
      revision?: number
      parentUri?: string
      excluded?: Array<{ factId: string; reason: string }>
    },
  ): Promise<{ bundle: ArtifactBundle; diagnostics: Array<{ code: string; message: string; path?: string }>; snapshotHash: string }> {
    const state = (await this.require(sessionId)).getState()
    const missing = (input.factIds ?? []).filter((id) => !state.facts.some((fact) => fact.id === id))
    const diagnostics = missing.map((id) => ({ code: 'NOT_FOUND', message: `unknown fact ${id}`, path: 'factIds' }))
    const missingExcluded = (input.excluded ?? []).filter((e) => !state.facts.some((fact) => fact.id === e.factId))
    for (const e of missingExcluded) {
      diagnostics.push({ code: 'NOT_FOUND', message: `unknown fact ${e.factId}`, path: 'excluded' })
    }
    const facts = input.factIds ? state.facts.filter((fact) => input.factIds!.includes(fact.id)) : state.facts
    const excludedById = new Map((input.excluded ?? []).map((e) => [e.factId, e.reason]))
    const built = buildArtifactBundle({
      authoring: input.root ? await noteAuthoringContext(harnessNoteService, input.root, input.parentUri, input.repoId) : undefined,
      sessionId,
      roundNumber: state.roundNumber,
      repoId: input.repoId,
      bundleId: input.bundleId,
      revision: input.revision,
      items: facts.map((fact) => {
        const reason = excludedById.get(fact.id)
        if (reason !== undefined) return { fact, exclude: { reason } }
        return { fact, parentUri: input.parentUri }
      }),
    })
    const all = [...diagnostics, ...built.diagnostics]
    const snapshotHash = snapshotSourceFacts(facts, sessionId, state.roundNumber)
    if (all.length === 0 && input.bundleId !== undefined) {
      // Retry guard (C6): the same ids mean the same proposal. An identical
      // snapshot hands back the persisted bundle so retries keep operation
      // identities; moved sources demand a new revision, never an overwrite.
      const revision = input.revision ?? 1
      const saved = await roundtableStore.loadBundle(input.bundleId, revision)
      const verdict = resolveBundleRetry(
        saved === null ? null : (saved as { snapshotHash?: unknown }).snapshotHash,
        built.bundle.snapshotHash,
      )
      if (verdict === 'reuse-saved') {
        return { bundle: saved as unknown as ArtifactBundle, diagnostics: [], snapshotHash }
      }
      if (verdict === 'stale') {
        return { bundle: built.bundle, diagnostics: [staleSnapshotDiagnostic(revision)], snapshotHash }
      }
    }
    if (all.length === 0) await roundtableStore.saveBundle(built.bundle)
    return { bundle: built.bundle, diagnostics: all, snapshotHash }
  }
  /**
   * Applies a previously built bundle to a checkout root. The bundle keeps
   * its own changeset identity, so retrying the same bundle never duplicates
   * notes; partial success reports per-operation results for targeted retry.
   */
  async applyBundle(
    root: string,
    bundle: ArtifactBundle,
    reason: string,
  ): Promise<{ txId: string; applied: Array<{ operationId: string; relPath?: string }> }> {
    const problems = [
      ...validateBundle({ schema: bundle.schema, revision: bundle.revision, artifacts: bundle.artifacts }),
      ...validateChangeSet(bundle.changeSet),
    ]
    if (problems.length > 0) {
      throw { code: problems[0].code, message: problems[0].message, path: problems[0].path }
    }
    return harnessNoteService.applyBundleChangeSet(root, bundle.changeSet, reason)
  }
}
