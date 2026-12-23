import { createHash, randomUUID } from 'node:crypto'
import { readObservationRevocationBarrier } from './observation-revocation-barrier'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { appendFile, mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import type {
  AuditAction,
  CaptureObservationInput,
  MemoryScope,
  MemorySpeaker,
  Observation,
  ObservationArchiveResult,
  ObservationCompactResult,
  ObservationPruneQuery,
  ObservationPruneResult,
  ObservationQuery,
  RetentionStats,
} from '../../shared/knowledge'
import { BLOB_CONTENT_THRESHOLD, CONTENT_PREVIEW_CHARS, knowledgeRootPath } from './constants'
import { knowledgeContractService } from './contract-service'
import { classifyRetention, isAutoPrunable } from './retention-classifier'
import { knowledgeAuditService } from './audit-service'
import { isMemoryScope, isSourceEvidence } from './memory-evidence'
import { matchesForgettingQuery } from './search/tokenizer'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

const ACTIVE_OBSERVATIONS_DIR = 'observations/active'
const ARCHIVE_OBSERVATIONS_DIR = 'observations/archive'
const BLOBS_DIR = 'blobs'
const DEFAULT_LIMIT = 50
// Phase 3 (§8): raised from 200 — recall pages per workspace (500 each) and
// direct list callers can address a busy workspace without silent truncation.
const MAX_LIMIT = 500
// Phase 5: shard age thresholds (30-day months for simple arithmetic).
const MS_PER_MONTH = 30 * 24 * 60 * 60 * 1000
const DEFAULT_ARCHIVE_AGE_MONTHS = 3
const DEFAULT_COMPACT_AGE_MONTHS = 6

function normalizeWorkspaceId(workspacePath: string, workspaceId?: string): string {
  const trimmed = workspaceId?.trim()
  if (trimmed) return trimmed
  return basename(resolve(workspacePath)) || 'workspace'
}

function normalizeWorkspaceName(workspacePath: string, workspaceName?: string): string {
  const trimmed = workspaceName?.trim()
  if (trimmed) return trimmed
  return basename(resolve(workspacePath)) || 'workspace'
}

function normalizeOptionalText(value?: string): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

function normalizeList(values?: string[]): string[] {
  if (!values?.length) return []

  const seen = new Set<string>()
  const normalized: string[] = []

  for (const value of values) {
    const item = value.trim()
    if (!item) continue
    if (seen.has(item)) continue
    seen.add(item)
    normalized.push(item)
  }

  return normalized
}

function clampLimit(limit?: number): number {
  if (!Number.isFinite(limit)) return DEFAULT_LIMIT
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(limit as number)))
}

function parseTime(value?: string): number | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** §3.1 exact-dedupe key: sha256(workspaceId + type + contentHash). */
export function observationDedupeKey(input: {
  workspaceId: string
  type: string
  contentHash?: string
  content?: string
  scope?: MemoryScope
  source?: string
  speaker?: string
  sessionId?: string
  sourceEventId?: string
  memoryIntent?: Observation['memoryIntent']
}): string {
  if (input.source !== undefined || input.sourceEventId !== undefined) {
    return createHash('sha256').update(JSON.stringify([
      input.scope, input.workspaceId, input.type, input.source, input.speaker, input.sessionId,
      ...(input.memoryIntent ? [input.memoryIntent] : []),
      input.sourceEventId ? ['event', input.sourceEventId] : ['content', input.contentHash ?? input.content],
    ])).digest('hex')
  }
  const contentHash = input.contentHash
    ?? createHash('sha256').update(input.content ?? '', 'utf8').digest('hex')
  return createHash('sha256')
    .update(`${input.workspaceId}\0${input.type}\0${contentHash}`, 'utf8')
    .digest('hex')
}

// §3.1 capture-time dedupe: in-memory LRU of recent keys (best effort, lost on
// restart) + same-shard scan inside the write queue.
const DEDUPE_LRU_LIMIT = 500
const dedupeCache = new Map<string, Observation>()

function rememberDedupe(key: string, observation: Observation): void {
  dedupeCache.delete(key)
  dedupeCache.set(key, observation)
  while (dedupeCache.size > DEDUPE_LRU_LIMIT) {
    const oldest = dedupeCache.keys().next()
    if (oldest.done) break
    dedupeCache.delete(oldest.value)
  }
}

/** Test hook: clears the in-memory dedupe LRU and schema-violation report set. */
export function resetObservationServiceEphemeralState(): void {
  dedupeCache.clear()
  reportedObservationViolations.clear()
}

const HEX64_RE = /^[0-9a-f]{64}$/
const KNOWN_SOURCES: ReadonlySet<string> = new Set([
  'agent-stream', 'blueprint-maintenance', 'checkpoint', 'git-analyzer', 'janus-chat', 'manual', 'tool', 'system',
])
const KNOWN_OBSERVATION_TYPES: ReadonlySet<string> = new Set([
  'conversation-turn', 'tool-call', 'tool-result', 'checkpoint-event',
  'git-event', 'analysis-result', 'user-note', 'system-event',
])
const KNOWN_RETENTION: ReadonlySet<string> = new Set(['noise', 'operational', 'evidence', 'derived'])
const KNOWN_COMPACTION: ReadonlySet<string> = new Set(['active', 'compacted', 'summarized'])

