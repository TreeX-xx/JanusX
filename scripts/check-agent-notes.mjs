// Legacy Note validation for compatibility tests and historical audits. See weave:blueprint-documents-legacy-reader
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseNote, validateNote, splitFrontmatter } from '@janus-agent/harness-core'
import { claimsHarnessSchema, sha256HexBytes } from '@janus-agent/harness-node'
import { markdownDestinations, relativeLinkTarget } from './migrate-agent-notes.mjs'
import { readNoteRelocations, resolveNoteRelocation } from './note-relocations.mjs'

export const LIFECYCLES = ['proposed', 'implemented', 'rejected', 'archived']
export const CLASSES = ['feature', 'bug-fix', 'architecture', 'process', 'testing', 'simplification']

// Grandfathered history: literal version pins predate the mechanical gate.
// Clean at S9 cutover; new notes must not add entries here.
export const VERSION_ALLOWLIST = new Set([
  'implemented/bug-fix/2026-09-14-adhoc-shell-parity.md',
  'implemented/process/2026-09-17-github-maintenance.md',
])

const FILENAME_RE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.md$/
const PAT_PARENT_CHILD = /\b(parent|child)\s*(#\d+|\d+\.\d+|no\.?\s*\d+|§\s*\d+)/i
const PAT_PR = /\bPR\s*#?\d+/
const PAT_VERSION = /\bv\d+(\.\d+)+/i

const REQUIRED_BY_LIFECYCLE = {
  proposed: ['## Problem', '## Proposal', '## Alternatives considered', '## Acceptance criteria', '## Risks'],
  implemented: ['## Problem', '## Decision', '## Alternatives considered', '## Consequences'],
  rejected: ['## Problem', '## Proposal', '## Alternatives considered', '## Acceptance criteria', '## Risks'],
  archived: null, // frozen read-only: shape not re-checked
}

const FORBIDDEN_BY_LIFECYCLE = {
  implemented: ['## Proposal', '## Plan', '## Acceptance criteria'],
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name)
    if (entry.isDirectory()) walk(p, out)
    else if (entry.isFile() && entry.name.endsWith('.md')) out.push(p)
  }
  return out
}

function isHarnessNote(text) {
  return claimsHarnessSchema(text)
}

