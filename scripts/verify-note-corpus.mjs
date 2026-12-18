// Historical migration audit. See weave:blueprint-documents-legacy-reader
import { readFileSync, existsSync } from 'node:fs'
import { buildNoteIndex, validateModuleStructure, sha256HexBytes } from '@janus-agent/harness-node'
import { checkNotes } from './check-agent-notes.mjs'
import { readNoteMigrations, readNoteRelocations, resolveNoteRelocation, resolveNoteSurvivor } from './note-relocations.mjs'
// Keep the historical audit available for pre-Weave checkouts.
if (existsSync('.weave') || !existsSync('.agents/harness.json')) {
  const { checkWeave } = await import('./check-weave.mjs')
  await checkWeave()
} else await auditLegacyCorpus()

async function auditLegacyCorpus() {
  const root = process.cwd(), index = await buildNoteIndex(root)
  const inventory = JSON.parse(readFileSync('docs/migrations/note-v2.json', 'utf8'))
  const relocations = readNoteRelocations(root)
  const currentPath = path => resolveNoteRelocation(path, relocations)
  // Absorbed-note deletion map: identity evidence lives in the map, facts live in the survivor.
  const consolidationPath = 'docs/migrations/note-consolidation.json'
  const consolidation = existsSync(consolidationPath) ? JSON.parse(readFileSync(consolidationPath, 'utf8')) : { sources: [] }
  const migrations = readNoteMigrations(root)
  const rows = [...consolidation.sources, ...migrations.absorptions]
  const absorbed = new Map(rows.map(row => [row.source, row]))
  const errors = [...index.diagnostics, ...validateModuleStructure(index.entries, index.repoId)].map(d => `${d.path ?? ''}: ${d.message}`)
  if (absorbed.size !== rows.length) errors.push('Duplicate Note absorption source')
  for (const row of rows) {
    if (existsSync(row.source)) errors.push('Absorbed source remains: ' + row.source)
    const { path, id } = resolveNoteSurvivor(row, relocations, absorbed)
    const survivor = index.entries.find(e => e.relPath === path)
    if (survivor?.note?.meta.id !== id) errors.push('Absorption survivor missing/changed: ' + path)
  }
  function checkIdentity(row) {
    const resolved = currentPath(row.target)
    const absorption = absorbed.get(resolved)
    if (absorption) {
      if (absorption.id !== row.id || absorption.created !== row.created) errors.push('Absorption identity mismatch: ' + row.target)
      return
    }
    const entry = index.entries.find(e => e.relPath === resolved)
    if (entry?.note?.meta.id !== row.id || entry?.note?.meta.created !== row.created) errors.push('Identity/date changed: ' + row.target)
  }
  for (const row of inventory.sources) {
    if (existsSync(row.source)) errors.push('Old source remains: ' + row.source)
    checkIdentity(row)
  }
  for (const row of migrations.sources) {
    checkIdentity(row)
    if (row.source !== row.target && existsSync(row.source)) errors.push('Relocated source remains: ' + row.source)
  }
  for (const entry of index.entries) {
    const deferred = inventory.deferred.find(row => row.path === entry.relPath)
    if (deferred) {
      if (sha256HexBytes(readFileSync(entry.absPath ?? entry.relPath)) !== deferred.sha256) errors.push('Protected source changed: ' + entry.relPath)
      continue
    }
    if (entry.note?.meta.schema !== 'harness-note/2') errors.push('Unmigrated source: ' + entry.relPath)
    for (const d of entry.diagnostics) errors.push(entry.relPath + ': ' + d.message)
  }
  const checked = checkNotes(root)
  errors.push(...checked.errors)
  const protectedUris = new Set(index.entries.filter(entry => inventory.deferred.some(row => row.path === entry.relPath)).map(entry => `note://${index.repoId}/${entry.note?.meta.id}`))
  for (const diagnostic of index.readDiagnostics) {
    if (diagnostic.code === 'NOT_READY' && diagnostic.message.startsWith('repository not bound in this index: ')) continue
    // The link checker above verifies the exact protected hash and migration target.
    if (diagnostic.code === 'NOT_FOUND' && protectedUris.has(diagnostic.path)
      && inventory.sources.some(row => diagnostic.message === `Note target missing from complete scan: ${row.source}` && existsSync(currentPath(row.target)))) continue
    errors.push(`${diagnostic.path ?? ''}: ${diagnostic.message}`)
  }
  for (const error of errors) console.error(error)
  console.log(`${index.entries.filter(entry => entry.note?.meta.schema === 'harness-note/2').length} maintained v2 documents; ${inventory.sources.length} originally migrated sources; ${protectedUris.size} remaining protected files; ${errors.length} errors; ${index.readDiagnostics.length} read-side diagnostics.`)
  process.exitCode = errors.length ? 1 : 0
}