function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/**
 * Phase 1 convergence: strict schema check. Records missing a required field
 * (or carrying an unknown enum) are schema errors, not silently defaulted.
 * Returns the reason, or null when the record is valid.
 */
function describeObservationViolation(value: unknown): string | null {
  if (!isStringRecord(value)) return 'malformed-json'
  const missing: string[] = []
  for (const key of [
    'id', 'workspaceId', 'workspaceName', 'workspacePath', 'source', 'type',
    'actor', 'createdAt', 'retentionClass', 'contentHash',
    'dedupeKey', 'contentLength', 'compactionStatus',
  ]) {
    if (value[key] === undefined || value[key] === null || value[key] === '') missing.push(key)
  }
  // 'content' must be present but may be an empty string: capture trims
  // whitespace-only input (e.g. empty system-events classified as noise), and
  // records the system itself wrote must remain readable.
  if (typeof value.content !== 'string') missing.push('content')
  if (missing.length > 0) return `missing-fields:${missing.join(',')}`
  if (!KNOWN_SOURCES.has(value.source as string)) return `unknown-source:${String(value.source)}`
  if (!KNOWN_OBSERVATION_TYPES.has(value.type as string)) return `unknown-type:${String(value.type)}`
  if (!KNOWN_RETENTION.has(value.retentionClass as string)) {
    return `unknown-retention:${String(value.retentionClass)}`
  }
  if (typeof value.contentHash !== 'string' || !HEX64_RE.test(value.contentHash)) return 'invalid-content-hash'
  if (typeof value.dedupeKey !== 'string' || !HEX64_RE.test(value.dedupeKey)) return 'invalid-dedupe-key'
  if (typeof value.contentLength !== 'number' || !Number.isFinite(value.contentLength)) {
    return 'invalid-content-length'
  }
  if (!KNOWN_COMPACTION.has(value.compactionStatus as string)) {
    return `unknown-compaction:${String(value.compactionStatus)}`
  }
  if (!isStringArray(value.fileRefs)) return 'invalid-file-refs'
  if (!isStringArray(value.tags)) return 'invalid-tags'
  if (value.scope !== undefined && !isMemoryScope(value.scope)) return 'invalid-scope'
  if (value.sourceEvidence !== undefined && (!isSourceEvidence(value.sourceEvidence)
    || value.sourceEvidence.observationId !== value.id)) return 'invalid-source-evidence'
  if (value.memoryIntent !== undefined && value.memoryIntent !== 'remember' && value.memoryIntent !== 'episode') return 'invalid-memory-intent'
  if (value.memoryIntent !== undefined && value.scope !== 'user') return 'invalid-intent-scope'
  if (value.memoryIntent === 'episode' && (typeof value.expiresAt !== 'string'
    || !Number.isFinite(Date.parse(value.expiresAt))
    || (value.episodeStatus !== 'active' && value.episodeStatus !== 'expired'))) return 'invalid-episode'
  if (value.relatedObservationIds !== undefined && !isStringArray(value.relatedObservationIds)) return 'invalid-related-observations'
  return null
}

export interface ObservationViolation {
  key: string
  reason: string
}

function shortLineHash(line: string): string {
  return createHash('sha256').update(line, 'utf8').digest('hex').slice(0, 16)
}

function inspectObservationLine(line: string): { observation: Observation } | { violation: ObservationViolation } | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { violation: { key: `line:${shortLineHash(trimmed)}`, reason: 'malformed-json' } }
  }
  const reason = describeObservationViolation(parsed)
  if (reason !== null) {
    const id = isStringRecord(parsed) && typeof parsed.id === 'string' && parsed.id
      ? parsed.id
      : `line:${shortLineHash(trimmed)}`
    return { violation: { key: `observation:${id}:${reason}`, reason } }
  }
  return { observation: parsed as Observation }
}

const SCHEMA_VIOLATION_REPORT_LIMIT = 2000
const reportedObservationViolations = new Set<string>()

function reportObservationSchemaViolations(violations: ObservationViolation[]): void {
  const fresh = violations.filter((violation) => !reportedObservationViolations.has(violation.key))
  if (fresh.length === 0) return
  for (const violation of fresh) {
    if (reportedObservationViolations.size >= SCHEMA_VIOLATION_REPORT_LIMIT) break
    reportedObservationViolations.add(violation.key)
  }
  const samples = fresh.slice(0, 5).map((violation) => `${violation.key} (${violation.reason})`)
  void knowledgeAuditService.record({
    action: 'schema_violation',
    targetType: 'observation',
    targetId: 'ledger',
    before: null,
    after: {
      violationCount: fresh.length,
      samples,
    },
    provenance: {
      workspaceId: 'global',
      workspaceName: 'global',
      workspacePath: '',
      source: 'system',
      sourceObservationIds: [],
      fileRefs: [],
      actor: 'knowledge-schema-guard',
      createdAt: new Date().toISOString(),
    },
  }).catch((error: unknown) => {
    console.error(`[knowledge] schema_violation audit failed: ${error instanceof Error ? error.message : String(error)}`)
  })
}

