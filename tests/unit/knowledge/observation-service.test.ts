import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { knowledgeObservationService, resetObservationServiceEphemeralState } from '../../../src/main/knowledge/observation-service'
import { knowledgeAuditService } from '../../../src/main/knowledge/audit-service'

function currentShardName(date: Date): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}.jsonl`
}

type ObsRecord = {
  id: string
  workspaceId: string
  workspaceName: string
  workspacePath: string
  source: string
  type: string
  content: string
  fileRefs: string[]
  tags: string[]
  visibility: string
  actor: string
  createdAt: string
  retentionClass: string
  contentHash: string
  dedupeKey: string
  contentLength?: number
  contentPreview?: string
  compactionStatus?: string
}

describe('KnowledgeObservationService', () => {
  let workspacePath: string
  let knowledgeRoot: string
  const previousKnowledgeRoot = process.env.JANUSX_KNOWLEDGE_ROOT

  function makeObs(overrides: Partial<ObsRecord> = {}): ObsRecord {
    return {
      id: 'obs-1',
      workspaceId: 'ws',
      workspaceName: 'ws',
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'x',
      fileRefs: [],
      tags: [],
      visibility: 'global',
      actor: 'tester',
      createdAt: '2024-01-01T00:00:00.000Z',
      retentionClass: 'evidence',
      contentHash: 'a'.repeat(64),
      dedupeKey: 'b'.repeat(64),
      contentLength: 1,
      compactionStatus: 'active',
      ...overrides,
    }
  }

  async function writeShard(records: ObsRecord[], shardName = '2024-01.jsonl') {
    await mkdir(join(knowledgeRoot, 'observations/active'), { recursive: true })
    const shard = join(knowledgeRoot, 'observations/active', shardName)
    await writeFile(shard, records.map((o) => JSON.stringify(o)).join('\n') + '\n', 'utf8')
    return shard
  }

  beforeEach(async () => {
    resetObservationServiceEphemeralState()
    workspacePath = await mkdtemp(join(tmpdir(), 'janusx-observations-'))
    knowledgeRoot = await mkdtemp(join(tmpdir(), 'janusx-global-observations-'))
    process.env.JANUSX_KNOWLEDGE_ROOT = knowledgeRoot
  })

  afterEach(async () => {
    await rm(workspacePath, { recursive: true, force: true })
    await rm(knowledgeRoot, { recursive: true, force: true })
    if (previousKnowledgeRoot === undefined) {
      delete process.env.JANUSX_KNOWLEDGE_ROOT
    } else {
      process.env.JANUSX_KNOWLEDGE_ROOT = previousKnowledgeRoot
    }
  })

  it('captures sharded observations with retention metadata and bootstraps storage', async () => {
    const observation = await knowledgeObservationService.capture({
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: '  remember this design decision  ',
      fileRefs: ['src/a.ts', 'src/a.ts', ' src/b.ts '],
      tags: [' important ', 'important', 'design'],
      actor: 'tester',
    })

    expect(observation.workspaceId).toBeTruthy()
    expect(observation.workspaceName).toBeTruthy()
    expect(observation.content).toBe('remember this design decision')
    expect(observation.fileRefs).toEqual(['src/a.ts', 'src/b.ts'])
    expect(observation.tags).toEqual(['important', 'design'])
    expect(observation.retentionClass).toBe('evidence')
    expect(observation.retentionReason).toBe('user-note')
    expect(observation.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(observation.contentLength).toBe(Buffer.byteLength('remember this design decision', 'utf8'))
    expect(observation.truncated).toBe(false)
    expect(observation.blobRef).toBeUndefined()

    // Short content is never blobbed and resolves verbatim.
    expect(await knowledgeObservationService.resolveContent(observation)).toBe('remember this design decision')

    const shardName = currentShardName(new Date(observation.createdAt))
    const fileContent = await readFile(
      join(knowledgeRoot, 'observations/active', shardName),
      'utf8',
    )
    expect(fileContent).toContain('"source":"manual"')
    expect(fileContent).toContain('"type":"user-note"')
    expect(fileContent).toContain('"retentionClass":"evidence"')
  })

  it('prefers the last appended observation when timestamps tie, before applying the limit', async () => {
    const createdAt = '2024-01-01T00:00:00.001Z'
    await writeShard([
      makeObs({ id: 'first', createdAt }),
      makeObs({ id: 'second', createdAt }),
      makeObs({ id: 'older', createdAt: '2024-01-01T00:00:00.000Z' }),
    ])
    const latest = await knowledgeObservationService.list({ limit: 2 })
    expect(latest.map(item => item.id)).toEqual(['second', 'first'])
  })

  it('lists global observations and supports workspace scoped filtering', async () => {
    const anotherWorkspacePath = await mkdtemp(join(tmpdir(), 'janusx-other-observations-'))
    await knowledgeObservationService.capture({
      workspaceId: 'workspace-a',
      workspaceName: 'Workspace A',
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'first',
      actor: 'tester',
    })
    await knowledgeObservationService.capture({
      workspaceId: 'workspace-b',
      workspaceName: 'Workspace B',
      workspacePath: anotherWorkspacePath,
      source: 'janus-chat',
      type: 'conversation-turn',
      content: 'second',
      actor: 'assistant',
    })

    const latest = await knowledgeObservationService.list({ limit: 1 })
    const workspaceScoped = await knowledgeObservationService.list({
      scope: 'workspace',
      workspaceId: 'workspace-b',
    })
    const filtered = await knowledgeObservationService.list({
      scope: 'workspace',
      workspaceName: 'Workspace B',
      source: 'janus-chat',
      type: 'conversation-turn',
    })

    expect(latest).toHaveLength(1)
    expect(latest[0]?.content).toBe('second')
    expect(workspaceScoped).toHaveLength(1)
    expect(workspaceScoped[0]?.workspaceName).toBe('Workspace B')
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.source).toBe('janus-chat')
    await rm(anotherWorkspacePath, { recursive: true, force: true })
  })

  it('prunes observations only when explicitly confirmed', async () => {
    await knowledgeObservationService.capture({
      workspaceId: 'workspace-a',
      workspaceName: 'Workspace A',
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'remove me',
      actor: 'tester',
    })
    await knowledgeObservationService.capture({
      workspaceId: 'workspace-b',
      workspaceName: 'Workspace B',
      workspacePath,
      source: 'janus-chat',
      type: 'conversation-turn',
      content: 'keep me',
      actor: 'assistant',
    })

    const dryRun = await knowledgeObservationService.prune({
      workspaceId: 'workspace-a',
    })
    expect(dryRun).toMatchObject({ dryRun: true, matched: 1, removed: 0, kept: 1 })
    expect(await knowledgeObservationService.list({})).toHaveLength(2)

    const confirmed = await knowledgeObservationService.prune({
      workspaceId: 'workspace-a',
      confirm: true,
    })
    expect(confirmed).toMatchObject({ dryRun: false, matched: 1, removed: 1, kept: 1 })

    const remaining = await knowledgeObservationService.list({})
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.content).toBe('keep me')
  })

  it('supports retentionClass filter in prune', async () => {
    await knowledgeObservationService.capture({
      workspacePath,
      source: 'agent-stream',
      type: 'system-event',
      content: '   ',
      actor: 'engine',
    })
    await knowledgeObservationService.capture({
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'evidence note',
      actor: 'tester',
    })

    const result = await knowledgeObservationService.prune({ retentionClass: 'noise', confirm: true })
    expect(result.matched).toBe(1)
    expect(result.removed).toBe(1)
    const remaining = await knowledgeObservationService.list({})
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.content).toBe('evidence note')
  })

  it('rejects prune without any filter', async () => {
    await expect(knowledgeObservationService.prune({ confirm: true })).rejects.toThrow(
      'Observation prune requires at least one filter',
    )
  })

  it('compresses long content into blobs and resolves it back', async () => {
    const longContent = 'A'.repeat(3000) // > 2KB threshold
    const observation = await knowledgeObservationService.capture({
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: longContent,
      actor: 'tester',
    })

    expect(observation.blobRef).toMatch(/^blobs\/[0-9a-f]{64}\.txt\.gz$/)
    expect(observation.truncated).toBe(true)
    expect(observation.originalLength).toBe(longContent.length)
    expect(observation.contentLength).toBe(longContent.length)
    expect(observation.contentPreview).toBe(longContent.slice(0, 200))
    expect(observation.content).toBe(longContent.slice(0, 200))

    const blobBytes = await readFile(join(knowledgeRoot, observation.blobRef as string))
    expect(blobBytes.length).toBeLessThan(longContent.length)

    const resolved = await knowledgeObservationService.resolveContent(observation)
    expect(resolved).toBe(longContent)
  })

  it('aggregates across multiple monthly shards', async () => {
    // Write two records directly into two different shard files to simulate history.
    await writeShard([makeObs({ id: 'old-1', content: 'old record', createdAt: '2024-01-15T00:00:00.000Z' })], '2024-01.jsonl')
    await writeShard([makeObs({ id: 'recent-1', content: 'recent record', createdAt: '2025-06-15T00:00:00.000Z' })], '2025-06.jsonl')

    const all = await knowledgeObservationService.list({ limit: 200 })
    expect(all).toHaveLength(2)
    expect(all[0]?.content).toBe('recent record')
    expect(all[1]?.content).toBe('old record')

    const entries = await readdir(join(knowledgeRoot, 'observations/active'))
    expect(entries.filter((name) => name.endsWith('.jsonl'))).toHaveLength(2)
  })

  it('autoPrune removes noise/operational past TTL but keeps evidence', async () => {
    await writeShard([
      makeObs({ id: 'noise-1', source: 'agent-stream', type: 'system-event', content: '   ', actor: 'engine', retentionClass: 'noise' }),
      makeObs({ id: 'op-1', source: 'agent-stream', type: 'system-event', content: 'turn completed', actor: 'engine', retentionClass: 'operational' }),
      makeObs({ id: 'ev-1', content: 'keep forever', retentionClass: 'evidence' }),
    ])

    const now = Date.parse('2024-08-01T00:00:00.000Z')
    const result = await knowledgeObservationService.autoPrune(now)
    expect(result.dryRun).toBe(false)
    expect(result.matched).toBe(2)
    expect(result.removed).toBe(2)
    expect(result.kept).toBe(1)

    const remaining = await knowledgeObservationService.list({ limit: 200 })
    expect(remaining).toHaveLength(1)
    expect(remaining[0]?.content).toBe('keep forever')
  })

  it('stats counts observations by retention class across shards', async () => {
    await writeShard([
      makeObs({ id: 'a', retentionClass: 'noise' }),
      makeObs({ id: 'b', retentionClass: 'noise' }),
      makeObs({ id: 'c', retentionClass: 'operational' }),
      makeObs({ id: 'd', retentionClass: 'evidence' }),
      makeObs({ id: 'e', retentionClass: 'derived' }),
    ])

    const stats = await knowledgeObservationService.stats()
    expect(stats).toEqual({ noise: 2, operational: 1, evidence: 1, derived: 1, total: 5 })
  })

  it('prune(confirm:true) writes observation_pruned audit events; dry-run writes none', async () => {
    await knowledgeObservationService.capture({
      workspaceId: 'workspace-a',
      workspaceName: 'Workspace A',
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'remove me',
      actor: 'tester',
    })

    const dryRun = await knowledgeObservationService.prune({ workspaceId: 'workspace-a' })
    expect(dryRun.dryRun).toBe(true)
    const auditAfterDryRun = await knowledgeAuditService.list({ action: 'observation_pruned' })
    expect(auditAfterDryRun).toHaveLength(0)

    await knowledgeObservationService.prune({ workspaceId: 'workspace-a', confirm: true })
    const audit = await knowledgeAuditService.list({ action: 'observation_pruned' })
    expect(audit).toHaveLength(1)
    expect(audit[0]?.targetType).toBe('observation')
    expect(audit[0]?.before).toMatchObject({ retentionClass: 'evidence' })
    expect(audit[0]?.after).toBeNull()
    expect(audit[0]?.provenance.actor).toBe('knowledge-service')
  })

  it('autoPrune writes observation_auto_pruned audit events', async () => {
    await writeShard([
      makeObs({ id: 'noise-audit-1', source: 'agent-stream', type: 'system-event', content: '   ', actor: 'engine', retentionClass: 'noise' }),
    ])

    await knowledgeObservationService.autoPrune(Date.parse('2024-08-01T00:00:00.000Z'))

    const audit = await knowledgeAuditService.list({ action: 'observation_auto_pruned' })
    expect(audit).toHaveLength(1)
    expect(audit[0]?.targetId).toBe('noise-audit-1')
    expect(audit[0]?.provenance.actor).toBe('knowledge-auto-prune')
  })

  it('archiveOldShards dry-run reports candidates without touching the filesystem', async () => {
    await writeShard([makeObs({ id: 'archive-1', content: 'old record', createdAt: '2024-01-15T00:00:00.000Z' })])

    const result = await knowledgeObservationService.archiveOldShards({
      olderThanMonths: 3,
      nowMs: Date.parse('2024-08-01T00:00:00.000Z'),
    })

    expect(result.totalRecords).toBe(1)
    expect(result.archivedShards).toHaveLength(1)
    expect(result.archivedShards[0]?.shard).toBe('2024-01.jsonl')
    expect(result.archivedShards[0]?.archivedTo).toBe('observations/archive/2024-01.jsonl.gz')

    // Active shard must still exist (dry-run did not move it).
    const activeEntries = await readdir(join(knowledgeRoot, 'observations/active'))
    expect(activeEntries).toContain('2024-01.jsonl')

    // No audit events written in dry-run.
    const audit = await knowledgeAuditService.list({ action: 'observation_archived' })
    expect(audit).toHaveLength(0)
  })

  it('archiveOldShards(confirm:true) moves active shard to gzipped archive and keeps records queryable', async () => {
    await writeShard([makeObs({ id: 'archive-confirm-1', content: 'old record that will be archived', createdAt: '2024-01-15T00:00:00.000Z' })])

    const result = await knowledgeObservationService.archiveOldShards({
      olderThanMonths: 3,
      confirm: true,
      nowMs: Date.parse('2024-08-01T00:00:00.000Z'),
    })

    expect(result.totalRecords).toBe(1)
    expect(result.archivedShards).toHaveLength(1)

    // Active shard file removed.
    const activeEntries = await readdir(join(knowledgeRoot, 'observations/active'))
    expect(activeEntries).not.toContain('2024-01.jsonl')

    // Archive file exists.
    const archiveEntries = await readdir(join(knowledgeRoot, 'observations/archive'))
    expect(archiveEntries).toContain('2024-01.jsonl.gz')

    // Archived record still queryable via list (aggregation reads .gz).
    const all = await knowledgeObservationService.list({ limit: 200 })
    expect(all).toHaveLength(1)
    expect(all[0]?.content).toBe('old record that will be archived')

    // Audit event written.
    const audit = await knowledgeAuditService.list({ action: 'observation_archived' })
    expect(audit).toHaveLength(1)
    expect(audit[0]?.targetId).toBe('2024-01.jsonl')
    expect(audit[0]?.after).toMatchObject({ archivedTo: 'observations/archive/2024-01.jsonl.gz' })
  })

  it('compactEvidence compacts explicit active rows and skips rows missing compactionStatus', async () => {
    const longContent = 'A'.repeat(300) // > CONTENT_PREVIEW_CHARS (200)
    await writeShard([
      makeObs({
        id: 'compact-1',
        content: longContent,
        createdAt: '2024-01-15T00:00:00.000Z',
        contentLength: longContent.length,
        contentPreview: longContent.slice(0, 200),
        compactionStatus: 'active',
      }),
      // Phase 1 convergence: no "missing reads as active" compat; the legacy
      // row is a schema violation and is left untouched.
      { ...makeObs({ id: 'legacy-compact-1', content: longContent, createdAt: '2024-01-15T00:00:00.000Z', contentLength: longContent.length }), compactionStatus: undefined },
      makeObs({ id: 'compact-keep-1', content: 'short', createdAt: '2024-01-15T00:00:00.000Z', contentLength: 5 }),
    ])

    const dryRun = await knowledgeObservationService.compactEvidence({
      olderThanMonths: 3,
      nowMs: Date.parse('2024-08-01T00:00:00.000Z'),
    })
    expect(dryRun.dryRun).toBe(true)
    expect(dryRun.compacted).toBe(1) // only the long record qualifies
    expect(dryRun.kept).toBe(1)

    // No audit in dry-run.
    const auditDry = await knowledgeAuditService.list({ action: 'observation_compacted' })
    expect(auditDry).toHaveLength(0)

    const confirmed = await knowledgeObservationService.compactEvidence({
      olderThanMonths: 3,
      confirm: true,
      nowMs: Date.parse('2024-08-01T00:00:00.000Z'),
    })
    expect(confirmed.dryRun).toBe(false)
    expect(confirmed.compacted).toBe(1)

    const all = await knowledgeObservationService.list({ limit: 200 })
    const compactedObs = all.find((o) => o.id === 'compact-1')
    const keptObs = all.find((o) => o.id === 'compact-keep-1')
    expect(compactedObs?.compactionStatus).toBe('compacted')
    expect(compactedObs?.compactedAt).toBeTruthy()
    expect(compactedObs?.summary).toBe(longContent.slice(0, 200))
    // Content body preserved (MVP: marking-only, no destruction).
    expect(compactedObs?.content).toBe(longContent)
    expect(keptObs?.compactionStatus).toBe('active')
    // The legacy row without compactionStatus is skipped, not compacted.
    expect(all.find((o) => o.id === 'legacy-compact-1')).toBeUndefined()

    const audit = await knowledgeAuditService.list({ action: 'observation_compacted' })
    expect(audit).toHaveLength(1)
    expect(audit[0]?.targetId).toBe('compact-1')
    expect(audit[0]?.after).toMatchObject({ compactionStatus: 'compacted' })
    expect(audit[0]?.provenance.actor).toBe('knowledge-compact')
  })

  it('returns the existing record without appending on exact-duplicate capture (§3.1)', async () => {
    const input = {
      workspaceId: 'ws-dupe',
      workspaceName: 'Dupe Workspace',
      workspacePath,
      source: 'manual' as const,
      type: 'user-note' as const,
      content: 'same content twice',
      actor: 'tester',
    }
    const first = await knowledgeObservationService.capture(input)
    const second = await knowledgeObservationService.capture(input)

    expect(first.dedupeKey).toMatch(/^[0-9a-f]{64}$/)
    expect(second.id).toBe(first.id)
    expect(second.dedupeKey).toBe(first.dedupeKey)

    const shardName = currentShardName(new Date(first.createdAt))
    const fileContent = await readFile(join(knowledgeRoot, 'observations/active', shardName), 'utf8')
    const lines = fileContent.split('\n').filter((line) => line.trim())
    expect(lines).toHaveLength(1)

    // Same content in another workspace is a different record.
    const other = await knowledgeObservationService.capture({ ...input, workspaceId: 'ws-other' })
    expect(other.id).not.toBe(first.id)
    expect(other.dedupeKey).not.toBe(first.dedupeKey)
  })

  it('stores sessionId/agentId first-class and trims blanks (§3.1)', async () => {
    const observation = await knowledgeObservationService.capture({
      workspacePath,
      source: 'agent-stream',
      type: 'conversation-turn',
      content: 'agent turn with session',
      actor: 'engine',
      sessionId: 'session-1',
      agentId: 'codex',
    })
    expect(observation.sessionId).toBe('session-1')
    expect(observation.agentId).toBe('codex')

    const listed = await knowledgeObservationService.list({})
    expect(listed[0]?.sessionId).toBe('session-1')
    expect(listed[0]?.agentId).toBe('codex')

    const blank = await knowledgeObservationService.capture({
      workspacePath,
      source: 'manual',
      type: 'user-note',
      content: 'no session here',
      actor: 'tester',
      sessionId: '   ',
    })
    expect(blank.sessionId).toBeUndefined()
    expect(blank.agentId).toBeUndefined()
  })

  it('skips schema-violating rows on read and records one schema_violation audit', async () => {
    await writeShard([
      makeObs({ id: 'good-1', content: 'valid row' }),
      // Missing dedupeKey / contentHash / compactionStatus: schema error, not defaulted.
      { id: 'bad-1', workspaceId: 'ws', workspaceName: 'ws', workspacePath, source: 'manual', type: 'user-note', content: 'legacy row', fileRefs: [], tags: [], visibility: 'global', actor: 'tester', createdAt: '2024-01-01T00:00:00.000Z', retentionClass: 'evidence' },
      'not-json-at-all' as unknown as ObsRecord,
    ] as unknown as ObsRecord[])

    const all = await knowledgeObservationService.list({ limit: 200 })
    expect(all.map((o) => o.id)).toEqual(['good-1'])

    // Fire-and-forget audit write: poll until it lands.
    const audit = await vi.waitFor(async () => {
      const settled = await knowledgeAuditService.list({ action: 'schema_violation' })
      expect(settled).toHaveLength(1)
      return settled
    })
    expect(audit[0]?.targetType).toBe('observation')
    expect(audit[0]?.after).toMatchObject({ violationCount: 2 })
    expect(audit[0]?.provenance.actor).toBe('knowledge-schema-guard')

    // Repeat reads do not spam the audit log for the same rows.
    await knowledgeObservationService.list({ limit: 200 })
    expect(await knowledgeAuditService.list({ action: 'schema_violation' })).toHaveLength(1)
  })
})