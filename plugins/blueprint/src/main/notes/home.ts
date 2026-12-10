// Note: .agents/notes/blueprint/requirements/blueprint-performance.md
import { open, stat } from 'node:fs/promises'
import { parseNote, readMarkdownView, splitFrontmatter, validateNote, type ParsedNote } from '@janus-agent/harness-core'
import { assertAssetPath, claimsHarnessSchema, listNoteFiles, readHarnessIdentity, readNoteFile, SUPPORTED_HARNESS_PROFILE, toNoteDoc, type ScannedFile } from '@janus-agent/harness-node'
import type { BlueprintHome, NoteSource } from '../../shared/graph-opening'
import { projectGraph } from './note-to-blueprint'

const rootPage = '.agents/notes/module.md'
const maxSourceBytes = 512 * 1024

/** Inspect identity and ownership only. Bodies displayed on the canvas still pass the full parser. */
async function readMembership(root: string, file: ScannedFile): Promise<ParsedNote['meta'] | undefined> {
  await assertAssetPath(root, file.relPath)
  const handle = await open(file.absPath, 'r')
  try {
    const buffer = Buffer.alloc(16 * 1024)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const prefix = buffer.toString('utf8', 0, bytesRead)
    if (!/^\uFEFF?---\s*\r?\n/.test(prefix)) return
    const { fmText } = splitFrontmatter(prefix)
    if (!claimsHarnessSchema('---\n' + fmText + '\n---\n')) return
    try { return JSON.parse(fmText) }
    catch {
      // Non-JSON YAML uses the installed Harness parser and the original source.
      if ((await handle.stat()).size > maxSourceBytes) throw new Error('Read through the full index')
      return parseNote((await readNoteFile(file.absPath)).text).meta
    }
  } finally { await handle.close() }
}

/** Read-only home scope. Every claimed identity is checked for ambiguity across the checkout. */
export class BlueprintHomeReader {
  private cached = new Map<string, Map<string, NoteSource>>()

  async read(root: string, repoName: string, signal: AbortSignal): Promise<BlueprintHome | null> {
    const identity = await readHarnessIdentity(root)
    if (!identity.repoId || !identity.profileKey || JSON.parse(identity.profileKey).digest !== SUPPORTED_HARNESS_PROFILE.digest) return null
    const { files, complete } = await listNoteFiles(root)
    if (!complete || !files.some(file => file.relPath === rootPage)) return null
    const members = new Map<ScannedFile, ParsedNote['meta']>(), ids = new Set<string>(), paths = new Set<string>()
    let projectId: string | undefined
    for (let start = 0; start < files.length; start += 24) {
      signal.throwIfAborted()
      const batch = files.slice(start, start + 24)
      const metadata = await Promise.all(batch.map(file => readMembership(root, file)))
      for (const [i, file] of batch.entries()) {
        const path = file.relPath.toLowerCase()
        if (paths.has(path)) return null
        paths.add(path)
        const meta = metadata[i]
        if (!meta) continue
        if (meta.schema !== 'harness-note/2' || typeof meta.id !== 'string' || ids.has(meta.id)) return null
        ids.add(meta.id)
        if (meta.role === 'project') {
          if (file.relPath !== rootPage || meta.kind !== 'module' || meta.parent) return null
          projectId = meta.id
        }
        members.set(file, meta)
      }
    }
    if (!projectId) return null
    const projectUri = `note://${identity.repoId}/${projectId}`
    // Multiple roots, broken ancestry and legacy architecture tags need the complete projection.
    const parents = new Map<string, string | undefined>()
    for (const meta of members.values()) {
      if (meta.kind !== 'module') {
        if (meta.tags?.some(tag => tag === 'architecture:project' || tag === 'architecture:module')) return null
        continue
      }
      if (meta.moduleState === 'retired' || meta.lifecycle === 'archived' || meta.lifecycle === 'rejected') continue
      if (meta.relations?.some(edge => edge.type === 'parent' && edge.target !== meta.parent)) return null
      parents.set(`note://${identity.repoId}/${meta.id}`, meta.parent)
    }
    if (!parents.has(projectUri)) return null
    const connected = new Set([projectUri])
    for (const uri of parents.keys()) {
      const trail = new Set<string>()
      let cursor: string | undefined = uri
      while (cursor && !connected.has(cursor) && !trail.has(cursor)) { trail.add(cursor); cursor = parents.get(cursor) }
      if (!cursor || !connected.has(cursor)) return null
      for (const member of trail) connected.add(member)
    }
    const home = [...members].filter(([, meta]) => meta.id === projectId || (meta.kind === 'module' ? meta.parent : meta.module) === projectUri)
    if (home.length > 64) return null
    let size = 0
    const previous = this.cached.get(root), current = new Map<string, NoteSource>()
    const sources: Record<string, NoteSource> = {}, entries = []
    for (const [file, meta] of home) {
      signal.throwIfAborted()
      size += (await stat(file.absPath)).size
      if (size > maxSourceBytes) return null
      const data = await readNoteFile(file.absPath)
      let source = previous?.get(file.relPath)
      if (!source || source.sha256 !== data.sha256) {
        const note = parseNote(data.text)
        if (validateNote(note).length) return null
        source = { note, raw: data.text, relPath: file.relPath, sha256: data.sha256, matchesSnapshot: true, view: readMarkdownView(note.body) }
      }
      const checked = source.note.meta
      if (checked.id !== meta.id || checked.schema !== meta.schema || checked.kind !== meta.kind || checked.role !== meta.role || checked.parent !== meta.parent || checked.module !== meta.module) return null
      sources[checked.id] = source
      current.set(file.relPath, source)
      entries.push({ doc: toNoteDoc(source.note), relPath: file.relPath, sha256: data.sha256 })
    }
    this.cached.delete(root)
    if (this.cached.size >= 4) this.cached.delete(this.cached.keys().next().value!)
    this.cached.set(root, current)
    const blueprint = projectGraph({ repoId: identity.repoId, repoName, entries, revision: 0 }, root)
    for (const node of Object.values(blueprint.nodes)) if (node.note) node.note = { ...node.note, body: undefined, sections: [] }
    return { blueprint, sources }
  }
}