function shardRelativePath(createdAtIso: string): string {
  const instant = Date.parse(createdAtIso)
  const date = Number.isFinite(instant) ? new Date(instant) : new Date()
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${ACTIVE_OBSERVATIONS_DIR}/${year}-${month}.jsonl`
}

interface ResolvedObservationFilters {
  workspaceId?: string
  workspaceName?: string
  workspacePath?: string
  source?: ObservationQuery['source']
  type?: ObservationQuery['type']
  olderThanMs?: number
  retentionClass?: ObservationPruneQuery['retentionClass']
}

function resolveFilters(query: ObservationQuery | ObservationPruneQuery): ResolvedObservationFilters {
  const workspaceId = normalizeOptionalText(query.workspaceId)
  const workspaceName = normalizeOptionalText(query.workspaceName)
  const workspacePath = normalizeOptionalText(query.workspacePath)
  const hasWorkspaceFilter = Boolean(workspaceId || workspaceName || workspacePath)
  const scope = query.scope ?? (hasWorkspaceFilter ? 'workspace' : 'global')

  if (scope === 'workspace' && !hasWorkspaceFilter) {
    throw new Error('Workspace query requires workspaceId, workspaceName, or workspacePath')
  }

  return {
    workspaceId,
    workspaceName,
    workspacePath,
    source: query.source,
    type: query.type,
    olderThanMs: parseTime((query as ObservationPruneQuery).olderThan),
    retentionClass: (query as ObservationPruneQuery).retentionClass,
  }
}

function matchesFilters(observation: Observation, filters: ResolvedObservationFilters): boolean {
  if (filters.workspaceId && observation.workspaceId !== filters.workspaceId) return false
  if (filters.workspaceName && observation.workspaceName !== filters.workspaceName) return false
  if (filters.workspacePath && observation.workspacePath !== filters.workspacePath) return false
  if (filters.source && observation.source !== filters.source) return false
  if (filters.type && observation.type !== filters.type) return false
  if (filters.retentionClass && observation.retentionClass !== filters.retentionClass) return false
  if (filters.olderThanMs !== undefined && Date.parse(observation.createdAt) >= filters.olderThanMs) {
    return false
  }
  return true
}

interface ShardFile {
  relativePath: string
  lines: string[]
}

async function readShardFile(relativePath: string, strict = false): Promise<ShardFile | null> {
  const absolutePath = join(knowledgeRootPath(), relativePath)
  let content: string
  try {
    content = await readFile(absolutePath, 'utf8')
  } catch (error) {
    if (strict) throw error
    return null
  }
  const lines = content.split('\n').filter((line) => line.trim())
  return { relativePath, lines }
}

async function readArchiveShardFile(relativePath: string, strict = false): Promise<ShardFile | null> {
  const absolutePath = join(knowledgeRootPath(), relativePath)
  let compressed: Buffer
  try {
    compressed = await readFile(absolutePath)
  } catch (error) {
    if (strict) throw error
    return null
  }
  const decompressed = await gunzipAsync(compressed)
  const content = decompressed.toString('utf8')
  const lines = content.split('\n').filter((line) => line.trim())
  return { relativePath, lines }
}

async function listObservationShardFiles(strict = false): Promise<ShardFile[]> {
  const root = knowledgeRootPath()
  const activeDir = join(root, ACTIVE_OBSERVATIONS_DIR)
  let activeEntries: string[] = []
  try {
    activeEntries = await readdir(activeDir)
  } catch (error) {
    if (strict && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    activeEntries = []
  }
  const shardPaths = activeEntries
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => `${ACTIVE_OBSERVATIONS_DIR}/${name}`)

  const shards: ShardFile[] = []
  for (const relativePath of shardPaths) {
    const shard = await readShardFile(relativePath, strict)
    if (shard && shard.lines.length > 0) shards.push(shard)
  }

  // Phase 5: archived (.gz) shards remain queryable — gunzip and aggregate them.
  const archiveDir = join(root, ARCHIVE_OBSERVATIONS_DIR)
  let archiveEntries: string[] = []
  try {
    archiveEntries = await readdir(archiveDir)
  } catch (error) {
    if (strict && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    archiveEntries = []
  }
  for (const name of archiveEntries) {
    if (!name.endsWith('.jsonl.gz')) continue
    const relativePath = `${ARCHIVE_OBSERVATIONS_DIR}/${name}`
    const shard = await readArchiveShardFile(relativePath, strict)
    if (shard && shard.lines.length > 0) shards.push(shard)
  }

  return shards
}

/** Parses a `YYYY-MM.jsonl` shard filename into its UTC month-start instant. */
function shardMonthToMs(shardName: string): number | null {
  const match = /^(\d{4})-(\d{2})\.jsonl(\.gz)?$/.exec(shardName)
  if (!match) return null
  const year = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10)
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null
  return Date.UTC(year, month - 1, 1)
}

function parseShardLines(shard: ShardFile): Array<{ line: string; observation: Observation | null; violation?: ObservationViolation }> {
  return shard.lines.map((line) => {
    const inspected = inspectObservationLine(line)
    if (!inspected) return { line, observation: null }
    if ('violation' in inspected) return { line, observation: null, violation: inspected.violation }
    return { line, observation: inspected.observation }
  })
}

/** Scans one active shard for a previously captured record with the same dedupe key. */
async function findObservationByDedupeKey(shardPath: string, dedupeKey: string): Promise<Observation | null> {
  const shard = await readShardFile(shardPath)
  if (!shard) return null
  for (const line of shard.lines) {
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (!isStringRecord(parsed) || parsed.dedupeKey !== dedupeKey) continue
    const inspected = inspectObservationLine(line)
    if (inspected && 'observation' in inspected) return inspected.observation
  }
  return null
}

async function writeShardIfChanged(relativePath: string, lines: string[]): Promise<void> {
  const absolutePath = join(knowledgeRootPath(), relativePath)
  const newContent = lines.length ? `${lines.join('\n')}\n` : ''
  // temp+rename 原子写：退出期中断不会截断 NDJSON
  await writeFileAtomic(absolutePath, newContent)
}

async function blobExists(relativePath: string): Promise<boolean> {
  try {
    await stat(join(knowledgeRootPath(), relativePath))
    return true
  } catch {
    return false
  }
}

/** Main-process context; never accept this object from IPC or model payloads. */
export interface ObservationCaptureContext {
  speaker: MemorySpeaker
  sourceEventId?: string
  scope?: MemoryScope
  memoryIntent?: Observation['memoryIntent']
  episodeTtlDays?: number
  createdAt?: string
  relatedObservationIds?: string[]
}

export class KnowledgeObservationService {
  withSourceMutation<T>(operation: () => Promise<T>): Promise<T> { return this.writeQueue.run(operation) }
  private captureAllowed?: (input: CaptureObservationInput, context?: ObservationCaptureContext) => Promise<boolean>
  configureCapturePolicy(policy: NonNullable<KnowledgeObservationService['captureAllowed']>): void { this.captureAllowed = policy }
  private async assertCaptureAllowed(input: CaptureObservationInput, context?: ObservationCaptureContext): Promise<void> {
    if (this.captureAllowed && !await this.captureAllowed(input, context)) throw new Error('memory-capture-disabled')
  }
  /** 串行化 shard 追加与重写：防止 prune/archive 整文件重写吞掉并发 capture 的追加 */
  private readonly writeQueue = new SerialQueue()

  async capture(input: CaptureObservationInput, context?: ObservationCaptureContext): Promise<Observation> {
    await this.assertCaptureAllowed(input, context)
    const workspacePath = input.workspacePath.trim()
    if (!workspacePath) {
      throw new Error('Workspace path is required as observation provenance')
    }

    await knowledgeContractService.bootstrapWorkspace(workspacePath)

    const fullContent = input.content.trim()
    const classification = classifyRetention({
      source: input.source,
      type: input.type,
      content: fullContent,
      fileRefs: input.fileRefs,
      tags: input.tags,
    })

    const createdAt = context?.createdAt ?? new Date().toISOString()
    if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Invalid observation timestamp')
    const workspaceId = normalizeWorkspaceId(workspacePath, input.workspaceId)
    const scope: MemoryScope = context?.scope ?? (workspaceId === 'user' ? 'user' : 'project')
    if (!isMemoryScope(scope) || ((workspaceId === 'user') !== (scope === 'user'))) {
      throw new Error('Memory scope must match the host workspace identity')
    }
    if (context?.memoryIntent && scope !== 'user') throw new Error('Personal write intent requires user scope')
    const id = randomUUID()
    const speaker = context?.speaker ?? 'unknown'
    const sourceEventId = normalizeOptionalText(context?.sourceEventId)
    const sessionId = normalizeOptionalText(input.sessionId)
    // Content is not occurrence identity: separate turns can repeat a preference.
    const dedupeKey = observationDedupeKey({
      workspaceId,
      type: input.type,
      contentHash: classification.contentHash,
      scope,
      source: input.source,
      speaker: context?.speaker ?? input.actor ?? 'unknown',
      sessionId,
      sourceEventId,
      memoryIntent: context?.memoryIntent,
    })
    const cacheKey = `${knowledgeRootPath()}\0${dedupeKey}`
    const cached = dedupeCache.get(cacheKey)
    if (cached) return cached
    const baseObservation: Observation = {
      id,
      scope,
      ...(context?.memoryIntent ? { memoryIntent: context.memoryIntent } : {}),
      ...(context?.memoryIntent === 'episode' ? {
        expiresAt: new Date(Date.parse(createdAt) + Math.max(30, Math.min(90, context.episodeTtlDays ?? 60)) * 86400000).toISOString(),
        episodeStatus: 'active' as const,
        relatedObservationIds: context.relatedObservationIds ?? [],
      } : {}),
      sourceEvidence: {
        contentHash: classification.contentHash,
        observationId: id,
        workspaceId,
        scope,
        source: input.source,
        createdAt,
        sourceEventId,
        sessionId,
        speaker,
        authority: speaker === 'user' ? 'user-stated' : speaker === 'assistant' ? 'model-generated'
          : speaker === 'tool' ? 'tool-observed' : 'unverified',
        excerpt: fullContent.slice(0, 280),
      },
      workspaceId,
      workspaceName: normalizeWorkspaceName(workspacePath, input.workspaceName),
      workspacePath,
      source: input.source,
      type: input.type,
      content: fullContent,
      summary: input.summary?.trim() || undefined,
      fileRefs: normalizeList(input.fileRefs),
      tags: normalizeList(input.tags),
      visibility: input.visibility ?? 'global',
      actor: input.actor?.trim() || 'system',
      createdAt,
      correlationId: input.correlationId?.trim() || undefined,
      sessionId: normalizeOptionalText(input.sessionId),
      agentId: normalizeOptionalText(input.agentId),
      metadata: input.metadata,
      retentionClass: classification.retentionClass,
      retentionReason: classification.retentionReason,
      contentHash: classification.contentHash,
      dedupeKey,
      contentLength: classification.contentLength,
      originalLength: classification.contentLength,
      truncated: false,
      compactionStatus: 'active',
    }

    const observation = await this.applyBlobCompression(baseObservation, fullContent)

    const shardPath = shardRelativePath(createdAt)
    const filePath = join(knowledgeRootPath(), shardPath)
    // Dedupe check and append share the write queue: concurrent captures of the
    // same content cannot both pass the check before either appends.
    const duplicate = await this.writeQueue.run(async () => {
      await this.assertCaptureAllowed(input, context)
      // An event retry may arrive after restart or a monthly shard rollover.
      const existing = sourceEventId
        ? (await listObservationShardFiles()).flatMap((shard) => parseShardLines(shard))
          .find((entry) => entry.observation?.dedupeKey === dedupeKey)?.observation
        : await findObservationByDedupeKey(shardPath, dedupeKey)
      if (existing) return existing
      await mkdir(join(filePath, '..'), { recursive: true })
      await appendFile(filePath, `${JSON.stringify(observation)}\n`, 'utf8')
      return null
    })
    if (duplicate) {
      rememberDedupe(cacheKey, duplicate)
      return duplicate
    }
    rememberDedupe(cacheKey, observation)

    if (observation.memoryIntent) {
      await knowledgeAuditService.record({
        action: observation.memoryIntent === 'episode' ? 'user_episode_captured' : 'capture',
        targetType: 'observation', targetId: observation.id, before: null,
        after: { memoryIntent: observation.memoryIntent, expiresAt: observation.expiresAt ?? null },
        provenance: {
          workspaceId, workspaceName: observation.workspaceName, workspacePath, source: observation.source,
          sourceObservationIds: [observation.id], sourceEvidence: [observation.sourceEvidence!], fileRefs: [],
          actor: observation.actor, createdAt,
        },
      }).catch((error: unknown) => {
        console.error(`[knowledge] capture audit failed: ${error instanceof Error ? error.message : String(error)}`)
      })
    }

    // Phase 1: notify the processing queue (debounced, never blocks capture).
    // Dynamic import: processing-queue statically depends on this service.
    void import('./processing-queue').then(({ knowledgeProcessingQueue }) => {
      knowledgeProcessingQueue.schedule(observation.workspaceId)
    }).catch((error: unknown) => {
      console.error(`[knowledge] queue schedule failed: ${error instanceof Error ? error.message : String(error)}`)
    })

    return observation
  }

  private async applyBlobCompression(
    observation: Observation,
    fullContent: string,
  ): Promise<Observation> {
    if (observation.contentLength <= BLOB_CONTENT_THRESHOLD) {
      return observation
    }

    const hash = observation.contentHash
    const blobRelativePath = `${BLOBS_DIR}/${hash}.txt.gz`
    const blobAbsolutePath = join(knowledgeRootPath(), blobRelativePath)

    if (!(await blobExists(blobRelativePath))) {
      const compressed = await gzipAsync(Buffer.from(fullContent, 'utf8'))
      await mkdir(join(blobAbsolutePath, '..'), { recursive: true })
      await writeFile(blobAbsolutePath, compressed)
    }

    const preview = fullContent.slice(0, CONTENT_PREVIEW_CHARS)
    return {
      ...observation,
      content: preview,
      contentPreview: preview,
      blobRef: blobRelativePath,
      originalLength: observation.contentLength,
      truncated: true,
    }
  }

  async resolveContent(observation: Observation): Promise<string> {
    if (!observation.blobRef) return observation.content
    const absolutePath = join(knowledgeRootPath(), observation.blobRef)
    const compressed = await readFile(absolutePath)
    const decompressed = await gunzipAsync(compressed)
    return decompressed.toString('utf8')
  }

  /** Episode lifecycle uses the same ledger lock as capture and retention. */
  async expireEpisodes(options: { nowMs: number; confirm: boolean; query?: string }): Promise<{ expiredIds: string[]; kept: number }> {
    return this.writeQueue.run(async () => {
      const expiredIds: string[] = []
      let kept = 0
      for (const shard of await listObservationShardFiles()) {
        const changed: Observation[] = []
        const lines: string[] = []
        for (const entry of parseShardLines(shard)) {
          const observation = entry.observation
          if (!observation || observation.memoryIntent !== 'episode' || observation.scope !== 'user') {
            lines.push(entry.line)
            continue
          }
          const matches = options.query
            ? matchesForgettingQuery(options.query, `${await this.resolveContent(observation)}\n${observation.tags.join(' ')}`)
            : Date.parse(observation.expiresAt!) <= options.nowMs
          if (observation.episodeStatus !== 'active' || !matches) {
            kept++
            lines.push(entry.line)
            continue
          }
          expiredIds.push(observation.id)
          changed.push(observation)
          lines.push(JSON.stringify({ ...observation, episodeStatus: 'expired' }))
        }
        if (!options.confirm || changed.length === 0) continue
        const content = lines.length ? `${lines.join('\n')}\n` : ''
        const path = join(knowledgeRootPath(), shard.relativePath)
        await writeFileAtomic(path, shard.relativePath.endsWith('.gz') ? await gzipAsync(Buffer.from(content)) : content)
        dedupeCache.clear()
        for (const observation of changed) {
          await knowledgeAuditService.record({
            action: 'user_episode_harvested', targetType: 'observation', targetId: observation.id,
            before: { status: 'active' }, after: { status: 'expired', reason: options.query ? 'forget' : 'ttl' },
            provenance: {
              workspaceId: 'user', workspaceName: 'user', workspacePath: 'user', source: 'system',
              sourceObservationIds: [observation.id], fileRefs: [], actor: 'user-memory-harvest',
              createdAt: new Date(options.nowMs).toISOString(),
            },
          })
        }
      }
      return { expiredIds, kept }
    })
  }

  async list(query: ObservationQuery): Promise<Observation[]> {
    const filters = resolveFilters(query)
    await knowledgeContractService.bootstrapWorkspace(filters.workspacePath)

    const shards = await listObservationShardFiles()
    const observations: Observation[] = []
    const violations: ObservationViolation[] = []
    for (const shard of shards) {
      for (const entry of parseShardLines(shard)) {
        if (entry.violation) violations.push(entry.violation)
        if (entry.observation && matchesFilters(entry.observation, filters)) {
          observations.push(entry.observation)
        }
      }
    }
    reportObservationSchemaViolations(violations)

    // Stable sort preserves reverse append order for captures in the same millisecond.
    observations.reverse().sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    const revocations = await readObservationRevocationBarrier()
    return observations.slice(0, clampLimit(query.limit)).map(source => revocations.observation(source))
  }

  /** Phase 0 diagnostics: every parseable observation across all shards, unsorted and uncapped. */
  async listAll(strict = false): Promise<Observation[]> {
    const shards = await listObservationShardFiles(strict)
    const observations: Observation[] = []
    const violations: ObservationViolation[] = []
    for (const shard of shards) {
      for (const entry of parseShardLines(shard)) {
        if (entry.violation) violations.push(entry.violation)
        if (entry.observation) observations.push(entry.observation)
      }
    }
    if (strict && violations.length) throw new Error('Invalid observation source journal')
    reportObservationSchemaViolations(violations)
    const revocations = await readObservationRevocationBarrier()
    return observations.map(source => revocations.observation(source))
  }

  async prune(query: ObservationPruneQuery): Promise<ObservationPruneResult> {
    const filters = resolveFilters(query)
    if (
      !filters.olderThanMs &&
      !filters.workspaceId &&
      !filters.workspaceName &&
      !filters.workspacePath &&
      !filters.source &&
      !filters.type &&
      !filters.retentionClass
    ) {
      throw new Error('Observation prune requires at least one filter')
    }

    await knowledgeContractService.bootstrapWorkspace(filters.workspacePath)

    // 读取与重写同队列执行，避免基于陈旧快照重写吞掉并发追加
    return this.writeQueue.run(async () => {
      const shards = await listObservationShardFiles()
      let matched = 0
      let keptTotal = 0
      const rewrites: Array<{ relativePath: string; lines: string[] }> = []
      const removed: Observation[] = []

      for (const shard of shards) {
        const entries = parseShardLines(shard)
        let shardMatched = 0
        const keptLines: string[] = []
        for (const entry of entries) {
          if (entry.observation && matchesFilters(entry.observation, filters)) {
            shardMatched++
            removed.push(entry.observation)
          } else {
            keptLines.push(entry.line)
          }
        }
        matched += shardMatched
        keptTotal += keptLines.length

        if (query.confirm === true && shardMatched > 0) {
          rewrites.push({ relativePath: shard.relativePath, lines: keptLines })
        }
      }

      if (query.confirm === true) {
        for (const rewrite of rewrites) {
          await writeShardIfChanged(rewrite.relativePath, rewrite.lines)
        }
        if (removed.length > 0) {
          await this.auditRemovals(removed, 'observation_pruned', 'knowledge-service')
        }
      }

      return {
        dryRun: query.confirm !== true,
        matched,
        removed: query.confirm === true ? matched : 0,
        kept: keptTotal,
      }
    })
  }

  async autoPrune(nowMs: number = Date.now()): Promise<ObservationPruneResult> {
    await knowledgeContractService.bootstrapWorkspace(undefined)

    return this.writeQueue.run(async () => {
      const shards = await listObservationShardFiles()
      let matched = 0
      let keptTotal = 0
      const rewrites: Array<{ relativePath: string; lines: string[] }> = []
      const removed: Observation[] = []

      for (const shard of shards) {
        const entries = parseShardLines(shard)
        let shardMatched = 0
        const keptLines: string[] = []
        for (const entry of entries) {
          if (entry.observation && isAutoPrunable(entry.observation, nowMs)) {
            shardMatched++
            removed.push(entry.observation)
          } else {
            keptLines.push(entry.line)
          }
        }
        matched += shardMatched
        keptTotal += keptLines.length

        if (shardMatched > 0) {
          rewrites.push({ relativePath: shard.relativePath, lines: keptLines })
        }
      }

      for (const rewrite of rewrites) {
        await writeShardIfChanged(rewrite.relativePath, rewrite.lines)
      }

      if (removed.length > 0) {
        await this.auditRemovals(removed, 'observation_auto_pruned', 'knowledge-auto-prune')
      }

      return {
        dryRun: false,
        matched,
        removed: matched,
        kept: keptTotal,
      }
    })
  }

  async stats(): Promise<RetentionStats> {
    const shards = await listObservationShardFiles()
    const counts: RetentionStats = { noise: 0, operational: 0, evidence: 0, derived: 0, total: 0 }
    for (const shard of shards) {
      for (const entry of parseShardLines(shard)) {
        if (!entry.observation) continue
        counts.total++
        const cls = entry.observation.retentionClass ?? 'evidence'
        if (cls === 'noise') counts.noise++
        else if (cls === 'operational') counts.operational++
        else if (cls === 'derived') counts.derived++
        else counts.evidence++
      }
    }
    return counts
  }

  /**
   * Phase 5: Moves active monthly shards older than `olderThanMonths` into
   * gzipped `observations/archive/YYYY-MM.jsonl.gz` files. Archived records
   * remain queryable — `listObservationShardFiles` gunzips and aggregates them.
   * Dry-run (default) reports candidates without touching the filesystem.
   */
  async archiveOldShards(options: {
    olderThanMonths?: number
    confirm?: boolean
    nowMs?: number
  } = {}): Promise<ObservationArchiveResult> {
    const olderThanMonths = options.olderThanMonths ?? DEFAULT_ARCHIVE_AGE_MONTHS
    const nowMs = options.nowMs ?? Date.now()
    const confirm = options.confirm === true

    await knowledgeContractService.bootstrapWorkspace(undefined)

    // 归档读-压缩-删除全程持队列：防止 capture 在读取与 unlink 之间追加导致记录丢失
    return this.writeQueue.run(async () => {
      const root = knowledgeRootPath()
      const activeDir = join(root, ACTIVE_OBSERVATIONS_DIR)
      let activeEntries: string[] = []
      try {
        activeEntries = await readdir(activeDir)
      } catch {
        activeEntries = []
      }

      const candidates: Array<{ shardName: string; relativePath: string; recordCount: number }> = []
      for (const name of activeEntries) {
        if (!name.endsWith('.jsonl')) continue
        const shardMonthMs = shardMonthToMs(name)
        if (shardMonthMs === null) continue
        if (nowMs - shardMonthMs < olderThanMonths * MS_PER_MONTH) continue

        const shard = await readShardFile(`${ACTIVE_OBSERVATIONS_DIR}/${name}`)
        const recordCount = shard ? shard.lines.length : 0
        candidates.push({
          shardName: name,
          relativePath: `${ACTIVE_OBSERVATIONS_DIR}/${name}`,
          recordCount,
        })
      }

      const archivedShards: ObservationArchiveResult['archivedShards'] = []
      let totalRecords = 0

      if (!confirm) {
        for (const candidate of candidates) {
          const archivedTo = `${ARCHIVE_OBSERVATIONS_DIR}/${candidate.shardName}.gz`
          archivedShards.push({
            shard: candidate.shardName,
            recordCount: candidate.recordCount,
            archivedTo,
          })
          totalRecords += candidate.recordCount
        }
        return { archivedShards, totalRecords }
      }

      for (const candidate of candidates) {
        const activeAbsolutePath = join(root, candidate.relativePath)
        const archiveRelativePath = `${ARCHIVE_OBSERVATIONS_DIR}/${candidate.shardName}.gz`
        const archiveAbsolutePath = join(root, archiveRelativePath)

        const rawContent = await readFile(activeAbsolutePath, 'utf8')
        const originalLineCount = rawContent.split('\n').filter((line) => line.trim()).length

        const compressed = await gzipAsync(Buffer.from(rawContent, 'utf8'))
        await mkdir(join(archiveAbsolutePath, '..'), { recursive: true })
        await writeFile(archiveAbsolutePath, compressed)

        // Verification: re-read the .gz, gunzip, confirm line count matches.
        const reread = await readFile(archiveAbsolutePath)
        const redecompressed = (await gunzipAsync(reread)).toString('utf8')
        const verifiedLineCount = redecompressed.split('\n').filter((line) => line.trim()).length
        if (verifiedLineCount !== originalLineCount) {
          throw new Error(
            `Archive verification failed for ${candidate.shardName}: expected ${originalLineCount} lines, got ${verifiedLineCount}`,
          )
        }

        await unlink(activeAbsolutePath)

        archivedShards.push({
          shard: candidate.shardName,
          recordCount: originalLineCount,
          archivedTo: archiveRelativePath,
        })
        totalRecords += originalLineCount

        await knowledgeAuditService.record({
          action: 'observation_archived',
          targetType: 'observation',
          targetId: candidate.shardName,
          before: {
            shard: candidate.shardName,
            recordCount: originalLineCount,
            activePath: candidate.relativePath,
          },
          after: { archivedTo: archiveRelativePath },
          provenance: {
            workspaceId: 'global',
            workspaceName: 'global',
            workspacePath: '',
            source: 'system',
            sourceObservationIds: [],
            fileRefs: [],
            actor: 'knowledge-archive',
            createdAt: new Date(nowMs).toISOString(),
          },
        })
      }

      return { archivedShards, totalRecords }
    })
  }

  /**
   * Phase 5: Marks aged evidence observations as compacted and ensures a
   * summary is present. MVP is marking-only — the original content/blob is
   * preserved so compaction stays reversible. Operates on ACTIVE shards only;
   * archived (.gz) evidence is left as-is (rewriting gzip archives is out of
   * MVP scope).
   */
  async compactEvidence(options: {
    olderThanMonths?: number
    confirm?: boolean
    nowMs?: number
  } = {}): Promise<ObservationCompactResult> {
    const olderThanMonths = options.olderThanMonths ?? DEFAULT_COMPACT_AGE_MONTHS
    const nowMs = options.nowMs ?? Date.now()
    const confirm = options.confirm === true

    await knowledgeContractService.bootstrapWorkspace(undefined)

    return this.writeQueue.run(async () => {
      const root = knowledgeRootPath()
      const activeDir = join(root, ACTIVE_OBSERVATIONS_DIR)
      let activeEntries: string[] = []
      try {
        activeEntries = await readdir(activeDir)
      } catch {
        activeEntries = []
      }

      const targetShardNames = activeEntries.filter((name) => {
        if (!name.endsWith('.jsonl')) return false
        const shardMonthMs = shardMonthToMs(name)
        if (shardMonthMs === null) return false
        return nowMs - shardMonthMs >= olderThanMonths * MS_PER_MONTH
      })

      let compactedCount = 0
      let keptCount = 0

      for (const shardName of targetShardNames) {
        const relativePath = `${ACTIVE_OBSERVATIONS_DIR}/${shardName}`
        const shard = await readShardFile(relativePath)
        if (!shard) continue

        const entries = parseShardLines(shard)
        let shardTargets = 0
        const rewrittenLines: string[] = []
        const compacted: Observation[] = []

        for (const entry of entries) {
          if (!entry.observation) {
            rewrittenLines.push(entry.line)
            continue
          }
          const obs = entry.observation
          const isTarget =
            obs.retentionClass === 'evidence' &&
            obs.compactionStatus === 'active' &&
            (Boolean(obs.blobRef) || (obs.contentLength ?? 0) > CONTENT_PREVIEW_CHARS)

          if (!isTarget) {
            rewrittenLines.push(entry.line)
            keptCount++
            continue
          }

          shardTargets++
          if (!confirm) {
            // Dry-run: count the target but keep the original line.
            rewrittenLines.push(entry.line)
            continue
          }

          const nowIso = new Date(nowMs).toISOString()
          const summary =
            obs.summary ??
            obs.contentPreview ??
            obs.content.slice(0, CONTENT_PREVIEW_CHARS)
          const updated: Observation = {
            ...obs,
            compactionStatus: 'compacted',
            compactedAt: nowIso,
            summary,
          }
          rewrittenLines.push(JSON.stringify(updated))
          compacted.push(updated)
        }

        if (!confirm) {
          compactedCount += shardTargets
          continue
        }

        await writeShardIfChanged(relativePath, rewrittenLines)
        compactedCount += compacted.length

        for (const obs of compacted) {
          await knowledgeAuditService.record({
            action: 'observation_compacted',
            targetType: 'observation',
            targetId: obs.id,
            before: { compactionStatus: 'active' },
            after: { compactionStatus: 'compacted', compactedAt: obs.compactedAt },
            provenance: {
              workspaceId: obs.workspaceId,
              workspaceName: obs.workspaceName,
              workspacePath: obs.workspacePath,
              source: 'system',
              sourceObservationIds: [obs.id],
              fileRefs: obs.fileRefs,
              actor: 'knowledge-compact',
              createdAt: new Date(nowMs).toISOString(),
            },
          })
        }
      }

      return {
        compacted: compactedCount,
        kept: keptCount,
        dryRun: !confirm,
      }
    })
  }

  private async auditRemovals(
    removed: Observation[],
    action: AuditAction,
    actor: string,
  ): Promise<void> {
    const nowIso = new Date().toISOString()
    for (const observation of removed) {
      await knowledgeAuditService.record({
        action,
        targetType: 'observation',
        targetId: observation.id,
        before: {
          id: observation.id,
          retentionClass: observation.retentionClass,
          createdAt: observation.createdAt,
          contentHash: observation.contentHash,
        },
        after: null,
        provenance: {
          workspaceId: observation.workspaceId,
          workspaceName: observation.workspaceName,
          workspacePath: observation.workspacePath,
          source: 'system',
          sourceObservationIds: [observation.id],
          fileRefs: observation.fileRefs,
          actor,
          createdAt: nowIso,
        },
      })
    }
  }
}

export const knowledgeObservationService = new KnowledgeObservationService()
