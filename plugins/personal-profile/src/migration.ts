// Import from a read-only legacy source. A single directory rename commits both imported rows and the migration receipt.
import { createHash } from 'node:crypto'
import { copyFile, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import type { CandidateFact, MemoryFact, Observation } from '../../../src/shared/knowledge'
import { userProfileService } from '../../../src/main/knowledge/user-profile-service'
import { recoverPendingFactReview } from '../../../src/main/knowledge/fact-review-recovery'
import type { CaptureEntry } from '../../../src/main/knowledge/capture-inbox'
import type { TranscriptJob } from '../../../src/main/knowledge/transcript-recovery'
import { readPersonalForgettingBarrier } from '../../../src/main/knowledge/personal-forgetting-barrier'
import { readObservationRevocationBarrier } from '../../../src/main/knowledge/observation-revocation-barrier'
import { factScope, isUserStatement, observationScope } from '../../../src/main/knowledge/memory-evidence'

async function info(path: string) {
  try { return await lstat(path) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}
// Check each path component. Never dereference a link in imported data.
async function sourceFile(root: string, relative: string): Promise<string | undefined> {
  let path = root
  const parts = relative.split('/')
  for (const [index, part] of parts.entries()) {
    if (!part || part === '..' || part === '.' || /[\\:]/.test(part)) throw new Error('Invalid legacy memory path')
    path = join(path, part)
    const stat = await info(path)
    if (!stat) return
    if (index === parts.length - 1 ? !stat.isFile() : !stat.isDirectory()) throw new Error('Unsupported legacy memory file')
  }
  return path
}
async function entries(root: string, dir: string, pattern: RegExp) {
  let path = root
  for (const part of dir.split('/')) {
    path = join(path, part)
    const stat = await info(path)
    if (!stat) return []
    if (!stat.isDirectory()) throw new Error('Invalid legacy memory directory')
  }
  return (await readdir(path)).filter(name => pattern.test(name)).sort()
}
async function lines<T>(file: string): Promise<T[]> {
  const raw = await readFile(file)
  return (file.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line) as T)
}
async function writeRows(file: string, rows: unknown[]) {
  await mkdir(dirname(file), { recursive: true })
  const text = rows.map(row => JSON.stringify(row) + '\n').join('')
  await writeFile(file, file.endsWith('.gz') ? gzipSync(text) : text)
}

async function importLegacy(source: string, stage: string, habits: boolean) {
  const sourceInfo = await info(source)
  if (!sourceInfo) return
  if (!sourceInfo.isDirectory()) throw new Error('Invalid legacy memory directory')
  const copy = async (name: string) => {
    const file = await sourceFile(source, name)
    if (!file) return
    await mkdir(dirname(join(stage, name)), { recursive: true })
    await copyFile(file, join(stage, name))
  }
  // A pending approval can span both fact ledgers and audit. Recover the staged bytes before filtering.
  for (const name of ['facts/facts.jsonl', 'facts/candidates.jsonl', 'facts/review-pending.json', 'audit/audit.jsonl',
    'profile/profile.json', 'profile/overrides.json', 'profile/snapshot.json', 'profile/forgotten.json', 'observations/revoked.json',
    'processing/maintenance.json']) await copy(name)
  await recoverPendingFactReview()
  await Promise.all([readPersonalForgettingBarrier(), readObservationRevocationBarrier(), userProfileService.editContext()])
  for (const name of ['profile/profile.json', 'profile/overrides.json', 'profile/snapshot.json', 'processing/maintenance.json']) {
    const file = join(stage, name)
    if (await info(file)) JSON.parse(await readFile(file, 'utf8'))
  }
  const evidence = new Set<string>(), personalIds = new Set<string>()
  const evidenceKey = (workspace: string, id: string) => JSON.stringify([workspace, id])
  const remember = (fact: MemoryFact, candidate?: CandidateFact) => {
    personalIds.add(fact.id)
    if (candidate) personalIds.add(candidate.id)
    for (const id of [...(fact.provenance.sourceObservationIds ?? []), ...(candidate?.evidence.observationIds ?? [])]) evidence.add(evidenceKey(fact.provenance.workspaceId, id))
    for (const ref of [...(fact.provenance.sourceEvidence ?? []), ...(candidate?.evidence.sources ?? [])]) evidence.add(evidenceKey(ref.workspaceId, ref.observationId))
  }
  const factsFile = join(stage, 'facts/facts.jsonl'), candidatesFile = join(stage, 'facts/candidates.jsonl')
  if (await info(factsFile)) {
    const rows = (await lines<MemoryFact>(factsFile)).filter(row => row.provenance && factScope(row) === 'user')
    rows.forEach(row => remember(row))
    await writeRows(factsFile, rows)
  }
  if (await info(candidatesFile)) {
    const rows = (await lines<CandidateFact>(candidatesFile)).filter(row => row.type === 'fact' && row.fact?.provenance && factScope(row.fact) === 'user')
    rows.forEach(row => remember(row.fact, row))
    await writeRows(candidatesFile, rows)
  }
  const workspaces = new Set(['user'])
  const blobs = new Set<string>()
  for (const dir of ['observations/active', 'observations/archive']) {
    for (const name of await entries(source, dir, dir.endsWith('archive') ? /\.jsonl\.gz$/ : /\.jsonl$/)) {
      const relative = dir + '/' + name
      const file = await sourceFile(source, relative)
      if (!file) continue
      const rows = (await lines<Observation>(file)).filter(row => observationScope(row) === 'user'
        || evidence.has(evidenceKey(row.workspaceId, row.id)) || (habits && isUserStatement(row)))
      for (const row of rows) {
        personalIds.add(row.id)
        workspaces.add(row.workspaceId)
        if (row.blobRef) blobs.add(row.blobRef)
      }
      if (rows.length) await writeRows(join(stage, relative), rows)
    }
  }
  for (const blob of blobs) {
    const digest = /^blobs\/([a-f0-9]{64})\.txt\.gz$/.exec(blob)?.[1]
    const file = digest && await sourceFile(source, blob)
    if (!file || createHash('sha256').update(gunzipSync(await readFile(file))).digest('hex') !== digest) throw new Error('Invalid referenced memory blob')
    await copy(blob)
  }
  for (const name of await entries(source, 'episodes', /\.jsonl$/)) {
    await copy('episodes/' + name)
    for (const episode of await lines<{ id: string }>(join(stage, 'episodes', name))) personalIds.add(episode.id)
  }
  async function transform<T>(name: string, select: (value: T) => unknown) {
    const path = await sourceFile(source, name)
    if (!path) return
    const target = join(stage, name)
    const output = select(JSON.parse(await readFile(path, 'utf8')))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, JSON.stringify(output) + '\n')
  }
  await transform<{ version: number; workspaces: Record<string, unknown> }>('processing/cursor.json', ledger =>
    ({ ...ledger, workspaces: Object.fromEntries(Object.entries(ledger.workspaces).filter(([id]) => workspaces.has(id))) }))
  const failures = await sourceFile(source, 'processing/failures.jsonl')
  if (failures) await writeRows(join(stage, 'processing/failures.jsonl'),
    (await lines<{ workspaceId: string; observationId: string }>(failures)).filter(row => workspaces.has(row.workspaceId) && personalIds.has(row.observationId)))
  await transform<{ entries: CaptureEntry[] }[]>('processing/capture-inbox.json', rows => rows.flatMap(row => {
    const entries = row.entries.filter(entry => entry.context.speaker === 'user' && (entry.input.workspaceId === 'user' || habits))
    return entries.length ? [{ ...row, entries }] : []
  }))
  await transform<TranscriptJob[]>('processing/transcript-recovery.json', rows => rows.filter(row => row.end.input.workspaceId === 'user' || habits))
  const audit = join(stage, 'audit/audit.jsonl')
  if (await info(audit)) {
    const rows = await lines<{ provenance?: { workspaceId?: string }; targetId: string }>(audit)
    await writeRows(audit, rows.filter(row => row.provenance?.workspaceId === 'user' || personalIds.has(row.targetId)))
  }
  const tasks = await sourceFile(source, 'processing/refinement-tasks.json')
  if (tasks) {
    const ledger = JSON.parse(await readFile(tasks, 'utf8'))
    ledger.tasks = ledger.tasks.filter((task: { scope: string; candidateId: string }) => task.scope === 'user' && personalIds.has(task.candidateId))
    await mkdir(join(stage, 'processing'), { recursive: true })
    await writeFile(join(stage, 'processing/refinement-tasks.json'), JSON.stringify(ledger))
  }
}

export async function initializeProfileStorage(directory: string, legacy: string | undefined, habits: boolean): Promise<void> {
  const target = join(directory, 'memory')
  const stage = join(directory, 'memory-import')
  if (legacy && [stage, target].includes(resolve(legacy))) throw new Error('Conflicting memory import paths')
  const existing = await info(target)
  if (existing) {
    if (!existing.isDirectory()) throw new Error('Invalid personal memory directory')
    const marker = await sourceFile(target, 'migration.json')
    if (!marker || JSON.parse(await readFile(marker, 'utf8')).version !== 1) throw new Error('Unsupported personal memory data version')
  } else {
    await rm(stage, { recursive: true, force: true })
    await mkdir(stage, { recursive: true })
    process.env.JANUSX_KNOWLEDGE_ROOT = stage
    if (legacy) await importLegacy(legacy, stage, habits)
    await writeFile(join(stage, 'migration.json'), JSON.stringify({ version: 1, importedAt: new Date().toISOString() }))
    await rename(stage, target)
  }
  process.env.JANUSX_KNOWLEDGE_ROOT = target
}