function parseSections(text) {
  const sections = []
  for (const line of text.split('\n')) {
    const m = line.match(/^(#{2,3})\s+(.+?)\s*$/)
    if (m) sections.push(m[2].trim())
  }
  return sections
}

// Fixed pre-organization defects, pinned to Note identity and exact target.
export const PREEXISTING_LINKS = new Map([])
function checkLinks(root, relPath, body, id, errors, diagnostics, relocations) {
  for (const link of markdownDestinations(body)) {
    let target
    try { target = relativeLinkTarget(root, relPath, link.destination) }
    catch { errors.push(relPath + ': invalid relative link ' + link.destination); continue }
    if (!target) continue
    const local = relative(resolve(root), target).replaceAll('\\', '/')
    if (local === '..' || local.startsWith('../')) {
      diagnostics.push({ code: existsSync(target) ? 'external-link' : 'unresolved-external-link', path: relPath, destination: link.destination, target: local })
      continue
    }
    if (!existsSync(target)) {
      const inventoryPath = join(root, 'docs/migrations/note-v2.json')
      const inventory = existsSync(inventoryPath) ? JSON.parse(readFileSync(inventoryPath, 'utf8')) : null
      const protectedSource = inventory?.deferred?.find(row => row.path === relPath)
      const moved = inventory?.sources?.find(row => row.source === local)
      const targetPath = moved && resolveNoteRelocation(moved.target, relocations)
      const targetFile = targetPath && join(root, targetPath)
      const targetNote = targetFile && existsSync(targetFile) ? parseNote(readFileSync(targetFile, 'utf8')) : null
      if (protectedSource && moved && targetNote?.meta.id === moved.id && targetNote?.meta.created === moved.created && sha256HexBytes(readFileSync(join(root, relPath))) === protectedSource.sha256) {
        diagnostics.push({ code: 'protected-migrated-link', path: relPath, destination: link.destination, target: targetPath, reason: 'Original dirty source is preserved; repair this link when its owner resumes editing.' })
        continue
      }
      const reason = PREEXISTING_LINKS.get(id + ':' + local)
      if (reason) diagnostics.push({ code: 'known-broken-link', path: relPath, destination: link.destination, target: local, reason })
      else errors.push(relPath + ': broken relative link ' + link.destination)
    }
  }
}

export function checkNotes(root = process.cwd()) {
  root = resolve(root)
  const notesDir = join(root, '.agents', 'notes')
  const errors = []
  const diagnostics = []
  const relocations = readNoteRelocations(root)
  let harnessChecked = 0
  const identities = new Set()
  if (!existsSync(notesDir)) return { errors: ['missing .agents/notes directory'], checked: 0, harnessChecked: 0, diagnostics }

  const files = walk(notesDir)
  for (const f of files) {
    if (f.endsWith('INDEX.md')) {
      errors.push(`${rel(root, f)}: INDEX.md is forbidden (paths are the index)`)
      continue
    }
  }

  let checked = 0
  for (const file of files) {
    const relPath = rel(root, file)
    if (!relPath.startsWith('.agents/notes/')) continue
    const rest = relPath.slice('.agents/notes/'.length)
    const parts = rest.split('/')
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')

    if (isHarnessNote(text)) {
      harnessChecked++
      try {
        const parsed = parseNote(text)
        for (const diagnostic of validateNote(parsed)) errors.push(relPath + ': ' + diagnostic.message)
        if (identities.has(parsed.meta.id)) errors.push(relPath + ': duplicate Note identity ' + parsed.meta.id)
        identities.add(parsed.meta.id)
        checkLinks(root, relPath, splitFrontmatter(text).body, parsed.meta.id, errors, diagnostics, relocations)
      } catch (error) { errors.push(relPath + ': ' + error.message) }
      continue
    }

    if (parts.length !== 3) {
      errors.push(`${relPath}: path depth must be .agents/notes/{lifecycle}/{class}/file.md`)
      continue
    }
    const [lifecycle, cls, name] = parts
    if (!LIFECYCLES.includes(lifecycle)) {
      errors.push(`${relPath}: unknown lifecycle ${lifecycle}`)
      continue
    }
    if (!CLASSES.includes(cls)) {
      errors.push(`${relPath}: unknown class ${cls}`)
      continue
    }
    const fm = name.match(FILENAME_RE)
    if (!fm) {
      errors.push(`${relPath}: filename must be yyyy-mm-dd-topic.md`)
      continue
    }
    const [, y, mo, d] = fm
    const dt = new Date(Number(y), Number(mo) - 1, Number(d))
    if (dt.getFullYear() !== Number(y) || dt.getMonth() !== Number(mo) - 1 || dt.getDate() !== Number(d)) {
      errors.push(`${relPath}: filename date is not a real calendar date`)
    }

    checked += 1
    const lines = text.split('\n')

    // Header three lines.
    if (!lines[0]?.startsWith('# Agent Note:') || !lines[0].slice('# Agent Note:'.length).trim() || /<title>/.test(lines[0])) {
      errors.push(`${relPath}: line 1 must be '# Agent Note: <title>'`)
    }
    if (lines[1] !== '') errors.push(`${relPath}: line 2 must be blank`)
    const statusLine = lines[2] ?? ''
    if (!statusLine.startsWith('Status:')) errors.push(`${relPath}: line 3 must be a single Status: line`)

    // Status-folder match (archived is frozen: original status preserved).
    if (lifecycle !== 'archived') {
      const status = statusLine.slice('Status:'.length).trim()
      if (lifecycle === 'proposed' && status !== 'proposed') errors.push(`${relPath}: Status must be 'proposed'`)
      if (lifecycle === 'implemented' && status !== 'implemented') errors.push(`${relPath}: Status must be 'implemented'`)
      if (lifecycle === 'rejected' && !/^rejected\s+—\s+.+/.test(status)) {
        errors.push(`${relPath}: Status must be 'rejected — <one-line reason>'`)
      }
    }

    // ## Problem first.
    const sections = parseSections(text)
    const h2 = sections.filter((s) => text.includes(`## ${s}`))
    if (h2[0] !== 'Problem') errors.push(`${relPath}: ## Problem must be the first section`)

    // Required / forbidden sections.
    const required = REQUIRED_BY_LIFECYCLE[lifecycle]
    if (required) {
      for (const r of required) {
        if (!text.includes(r)) errors.push(`${relPath}: missing required section ${r}`)
      }
    }
    for (const fsec of FORBIDDEN_BY_LIFECYCLE[lifecycle] ?? []) {
      if (text.includes(fsec)) errors.push(`${relPath}: forbidden section ${fsec} in implemented/`)
    }
    if (lifecycle !== 'archived' && !text.includes('## Alternatives considered')) {
      errors.push(`${relPath}: missing ## Alternatives considered`)
    }

    checkLinks(root, relPath, text, null, errors, diagnostics, relocations)

    // Provenance pins: no Parent/Child numbers, PR numbers, version pins.
    const body = lines.slice(3).join('\n')
    if (lifecycle === 'implemented') {
      if (PAT_PARENT_CHILD.test(body)) errors.push(`${relPath}: implemented/ must not reference Parent/Child numbers`)
      if (PAT_PR.test(body)) errors.push(`${relPath}: implemented/ must not reference PR numbers`)
      const short = relPath.slice('.agents/notes/'.length)
      if (!VERSION_ALLOWLIST.has(short) && PAT_VERSION.test(body)) {
        errors.push(`${relPath}: implemented/ must not pin v<digit> versions (provenance lives in the commit)`)
      }
    }
  }

  return { errors, checked, harnessChecked, diagnostics }
}

function rel(root, abs) {
  const r = abs.replace(/\\/g, '/')
  const b = root.replace(/\\/g, '/')
  return r.startsWith(b) ? r.slice(b.length).replace(/^\//, '') : r
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Preserve the old CLI while the exported checker covers legacy fixtures.
  const { checkWeave } = await import('./check-weave.mjs')
  await checkWeave()
}
