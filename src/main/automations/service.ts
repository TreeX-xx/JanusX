import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { automationBatches, automationCardInputSchema, automationInputSchema, automationTargetSchema, retryableRuns, targetKey, isReminder, reviewSchema, type AutomationCard, type AutomationInput, type AutomationDefinition, type AutomationBaselines, type AutomationRun } from '../../shared/automations'
import { applyChanges, folderRange, resolveFolder, type FolderCursor } from './folder'
import { deployments, packCursors, prepareTargets, type CursorFile } from './targets'
import { atomicJson, jsonFiles, readJson } from './storage'
import { completeReport, git, range, resolveHead, resolveRepository, reviewContext, validateReview, type ReviewContext } from './git'
import { MISSED_GRACE_MS, RUN_HISTORY_LIMIT, RUN_TIMEOUT_MS, nextOccurrence } from './schedule'

export interface AutomationPorts {
  resolveWorkspace(id: string): Promise<string | undefined>;
  review(task: AutomationInput['tasks'][number], definition: AutomationDefinition, context: ReviewContext, signal: AbortSignal, prior: unknown): Promise<unknown>;
  changed(): void;
  removed?(id: string): void;
  completed?(run: AutomationRun): void;
  now?(): number;
}
// Single host writer. Disk writes happen before publication; long execution never holds this lane.
export class AutomationService {
  private cards = new Map<string, AutomationCard>()
  private deletingCards = new Map<string, AutomationCard & { deletedTaskIds: string[] }>()
  private definitions = new Map<string, AutomationDefinition>()
  private cursors = new Map<string, CursorFile>()
  private runs = new Map<string, AutomationRun>()
  private controllers = new Map<string, AbortController>()
  private flights = new Map<string, Promise<void>>()
  private deleting = new Map<string, number>()
  private active = 0
  private waiters: Array<() => void> = []
  private lane: Promise<unknown> = Promise.resolve()
  private automatic = false
  private timer?: ReturnType<typeof setInterval>
  private stopping = false
  constructor(private directory: string, private ports: AutomationPorts) {}
  private now() { return this.ports.now?.() ?? Date.now() }
  private serial<T>(action: () => Promise<T>): Promise<T> {
    const result = this.lane.then(action); this.lane = result.catch(() => {}); return result
  }
  private path(id: string, file: string) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid automation ID')
    return join(this.directory, id, file)
  }
  private deletionMarker(id: string) { this.path(id, ''); return join(this.directory, `${id}.deleted.json`) }
  private cardPath(id: string) { this.path(id, ''); return join(this.directory, 'cards', `${id}.json`) }
  private async writeCard(card: AutomationCard) {
    await atomicJson(this.cardPath(card.id), card); this.cards.set(card.id, card)
  }
  private async purge(id: string): Promise<void> {
    const root = resolve(this.directory), target = resolve(this.path(id, ''))
    if (dirname(target) !== root) throw new Error('Invalid automation directory')
    await rm(target, { recursive: true, force: true })
    await rm(this.deletionMarker(id), { force: true })
  }
  private async persistRun(run: AutomationRun) {
    if (!this.definitions.has(run.definitionId)) return
    await atomicJson(this.path(run.definitionId, `runs/${run.id}.json`), run); this.runs.set(run.id, run)
  }
  list() { return structuredClone([...this.definitions.values()]) }
  async branches(workspaceId: string): Promise<string[]> {
    const registered = await this.ports.resolveWorkspace(automationTargetSchema.shape.workspaceId.parse(workspaceId))
    if (!registered || registered.includes('://')) throw new Error('A registered local repository is required')
    const root = await resolveRepository(registered)
    const refs = await git(root, ['for-each-ref', '--format=%(refname:strip=2)', 'refs/heads/'])
    return refs.split(/\r?\n/).filter(name => name && automationTargetSchema.shape.branch.safeParse(name).success)
  }
  listCards() { return structuredClone([...this.cards.values()]) }
  async saveCard(name: string, id?: string, revision?: number): Promise<AutomationCard> {
    return this.serial(async () => {
      const input = automationCardInputSchema.parse({ name }), previous = id ? this.cards.get(id) : undefined
      if (id && (!previous || previous.revision !== revision)) throw new Error('revision_conflict: reload the card')
      const card = { ...input, id: id ?? randomUUID(), revision: (previous?.revision ?? 0) + 1, createdAt: previous?.createdAt ?? new Date(this.now()).toISOString() }
      await this.writeCard(card); this.ports.changed(); return structuredClone(card)
    })
  }
  async removeCard(id: string, revision: number): Promise<void> {
    const pending = await this.serial(async () => {
      const card = this.cards.get(id) ?? this.deletingCards.get(id)
      if (!card || card.revision !== revision) throw new Error('revision_conflict: reload the card')
      let marker = this.deletingCards.get(id)
      if (!marker) {
        const tasks = [...this.definitions.values()].filter(task => task.cardId === id)
        marker = { ...card, deletedTaskIds: tasks.map(task => task.id) }
        // One durable group marker makes all child deletions recoverable before publishing any removal.
        await atomicJson(this.cardPath(id), marker)
        this.deletingCards.set(id, marker); this.cards.delete(id)
        for (const task of tasks) {
          this.definitions.delete(task.id); this.deleting.set(task.id, task.revision)
          for (const run of this.runs.values()) if (run.definitionId === task.id) this.controllers.get(run.id)?.abort(new Error('Automation deleted'))
          this.ports.removed?.(task.id)
        }
        this.syncTimer()
        this.ports.changed()
      }
      return { ids: marker.deletedTaskIds, flights: [...this.runs.values()].filter(run => marker.deletedTaskIds.includes(run.definitionId)).flatMap(run => this.flights.get(run.id) ?? []) }
    })
    await Promise.allSettled(pending.flights)
    await this.serial(async () => {
      for (const taskId of pending.ids) {
        await this.purge(taskId); this.cursors.delete(taskId); this.deleting.delete(taskId)
        for (const run of this.runs.values()) if (run.definitionId === taskId) this.runs.delete(run.id)
      }
      await rm(this.cardPath(id), { force: true }); this.deletingCards.delete(id)
    })
  }
  history(id: string) { return this.definitions.has(id) ? structuredClone([...this.runs.values()].filter(run => run.definitionId === id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))) : [] }
  async initialize(startTimer = true): Promise<void> {
    let directories: string[] = []
    try { directories = await readdir(this.directory) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    for (const file of await jsonFiles(join(this.directory, 'cards'))) {
      const card = (await readJson<AutomationCard & { deletedTaskIds?: string[] }>(file))!
      if (card.deletedTaskIds) {
        for (const taskId of card.deletedTaskIds) await this.purge(taskId)
        await rm(file, { force: true })
      } else { automationCardInputSchema.parse({ name: card.name }); this.cards.set(card.id, card) }
    }
    // The marker lives outside the card directory, so a partially removed edit journal cannot resurrect a card.
    for (const name of directories) {
      const match = /^([a-zA-Z0-9_-]{1,128})\.deleted\.json$/.exec(name)
      if (match) await this.purge(match[1])
    }
    for (const id of directories.filter(name => /^[a-zA-Z0-9_-]{1,128}$/.test(name))) {
      const edit = await readJson<{ definition: AutomationDefinition; cursor: CursorFile }>(this.path(id, 'edit.json'))
      if (edit) {
        await atomicJson(this.path(id, 'cursor.json'), edit.cursor)
        await atomicJson(this.path(id, 'definition.json'), edit.definition)
        await rm(this.path(id, 'edit.json'))
      }
      const definition = await readJson<AutomationDefinition>(this.path(id, 'definition.json'))
      if (!definition) continue
      automationInputSchema.parse(this.input(definition))
      if (!definition.cardId) {
        // Legacy cards were schedulable definitions. Keep their IDs, cursor and run history as a single task.
        definition.cardId = id
        if (!this.cards.has(id)) await this.writeCard({ id, name: definition.name, revision: 1, createdAt: definition.createdAt })
        await atomicJson(this.path(id, 'definition.json'), definition)
      }
      if (!this.cards.has(definition.cardId)) throw new Error(`Missing automation card for ${id}`)
      this.definitions.set(id, definition)
      const cursor = await readJson<CursorFile>(this.path(id, 'cursor.json'))
      if (!cursor) throw new Error(`Missing baseline for ${id}`)
      const expected = definition.additionalTargets ?? []
      if (expected.length !== (cursor.additional?.length ?? 0) || expected.some((target, index) => targetKey(target) !== targetKey(cursor.additional![index]))) {
        throw new Error(`Missing or inconsistent target baselines for ${id}`)
      }
      this.cursors.set(id, cursor)
      // Admission is journalled before any child starts. Recover the entire batch as interrupted.
      const batch = await readJson<AutomationRun[]>(this.path(id, 'batch.json'))
      if (batch) await this.persistBatch(batch)
      for (const file of await jsonFiles(this.path(id, 'runs'))) {
        const run = (await readJson<AutomationRun>(file))!
        this.runs.set(run.id, run)
      }
    }
    // A complete persisted report is the recovery journal for the cursor CAS.
    for (const run of this.runs.values()) {
      if (run.report && !run.cursorApplied && ['running', 'succeeded', 'needs_attention'].includes(run.state)) await this.commitCursor(run)
      if (run.state === 'running' || run.state === 'queued') {
        run.state = run.report ? (this.cursorFor(run)?.attention ? 'needs_attention' : 'succeeded') : 'interrupted'
        run.reason = run.state === 'interrupted' ? 'Application stopped before completion; run again manually' : run.reason
        run.finishedAt = new Date(this.now()).toISOString(); await this.persistRun(run)
      }
      if (run.finishedAt && !run.notified) await this.notify(run)
    }
    this.automatic = startTimer
    this.syncTimer()
    if (this.timer) await this.tick()
  }
  private syncTimer(): void {
    const needed = this.automatic && !this.stopping && [...this.definitions.values()].some(task => task.enabled && task.nextRunAt)
    if (needed && !this.timer) {
      this.timer = setInterval(() => { void this.tick().catch(error => console.error('[automations]', error)) }, 30_000)
      this.timer.unref()
    } else if (!needed && this.timer) {
      clearInterval(this.timer)
      this.timer = undefined
    }
  }
  input(definition: AutomationDefinition): AutomationInput {
    const { id: _id, root: _root, revision: _revision, createdAt: _created, nextRunAt: _next, ...input } = definition
    return input
  }
  private targets(id?: string) {
    const definition = id && this.definitions.get(id)
    return definition ? deployments(definition, this.cursors.get(definition.id)!) : []
  }
  private cursorFor(run: AutomationRun) {
    return this.targets(run.definitionId).find(item => targetKey(item) === targetKey(run.snapshot))?.cursor
  }
  private prepare(input: AutomationInput, id?: string, baseline?: AutomationBaselines, previewFiles = false) {
    const enabling = input.enabled && !(id && this.definitions.get(id)?.enabled)
    const started = new Set<string>()
    if (enabling && id) {
      for (const run of this.runs.values()) if (run.definitionId === id) started.add(targetKey(run.snapshot))
    }
    return prepareTargets(input, key => this.ports.resolveWorkspace(key), this.targets(id), baseline,
      target => enabling && !started.has(targetKey(target)), previewFiles)
  }
  async preview(raw: AutomationInput, id?: string, baseline?: AutomationBaselines) {
    return (await this.prepare(automationInputSchema.parse(raw), id, baseline, true)).preview
  }
  async save(raw: AutomationInput, id?: string, revision?: number, baseline?: AutomationBaselines): Promise<AutomationDefinition> {
    return this.serial(async () => {
      const input = automationInputSchema.parse(raw), previous = id ? this.definitions.get(id) : undefined
      if (id && (!previous || previous.revision !== revision)) throw new Error('revision_conflict: reload the card')
      const nextId = id ?? randomUUID()
      // A missing repository must never prevent pausing its existing schedule.
      const pause = previous?.enabled && !input.enabled && !baseline && isDeepStrictEqual({ ...input, enabled: true, cardId: previous.cardId }, this.input(previous))
      const { preview, cursor } = pause ? { preview: { root: previous.root }, cursor: this.cursors.get(previous.id)! }
        : await this.prepare(input, id, baseline)
      if (previous && input.cardId && input.cardId !== previous.cardId) throw new Error('A task must remain in its card')
      const cardId = previous?.cardId ?? input.cardId ?? nextId
      let card = this.cards.get(cardId)
      if (!card && (previous || input.cardId)) throw new Error('Automation card not found')
      card = card ? { ...card, revision: card.revision + 1 } : { id: cardId, name: input.name, revision: 1, createdAt: new Date(this.now()).toISOString() }
      const definition: AutomationDefinition = { ...input, cardId, id: nextId, root: preview.root, revision: (previous?.revision ?? 0) + 1,
        createdAt: previous?.createdAt ?? new Date(this.now()).toISOString(), nextRunAt: nextOccurrence(input, this.now()) }
      // A small edit journal makes definition + baseline changes recoverable across either rename.
      // Invalidate a pending group-delete confirmation before committing a changed child.
      await this.writeCard(card)
      await atomicJson(this.path(nextId, 'edit.json'), { definition, cursor })
      await atomicJson(this.path(nextId, 'cursor.json'), cursor); this.cursors.set(nextId, cursor)
      await atomicJson(this.path(nextId, 'definition.json'), definition); this.definitions.set(nextId, definition)
      this.syncTimer()
      await rm(this.path(nextId, 'edit.json'))
      this.ports.changed(); return structuredClone(definition)
    })
  }
  private async persistBatch(batch: AutomationRun[]) {
    const file = this.path(batch[0].definitionId, 'batch.json')
    if (batch.length > 1) await atomicJson(file, batch)
    for (const run of batch) await atomicJson(this.path(run.definitionId, `runs/${run.id}.json`), run)
    if (batch.length > 1) await rm(file)
    for (const run of batch) this.runs.set(run.id, run)
  }
  private async trimHistory(id: string) {
    const history = [...this.runs.values()].filter(run => run.definitionId === id)
    if (history.length <= RUN_HISTORY_LIMIT) return
    const completed = automationBatches(history.sort((a, b) => b.startedAt.localeCompare(a.startedAt))).filter(batch => batch.every(run => run.finishedAt))
    for (const item of completed.slice(RUN_HISTORY_LIMIT).flat()) {
      await rm(this.path(id, `runs/${item.id}.json`), { force: true })
      this.runs.delete(item.id)
    }
  }
  retry(id: string, batchId: string, requestKey: string) {
    if (!batchId) throw new Error('Batch required')
    return this.run(id, requestKey, 'manual', undefined, batchId)
  }
  async run(id: string, requestKey: string, trigger: 'manual' | 'scheduled' = 'manual', skippedReason?: string, retryBatch?: string): Promise<AutomationRun> {
    return this.serial(async () => {
      if (this.stopping) throw new Error('Application is stopping')
      if (!/^[a-zA-Z0-9_:.-]{1,200}$/.test(requestKey)) throw new Error('Invalid request key')
      const definition = this.definitions.get(id)
      if (!definition) throw new Error(trigger === 'scheduled' ? 'Schedule changed' : 'Automation not found')
      const occurrenceKey = `${id}:${trigger}:${requestKey}`
      const history = [...this.runs.values()].filter(run => run.definitionId === id)
      const previous = history.find(run => run.occurrenceKey === occurrenceKey)
      if (previous) return structuredClone(previous)
      if (trigger === 'scheduled' && (!definition.enabled || definition.nextRunAt !== requestKey)) throw new Error('Schedule changed')
      const targets = this.targets(id)
      const retry = retryBatch ? retryableRuns(history.filter(run => (run.batchId ?? run.id) === retryBatch), history, definition.revision) : []
      const batchId = targets.length > 1 || retryBatch ? randomUUID() : undefined
      const startedAt = new Date(this.now()).toISOString(), batch: AutomationRun[] = []
      const fingerprints = new Map<string, FolderCursor['hashes']>()
      for (const { cursor, ...target } of targets) {
        const origin = retry.find(run => targetKey(run.snapshot) === targetKey(target))
        if (retryBatch && !origin) continue
        const overlapping = history.some(run => !run.finishedAt && targetKey(run.snapshot) === targetKey(target))
        if (retryBatch && overlapping) throw new Error('Target is busy')
        const snapshot = structuredClone({ ...definition, ...target, source: target.source })
        delete snapshot.additionalTargets
        const { hashes, ...progress } = cursor
        const run: AutomationRun = { id: randomUUID(), definitionId: id, batchId, retryOf: origin?.id,
          occurrenceKey, trigger, snapshot, cursor: progress, state: 'queued', startedAt,
          tasks: definition.tasks.map(task => ({ id: task.id, state: 'pending' })) }
        if (skippedReason || overlapping || cursor.attention) {
          run.state = 'skipped'; run.reason = skippedReason || (overlapping ? 'overlapping' : target.source === 'folder' ? 'folder_reset_required' : 'needs_attention: select a new baseline')
          run.finishedAt = startedAt; run.tasks.forEach(task => { task.state = 'skipped' })
          run.notified = true
        }
        if (hashes) fingerprints.set(run.id, hashes)
        batch.push(run)
      }
      if (!batch.length) throw new Error('No retryable targets in the current revision')
      await this.persistBatch(batch)
      this.ports.changed()
      for (const run of batch) {
        if (run.state !== 'queued') continue
        const controller = new AbortController(); this.controllers.set(run.id, controller)
        const flight = this.execute(run, controller, fingerprints.get(run.id)).catch(error => console.error('[automations] persistence failure', error))
        this.flights.set(run.id, flight); void flight.finally(() => this.flights.delete(run.id))
      }
      if (batch.every(run => run.finishedAt)) await this.trimHistory(id)
      return structuredClone(batch[0])
    })
  }
  async cancel(id: string): Promise<void> { this.controllers.get(id)?.abort(new Error('cancelled')) }
  async remove(id: string, revision: number): Promise<void> {
    const pending = await this.serial(async () => {
      const marker = this.deletionMarker(id)
      const currentRevision = this.definitions.get(id)?.revision ?? this.deleting.get(id)
      if (currentRevision === undefined) throw new Error('Automation not found')
      if (currentRevision !== revision) throw new Error('revision_conflict: reload the card')
      if (!this.deleting.has(id)) {
        const card = this.cards.get(this.definitions.get(id)?.cardId ?? '')
        if (card) await this.writeCard({ ...card, revision: card.revision + 1 })
        await atomicJson(marker, { revision, deletedAt: new Date(this.now()).toISOString() })
        this.deleting.set(id, revision); this.definitions.delete(id)
        for (const run of this.runs.values()) if (run.definitionId === id) this.controllers.get(run.id)?.abort(new Error('Automation deleted'))
        this.syncTimer(); this.ports.removed?.(id); this.ports.changed()
      }
      return [...this.runs.values()].filter(run => run.definitionId === id).flatMap(run => this.flights.get(run.id) ?? [])
    })
    // Cancellation finalizers use the writer lane too. Never wait for them while holding it.
    await Promise.allSettled(pending)
    await this.serial(async () => {
      await this.purge(id)
      for (const run of this.runs.values()) if (run.definitionId === id) this.runs.delete(run.id)
      this.cursors.delete(id); this.deleting.delete(id); this.ports.changed()
    })
  }
  async stop(): Promise<void> { this.stopping = true; this.syncTimer(); for (const controller of this.controllers.values()) controller.abort(new Error('Application stopping')); await Promise.allSettled(this.flights.values()); await this.lane }
  async tick(): Promise<void> {
    for (const definition of this.list()) {
      if (!definition.enabled || !definition.nextRunAt || Date.parse(definition.nextRunAt) > this.now()) continue
      const due = definition.nextRunAt
      try { await this.run(definition.id, due, 'scheduled', this.now() - Date.parse(due) > MISSED_GRACE_MS ? 'missed' : undefined) }
      catch (error) { if (error instanceof Error && error.message === 'Schedule changed') continue; throw error }
      await this.serial(async () => {
        const current = this.definitions.get(definition.id)
        if (!current || current.revision !== definition.revision || current.nextRunAt !== due) return
        // Keep interval schedules anchored to the due time; polling jitter must not stretch every minute into 90 seconds.
        const period = current.schedule === 'interval' ? current.intervalMinutes! * 60_000 : 0
        current.nextRunAt = period
          ? new Date(Date.parse(due) + (Math.floor((this.now() - Date.parse(due)) / period) + 1) * period).toISOString()
          : nextOccurrence(current, this.now())
        await atomicJson(this.path(current.id, 'definition.json'), current); this.syncTimer(); this.ports.changed()
      })
    }
  }
  private async commitCursor(run: AutomationRun): Promise<void> {
    if (!this.definitions.has(run.definitionId)) return
    const targets = this.targets(run.definitionId), definition = this.definitions.get(run.definitionId)!
    const target = targets.find(item => targetKey(item) === targetKey(run.snapshot))
    const cursor = target?.cursor
    if (cursor?.lastRunId === run.id) { run.cursorCommitted = !run.report!.incomplete; run.cursorApplied = true; await this.persistRun(run); return }
    if (!target || !cursor || definition.revision !== run.snapshot.revision || cursor.epoch !== run.cursor.epoch || cursor.commit !== run.cursor.commit) {
      run.reason = 'cursor_conflict: report saved; current baseline retained'; run.cursorApplied = true; await this.persistRun(run); return
    }
    const incomplete = run.report!.incomplete
    target.cursor = { ...cursor, lastRunId: run.id, commit: incomplete ? cursor.commit : run.report!.head,
      partialCount: incomplete ? cursor.partialCount + 1 : 0, attention: incomplete && cursor.partialCount + 1 >= 2 }
    if (!incomplete && run.report!.folder) target.cursor.hashes = applyChanges(cursor.hashes, run.report!.folder)
    const next = packCursors(targets)
    await atomicJson(this.path(run.definitionId, 'cursor.json'), next); this.cursors.set(run.definitionId, next)
    run.cursorCommitted = !incomplete; run.cursorApplied = true; await this.persistRun(run)
  }
  private async notify(run: AutomationRun): Promise<void> {
    if (!this.definitions.has(run.definitionId)) return
    // Claim one notification for the entire batch. Prefer opening the target needing attention.
    if (run.batchId) {
      const batch = [...this.runs.values()].filter(item => item.batchId === run.batchId)
      if (!batch.length || batch.some(item => !item.finishedAt || item.batchSummary)) return
      const unresolved = batch.filter(item => !['succeeded', 'skipped'].includes(item.state) || item.report?.incomplete)
      const skipped = batch.filter(item => item.state === 'skipped').length
      const representative = unresolved.find(item => item.state === 'failed') ?? unresolved[0] ?? batch.find(item => item.state === 'succeeded') ?? run
      representative.batchSummary = { total: batch.length, skipped, unresolved: unresolved.length, succeeded: batch.length - skipped - unresolved.length }
      run = representative
    }
    run.notified = true
    await this.persistRun(run)
    this.ports.completed?.(structuredClone(run))
  }
  private async acquire(signal: AbortSignal): Promise<void> {
    while (this.active >= 2) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => { signal.removeEventListener('abort', abort); resolve() }
        const abort = () => { this.waiters = this.waiters.filter(item => item !== wake); reject(signal.reason) }
        signal.addEventListener('abort', abort, { once: true }); this.waiters.push(wake)
        if (signal.aborted) abort()
      })
    }
    signal.throwIfAborted(); this.active++
  }
  private async execute(run: AutomationRun, controller: AbortController, hashes?: FolderCursor['hashes']): Promise<void> {
    const { signal } = controller
    let timeout: ReturnType<typeof setTimeout> | undefined
    let acquired = false
    try {
      await this.acquire(signal); acquired = true
      timeout = setTimeout(() => controller.abort(new Error('timeout')), RUN_TIMEOUT_MS)
      run.state = 'running'; await this.serial(() => this.persistRun(run)); this.ports.changed()
      if (isReminder(run.snapshot)) {
        signal.throwIfAborted()
        const current = this.definitions.get(run.definitionId)
        if (run.trigger === 'scheduled' && (!current?.enabled || current.revision !== run.snapshot.revision)) {
          run.state = 'skipped'; run.reason = 'Schedule changed'; run.tasks[0].state = 'skipped'; return
        }
        run.message = run.snapshot.tasks[0].message
        run.tasks[0].state = 'succeeded'; run.tasks[0].output = run.message
        run.state = 'succeeded'; return
      }
      const registered = await this.ports.resolveWorkspace(run.snapshot.workspaceId)
      const folder = run.snapshot.source === 'folder'
      if (!registered || registered.includes('://') || await (folder ? resolveFolder(registered) : resolveRepository(registered)) !== run.snapshot.root)
        throw new Error('Project identity changed')
      const scan = folder ? await folderRange(run.snapshot.root, { ...run.cursor, hashes }, signal) : undefined
      const input = scan?.preview ?? await range(run.snapshot.root, await resolveHead(run.snapshot.root, run.snapshot.branch), run.cursor.commit)
      run.head = input.head
      if (input.noChanges) {
        run.state = 'skipped'; run.reason = folder ? 'no_file_changes' : 'no_changes'
        run.tasks.forEach((task, index) => { task.state = index === 0 ? 'succeeded' : 'skipped' })
        return
      }
      const context = scan?.context ?? await reviewContext(input, signal), reviews = [], checks = []
      const outputs = new Map<string, unknown>()
      for (const [index, task] of run.snapshot.tasks.entries()) {
        signal.throwIfAborted(); const record = run.tasks[index]; record.state = 'running'
        await this.serial(() => this.persistRun(run)); this.ports.changed()
        // Existing pipelines start with 'git'. Both range steps adapt to the selected target.
        if (task.kind === 'snapshot' || task.kind === 'git') outputs.set(task.id, folder ? { files: input.files, remaining: input.folder?.remaining } : input)
        else if (task.kind === 'command') {
          if (folder) throw new Error('Git checks require a Git target')
          let output = '', passed = true
          try { output = await git(input.root, ['diff', '--no-ext-diff', '--no-textconv', '--check', input.base, input.head, '--'], signal) }
          catch (error) { const failure = error as { code?: number; stdout?: string }; if (failure.code !== 2) throw error; passed = false; output = failure.stdout ?? '' }
          const check = { taskId: task.id, command: 'git diff --check', output, passed }; checks.push(check); outputs.set(task.id, check)
        } else if (task.kind.startsWith('agent.')) {
          const review = reviewSchema.parse(await this.ports.review(task, run.snapshot, context, signal, outputs.get(task.input!)))
          validateReview(review, context); reviews.push(review); outputs.set(task.id, review)
        } else {
          run.report = completeReport(reviews, context, checks); outputs.set(task.id, run.report)
        }
        record.state = 'succeeded'; record.output = JSON.stringify(outputs.get(task.id)); await this.serial(() => this.persistRun(run))
      }
      signal.throwIfAborted()
      await this.serial(async () => {
        signal.throwIfAborted()
        // Full report is durable before cursor updates or notification.
        await this.persistRun(run)
        await this.commitCursor(run)
        run.state = this.cursorFor(run)?.attention ? 'needs_attention' : 'succeeded'
      })
    } catch (error) {
      const reportReady = Boolean(run.report && run.tasks.every(task => task.state === 'succeeded'))
      run.state = signal.aborted ? 'cancelled' : reportReady ? 'succeeded' : 'failed'
      run.reason = `${reportReady && !signal.aborted ? 'Report complete; cursor finalization needs recovery: ' : ''}${error instanceof Error ? error.message : String(error)}`
      if (/baseline_conflict|MODEL_UNAVAILABLE|login|auth|CAPABILITY_UNAVAILABLE/i.test(run.reason)) run.state = 'needs_attention'
      const task = run.tasks.find(task => task.state === 'running'); if (task) task.state = 'failed'
    } finally {
      clearTimeout(timeout); run.finishedAt = new Date(this.now()).toISOString()
      try {
        await this.serial(async () => {
          await this.persistRun(run)
          await this.trimHistory(run.definitionId)
        })
        this.ports.changed(); await this.serial(() => this.notify(run))
      } finally { this.controllers.delete(run.id); if (acquired) { this.active--; this.waiters.shift()?.() } }
    }
  }
}
