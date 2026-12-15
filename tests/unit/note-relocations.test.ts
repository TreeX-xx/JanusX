// Note: migration-chain validation — see .agents/notes/blueprint/module-responsibilities.md
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { checkNotes } from '../../scripts/check-agent-notes.mjs'
import { readNoteRelocations, resolveNoteRelocation, resolveNoteSurvivor } from '../../scripts/note-relocations.mjs'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`
const note = (n: number, body: string) => `---\n${JSON.stringify({ schema: 'harness-note/2', id: id(n), kind: 'note', lifecycle: 'accepted', created: '2026-10-08', updated: '2026-10-08T00:00:00Z', module: `note://${id(9)}/${id(8)}` })}\n---\n# Source\n\n${body}\n`
const oldPath = '.agents/notes/old.md', intermediate = '.agents/notes/area/topic.md', target = '.agents/notes/area/child/topic.md', protectedPath = '.agents/notes/protected.md'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'note-relocations-')); roots.push(root)
  const protectedText = note(1, '[Original](./old.md)')
  const files = {
    [protectedPath]: protectedText,
    [target]: note(2, 'Moved source.'),
    'docs/migrations/note-v2.json': JSON.stringify({ sources: [{ source: oldPath, target: intermediate, id: id(2), created: '2026-10-08' }], deferred: [{ path: protectedPath, sha256: createHash('sha256').update(protectedText).digest('hex') }] }),
    'docs/migrations/note-responsibilities.json': JSON.stringify({ sources: [{ source: intermediate, target }] }),
  }
  for (const [path, raw] of Object.entries(files)) { await mkdir(dirname(join(root, path)), { recursive: true }); await writeFile(join(root, path), raw) }
  return root
}

it('allows an exact protected source through historical relocation with matching target identity', async () => {
  const root = await fixture(), result = checkNotes(root)
  expect(resolveNoteRelocation(intermediate, readNoteRelocations(root))).toBe(target)
  expect(result.errors).toEqual([])
  expect(result.diagnostics).toEqual([expect.objectContaining({ code: 'protected-migrated-link', target })])
})

it.each(['missing', 'identity', 'date', 'source', 'unmapped'] as const)('rejects the %s case without widening protected-link exceptions', async mode => {
  const root = await fixture()
  if (mode === 'missing') await rm(join(root, target))
  if (mode === 'identity') await writeFile(join(root, target), note(3, 'Wrong identity.'))
  if (mode === 'date') await writeFile(join(root, target), note(2, 'Changed date.').replace('"created":"2026-10-08"', '"created":"2026-10-07"'))
  if (mode === 'source') await writeFile(join(root, protectedPath), note(1, '[Original](./old.md)\nEdited source.'))
  if (mode === 'unmapped') await writeFile(join(root, 'docs/migrations/note-v2.json'), JSON.stringify({ sources: [], deferred: [{ path: protectedPath, sha256: createHash('sha256').update(note(1, '[Original](./old.md)')).digest('hex') }] }))
  expect(checkNotes(root).errors.join('\n')).toContain('broken relative link ./old.md')
})

it('rejects cycles, case collisions and escaping paths in relocation evidence', async () => {
  const root = await fixture()
  for (const sources of [
    [{ source: intermediate, target }, { source: target, target: intermediate }],
    [{ source: intermediate, target }, { source: oldPath, target: target.replace('topic', 'TOPIC') }],
    [{ source: intermediate, target: '.agents/notes/../../outside.md' }],
  ]) {
    await writeFile(join(root, 'docs/migrations/note-responsibilities.json'), JSON.stringify({ sources }))
    expect(() => readNoteRelocations(root)).toThrow()
  }
})

it('follows a later archive without changing the original migration evidence', async () => {
  const root = await fixture(), archived = '.agents/notes/area/history/topic.md'
  await mkdir(dirname(join(root, archived)), { recursive: true })
  await rename(join(root, target), join(root, archived))
  await writeFile(join(root, 'docs/migrations/note-knowledge-reorientation.json'), JSON.stringify({ sources: [{ source: target, target: archived }] }))
  expect(resolveNoteRelocation(intermediate, readNoteRelocations(root))).toBe(archived)
  expect(checkNotes(root).errors).toEqual([])
  await writeFile(join(root, archived), note(3, 'Wrong identity after archive.'))
  expect(checkNotes(root).errors.join('\n')).toContain('broken relative link ./old.md')
})

it.each(['cycle', 'source-collision', 'target-collision'] as const)('rejects a cross-report %s', async mode => {
  const root = await fixture()
  const row = mode === 'cycle' ? { source: target, target: intermediate }
    : mode === 'source-collision' ? { source: intermediate, target: '.agents/notes/another.md' }
      : { source: '.agents/notes/another.md', target: target.replace('topic', 'TOPIC') }
  await writeFile(join(root, 'docs/migrations/note-knowledge-reorientation.json'), JSON.stringify({ sources: [row] }))
  expect(() => readNoteRelocations(root)).toThrow()
})

it('resolves a subsequent product reorganization and still verifies the final identity', async () => {
  const root = await fixture(), archived = '.agents/notes/area/history/topic.md', reorganized = '.agents/notes/blueprint/topic.md'
  await mkdir(dirname(join(root, reorganized)), { recursive: true })
  await rename(join(root, target), join(root, reorganized))
  await writeFile(join(root, 'docs/migrations/note-knowledge-reorientation.json'), JSON.stringify({ sources: [{ source: target, target: archived }] }))
  await writeFile(join(root, 'docs/migrations/note-blueprint-planning.json'), JSON.stringify({ sources: [{ source: archived, target: reorganized }] }))
  expect(resolveNoteRelocation(intermediate, readNoteRelocations(root))).toBe(reorganized)
  expect(checkNotes(root).errors).toEqual([])
  await writeFile(join(root, reorganized), note(3, 'Wrong final identity.'))
  expect(checkNotes(root).errors.join('\n')).toContain('broken relative link ./old.md')
})

it('checks each survivor across moves and repeated consolidation', async () => {
  const root = await fixture()
  const final = '.agents/notes/workspace/topic.md'
  await writeFile(join(root, 'docs/migrations/note-domains.json'), JSON.stringify({ sources: [{ source: oldPath, target: final }] }))
  const moves = readNoteRelocations(root)
  const first = { absorbedInto: intermediate, survivingId: id(2) }
  const next = { id: id(2), absorbedInto: oldPath, survivingId: id(3) }
  const absorbed = new Map([[target, next]])
  expect(resolveNoteSurvivor(first, moves, absorbed)).toEqual({ path: final, id: id(3) })
  expect(() => resolveNoteSurvivor({ ...first, survivingId: id(4) }, moves, absorbed)).toThrow('identity mismatch')
  absorbed.set(final, { id: id(3), ...first })
  expect(() => resolveNoteSurvivor(first, moves, absorbed)).toThrow('Cyclic Note absorption')
})
