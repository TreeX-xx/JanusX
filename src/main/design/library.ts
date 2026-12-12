// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { randomBytes, randomUUID } from 'node:crypto'
import { readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DesignEntry } from '../../shared/ipc/design'
import { workspaceStateStore } from '../storage/service'
import { projectDesignSource } from './project'

// The record filename is its identity. Older records used the original source path's SHA-256.
async function records(dir: string) {
  const files = await readdir(dir, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  const result = new Map<string, { file: string; entry: DesignEntry }>()
  for (const file of files) {
    if (!file.isFile() || !/^[a-f0-9]{64}\.json$/.test(file.name)) continue
    const content = await readFile(join(dir, file.name), 'utf8')
    try {
      const entry = JSON.parse(content)
      if (entry && typeof entry.name === 'string' && typeof entry.source === 'string' && typeof entry.updated === 'string' && Number.isFinite(Date.parse(entry.updated))) {
        result.set(entry.source, { file: join(dir, file.name), entry: { name: entry.name, source: entry.source, updated: entry.updated } })
      }
    } catch { /* Ignore a malformed record without hiding the rest of the library. */ }
  }
  return result
}

async function writeEntry(file: string, entry: DesignEntry) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(entry), { flag: 'wx' })
    await rename(tmp, file)
  } finally { await rm(tmp, { force: true }) }
  return entry
}

export function listDesigns(root: string) {
  return workspaceStateStore().withDesignDirectory(root, false, async dir =>
    [...(await records(dir)).values()].map(row => row.entry).sort((a, b) => b.updated.localeCompare(a.updated)))
}

export async function saveDesign(root: string, target: string, title: string, canSave?: () => boolean) {
  const name = typeof title === 'string' && title.trim().slice(0, 160)
  if (!name) throw new Error('Enter a design name.')
  const source = await projectDesignSource(root, target)
  return workspaceStateStore().withDesignDirectory(root, true, async dir => {
    const existing = (await records(dir)).get(source)
    if (canSave && !canSave()) throw new Error('Design session closed.')
    const file = existing?.file ?? join(dir, randomBytes(32).toString('hex') + '.json')
    return writeEntry(file, { source, name, updated: new Date().toISOString() })
  })
}

export function relinkDesign(root: string, source: string, replacement: string) {
  return workspaceStateStore().withDesignDirectory(root, false, async dir => {
    const items = await records(dir)
    const old = items.get(source)
    if (!old) throw new Error('DESIGN_ENTRY_GONE')
    if (source !== replacement && items.has(replacement)) throw new Error('DESIGN_ALREADY_SAVED')
    return writeEntry(old.file, { ...old.entry, source: replacement, updated: new Date().toISOString() })
  })
}

export function removeDesign(root: string, source: string) {
  return workspaceStateStore().withDesignDirectory(root, false, async dir => {
    const row = (await records(dir)).get(source)
    if (row) await rm(row.file, { force: true })
  })
}
