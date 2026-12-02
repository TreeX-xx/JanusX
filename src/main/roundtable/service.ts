import type { RoundtableAdvanceOptions, RoundtableEventEnvelope, RoundtableState } from '../../shared/roundtable/events'
import type { RoundtableStartInput } from '../../shared/ipc/roundtable'
import { exportRoundtableMarkdown, type RoundtableExportFormat } from '../../shared/roundtable/export'
import { configService } from '../config/service'
import { realpath } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import type { RoundtableAccess } from '../plugins/roundtable-workflow'
import { createModelAgents, selectRoundtableModel } from './model-agents'
import { buildArtifactBundle, resolveBundleRetry, snapshotSourceFacts, staleSnapshotDiagnostic, type ArtifactBundle } from './artifact-bundle'
import { harnessNoteService } from '../harness/service'
import { validateBundle, validateChangeSet } from '@janus-agent/harness-core'
import { RoundtableRuntime } from './runtime'
import { roundtableStore } from './store'
import { app } from 'electron'
import { join } from 'node:path'
import { resolveRegisteredWorkspace } from '../companion/workspace-registry'
import { noteAuthoringContext } from '@janusx/note-tools'
import { PluginError } from '@janusx/plugin-sdk'

function publishedEvent(event: RoundtableEventEnvelope): RoundtableEventEnvelope {
  if (event.type !== 'agent:prepared') return event
  const { sessionId, roundId, slot, eventId, seq, occurredAt } = event
  return { type: 'agent:buffered', sessionId, roundId, slot, eventId, seq, occurredAt }
}

function publishedState(state: RoundtableState): RoundtableState {
  const { pendingSeats: _unpublished, ...published } = state
  return published
}

export class RoundtableService {
  private readonly sessions = new Map<string, RoundtableRuntime>()
  private readonly loading = new Map<string, Promise<RoundtableRuntime | null>>()
  private readonly starts = new Map<string, { fingerprint: string; receipt: Promise<RoundtableState>; finished: Promise<RoundtableState> }>()
  private readonly writes = new WeakMap<RoundtableRuntime, Promise<void>>()

  constructor(private readonly access: RoundtableAccess, private readonly publish: (event: RoundtableEventEnvelope) => void) {}

  async listMeetings() {
    const entries = await roundtableStore.listMeetings()
    this.access.signal.throwIfAborted()
    return entries.flatMap(({ workspaceIds, ...entry }) => {
      try { workspaceIds.forEach(id => this.access.authorizeWorkspace(id)) }
      catch (cause) {
        if (cause instanceof PluginError && cause.code === 'PATH_NOT_GRANTED') return []
        throw cause
      }
      return [entry]
    })
  }

  async start(input: string | RoundtableStartInput, onStarted?: (state: RoundtableState) => void): Promise<RoundtableState> {
    const request = typeof input === 'string' ? { prompt: input } : input
    if (!request.requestId) {
      const runtime = this.createRuntime(request.toolTimeoutMs, onStarted)
      return this.run(runtime, () => runtime.start(request))
    }
    this.access.signal.throwIfAborted()
    const workspaces = (request.workspaceResources ?? []).map(item => item.workspaceId)
    for (const id of workspaces) this.access.authorizeWorkspace(id)
    const hash = (value: string) => createHash('sha256').update(value).digest('hex')
    const sessionId = 'session-key-' + hash(request.requestId)
    const fingerprint = hash(JSON.stringify([request.prompt.trim(), workspaces, request.toolTimeoutMs ?? 30_000]))
    let start = this.starts.get(sessionId)
    if (!start) {
      let admit!: (state: RoundtableState) => void
      const admitted = new Promise<RoundtableState>(resolve => { admit = resolve })
      const finished = this.restore(sessionId).then(saved => {
        if (saved) {
          if (saved.startFingerprint !== fingerprint) throw new Error('Roundtable start ID was already used for different input')
          return saved
        }
        const runtime = this.createRuntime(request.toolTimeoutMs, admit)
        return this.run(runtime, () => runtime.start(request, { sessionId, fingerprint }))
      }).finally(() => this.starts.delete(sessionId))
      const receipt = Promise.race([admitted, finished])
      void receipt.catch(() => {})
      start = { fingerprint, receipt, finished }
      this.starts.set(sessionId, start)
    }
    if (start.fingerprint !== fingerprint) throw new Error('Roundtable start ID was already used for different input')
    if (onStarted) void start.receipt.then(onStarted, () => {})
    return start.finished
  }

  private async resolveWorkspace(id: string) {
    this.access.authorizeWorkspace(id)
    const registered = await resolveRegisteredWorkspace(join(app.getPath('userData'), 'janusx', 'workspaces'), id)
    this.access.signal.throwIfAborted()
    return { path: registered.path, name: registered.name }
  }

