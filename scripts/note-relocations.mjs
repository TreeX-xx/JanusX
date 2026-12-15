// Note: preserve historical migration paths — see .agents/notes/blueprint/module-responsibilities.md
import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

/** Read historical move evidence for validation only; runtime ownership comes from Notes. */
export function readNoteMigrations(root) {
  const sources = [], absorptions = []
  for (const name of ['note-responsibilities.json', 'note-knowledge-reorientation.json', 'note-blueprint-planning.json', 'note-domains.json']) {
    const path = join(root, 'docs/migrations', name)
    if (!existsSync(path)) continue
    const report = JSON.parse(readFileSync(path, 'utf8'))
    sources.push(...report.sources)
    absorptions.push(...(report.absorptions ?? []))
  }
  return { sources, absorptions }
}

export function readNoteRelocations(root) {
  const moves = new Map(), targets = new Set()
  for (const row of readNoteMigrations(root).sources) {
    for (const value of [row.source, row.target]) {
      if (typeof value !== 'string' || !value.startsWith('.agents/notes/') || value.includes('\\') || posix.normalize(value) !== value) {
        throw new Error('Invalid Note relocation path: ' + value)
      }
    }
    if (row.source === row.target) continue
    if (moves.has(row.source) || targets.has(row.target.toLowerCase())) throw new Error('Duplicate Note relocation: ' + row.source)
    moves.set(row.source, row.target)
    targets.add(row.target.toLowerCase())
  }
  for (const path of moves.keys()) resolveNoteRelocation(path, moves)
  return moves
}

// A former survivor can itself have moved or been absorbed. Check each identity in order.
export function resolveNoteSurvivor(row, moves, absorbed) {
  const seen = new Set()
  let path = resolveNoteRelocation(row.absorbedInto, moves), id = row.survivingId
  while (absorbed.has(path)) {
    if (seen.has(path)) throw new Error('Cyclic Note absorption: ' + path)
    seen.add(path)
    const next = absorbed.get(path)
    if (next.id !== id) throw new Error('Absorption identity mismatch: ' + path)
    path = resolveNoteRelocation(next.absorbedInto, moves)
    id = next.survivingId
  }
  return { path, id }
}

export function resolveNoteRelocation(path, moves) {
  const seen = new Set()
  while (moves.has(path)) {
    if (seen.has(path)) throw new Error('Cyclic Note relocation: ' + path)
    seen.add(path)
    path = moves.get(path)
  }
  return path
}