  private createRuntime(toolTimeoutMs?: number, onStarted?: (state: RoundtableState) => void): RoundtableRuntime {
    this.access.signal.throwIfAborted()
    const runtime: RoundtableRuntime = new RoundtableRuntime(createModelAgents(this.access.program), this.access.program, {
      toolTimeoutMs, resolveWorkspace: id => this.resolveWorkspace(id), persisted: () => this.writes.get(runtime), selectModel: selectRoundtableModel,
    })
    runtime.onEvent(event => {
      if (event.type === 'session:created') this.sessions.set(event.sessionId, runtime)
      const snapshot = runtime.getState()
      const saved = (this.writes.get(runtime) ?? Promise.resolve()).then(async () => {
        try { await roundtableStore.append(event.sessionId, event, snapshot) }
        catch (cause) {
          runtime.cancel()
          if (this.sessions.get(event.sessionId) === runtime) this.sessions.delete(event.sessionId)
          // An early start receipt may already be visible. Report the write failure separately from saved history.
          if (!this.access.signal.aborted) this.publish({ type: 'session:save-failed', sessionId: event.sessionId, eventId: randomUUID(), occurredAt: new Date().toISOString() })
          throw cause
        }
        if (!this.access.signal.aborted) {
          if (event.type === 'round:started' && event.trigger === 'initial-input') onStarted?.(publishedState(snapshot))
          this.publish(publishedEvent(event))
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
      return publishedState(await operation())
    } finally {
      this.access.signal.removeEventListener('abort', cancel)
      await this.writes.get(runtime)
    }
  }

  private async require(sessionId: string): Promise<RoundtableRuntime> {
    const runtime = await this.find(sessionId)
    if (!runtime) throw new Error('Unknown roundtable session: ' + sessionId)
    return runtime
  }

  private async find(sessionId: string): Promise<RoundtableRuntime | null> {
    this.access.signal.throwIfAborted()
    const pending = this.loading.get(sessionId)
    if (pending) return pending
    const active = this.sessions.get(sessionId)
    if (active) return active
    const load = roundtableStore.load(sessionId, true).then(async saved => {
      this.access.signal.throwIfAborted()
      if (!saved) return null
      for (const resource of saved.state.workspaceResources) this.access.authorizeWorkspace(resource.workspaceId)
      const runtime = this.createRuntime()
      runtime.hydrate(saved.state)
      this.sessions.set(sessionId, runtime)
      runtime.recoverInterruption()
      await this.writes.get(runtime)
      return runtime
    }).finally(() => this.loading.delete(sessionId))
    this.loading.set(sessionId, load)
    return load
  }

  async advance(sessionId: string, input = '', requestId?: string, options?: RoundtableAdvanceOptions): Promise<RoundtableState> {
    const runtime = await this.require(sessionId)
    const state = runtime.getState()
    if (requestId && state.advanceKeys && Object.hasOwn(state.advanceKeys, requestId)) return this.run(runtime, () => runtime.advance(input, requestId, options))
    const program = this.access.program
    if (state.workflowId && (state.workflowId !== program.id || (state.workflowVersion !== program.version && !program.compatibleVersions?.includes(state.workflowVersion ?? '')))) {
      throw new Error('This meeting requires workflow ' + state.workflowId + ' ' + state.workflowVersion)
    }
    for (const resource of state.workspaceResources) {
      const current = await this.resolveWorkspace(resource.workspaceId)
      if (await realpath(current.path) !== resource.workspacePath) throw new Error('The attached workspace has moved. Start a new meeting to use it.')
    }
    const latest = runtime.getState()
    if (latest.roundNumber !== state.roundNumber && !(requestId && latest.advanceKeys && Object.hasOwn(latest.advanceKeys, requestId))) {
      throw new Error('Roundtable round has changed')
    }
    return this.run(runtime, () => runtime.advance(input, requestId, options))
  }

  async adopt(sessionId: string, factId: string): Promise<RoundtableState> {
    const runtime = await this.require(sessionId)
    return this.run(runtime, () => runtime.adopt(factId))
  }

  async eventsSince(sessionId: string, after: number): Promise<RoundtableEventEnvelope[]> {
    const state = await this.savedState(sessionId)
    const events = await roundtableStore.eventsSince(sessionId, after, state)
    this.access.signal.throwIfAborted()
    return events.map(publishedEvent)
  }

  async end(sessionId: string): Promise<RoundtableState> {
    const runtime = await this.require(sessionId)
    return this.run(runtime, () => runtime.end())
  }

  async restore(sessionId: string): Promise<RoundtableState | null> {
    const runtime = await this.find(sessionId)
    if (!runtime) return null
    const snapshot = runtime.getState()
    await this.writes.get(runtime)
    this.access.signal.throwIfAborted()
    return publishedState(snapshot)
  }

  private async savedState(sessionId: string): Promise<RoundtableState> {
    const state = await this.restore(sessionId)
    if (!state) throw new Error('Unknown roundtable session: ' + sessionId)
    return state
  }

  async exportMarkdown(sessionId: string, format?: RoundtableExportFormat): Promise<string> {
    const state = await this.savedState(sessionId)
    const language = format === 'minutes' && state.workspaceResources.length ? await configService.getResolvedLanguage() : undefined
    return exportRoundtableMarkdown(state, format, language)
  }
  /**
   * Builds a native `harness-bundle/1` proposal from session facts without
   * touching `.agents/notes`. Only diagnostic-free bundles are persisted;
   * callers must refuse to apply anything else. Markdown exports are standalone files.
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
    const state = await this.savedState(sessionId)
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
