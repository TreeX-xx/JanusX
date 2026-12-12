// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { z } from 'zod'
import { workspaceStateStore } from '../storage/service'
import { boardSettings, DesignCommandError, type LibraryCommand } from './commands'
import { collectFiles, designFiles, digest, ensureFolder, inside, type Files, type Snapshot } from './files'
import { isProjectPage } from '../../shared/design/targets'

const version = z.object({
  id: z.string().uuid(), name: z.string().max(100), created: z.string(),
  files: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)), external: z.array(z.string()),
})
const stateSchema = z.object({
  versions: z.array(version), boards: z.array(z.object({ name: z.string().min(1).max(100), settings: boardSettings })),
})
type Version = z.infer<typeof version>
type State = z.infer<typeof stateSchema>
export type HistoryCommand = Extract<LibraryCommand, { action: 'history' | 'assets' | 'checkpoint' | 'restore' | 'diff' | 'boards' | 'fork' | 'bundle' }>
const conflict = () => new DesignCommandError('Files changed. Check history and checkpoint the current design first.')
const hashes = (files: Snapshot) => Object.fromEntries([...files].map(([name, file]) => [name, file.hash]).sort(([a], [b]) => a.localeCompare(b)))
function revision(state: State, id: string) {
  const found = state.versions.find(v => v.id === id)
  if (!found) throw new DesignCommandError('Unknown design revision.')
  return found
}
async function readVersion(dir: string, item: Version) {
  const files: Snapshot = new Map()
  for (const [name, hash] of Object.entries(item.files)) {
    const bytes = await readFile(join(dir, hash))
    if (digest(bytes) !== hash) throw new DesignCommandError('Damaged design checkpoint.')
    files.set(name, { bytes, hash })
  }
  return files
}
async function save(dir: string, state: State) {
  await mkdir(dir, { recursive: true })
  const temp = join(dir, randomUUID())
  try {
    await writeFile(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600 })
    await rename(temp, join(dir, 'index.json'))
  } finally { await rm(temp, { force: true }) }
}
async function checkpoint(dir: string, state: State, data: Awaited<ReturnType<typeof collectFiles>>, name: string, force = false) {
  const files = hashes(data.files)
  if (!force && JSON.stringify(state.versions[0]?.files) === JSON.stringify(files)) return state.versions[0]
  await mkdir(dir, { recursive: true })
  const known = new Set(state.versions.flatMap(v => Object.values(v.files)))
  for (const { bytes, hash } of data.files.values()) {
    if (known.has(hash)) continue
    await writeFile(join(dir, hash), bytes, { flag: 'wx', mode: 0o600 }).catch(async (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST' || digest(await readFile(join(dir, hash))) !== hash) throw e
    })
  }
  const item = { id: randomUUID(), name, created: new Date().toISOString(), files, external: data.external }
  state.versions.unshift(item)
  const removed = state.versions.splice(50)
  await save(dir, state)
  if (removed.length) {
    await rm(join(dir, removed[0].id + '.jpg'), { force: true }).catch(() => { })
    const used = new Set(state.versions.flatMap(v => Object.values(v.files)))
    for (const file of Object.values(removed[0].files)) if (!used.has(file)) await rm(join(dir, file), { force: true }).catch(() => { })
  }
  return item
}

// Stage and validate the complete set before touching an existing file. Roll back partial writes.
async function restore(design: Files, current: Snapshot, target: Snapshot, active: () => boolean) {
  if (!design.owned) throw new DesignCommandError('Shared project sources are read-only. Fork the revision to a new folder.')
  const staged: Array<{ path: string; temp: string; before?: Buffer; hash: string }> = []
  const applied: typeof staged = []
  try {
    for (const [name, { bytes, hash }] of target) {
      const before = current.get(name)
      if (before?.hash === hash) continue
      const path = join(design.directory, name)
      if (!inside(design.directory, path)) throw conflict()
      if (dirname(path) !== design.directory) await ensureFolder(design.directory, dirname(path))
      if (await realpath(dirname(path)) !== dirname(path)) throw conflict()
      const temp = path + '.' + randomUUID() + '.tmp'
      const existing = await lstat(path).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') throw e })
      if (existing && (!existing.isFile() || digest(await readFile(path)) !== (before?.hash ?? hash))) throw conflict()
      if (!existing && before) throw conflict()
      if (existing && !before) continue
      staged.push({ path, temp, before: before?.bytes, hash })
      await writeFile(temp, bytes, { flag: 'wx', mode: existing?.mode ?? 0o600 })
    }
    for (const item of staged) {
      if (!active() || await realpath(dirname(item.path)) !== dirname(item.path)) throw conflict()
      if (item.before) {
        if (digest(await readFile(item.path)) !== digest(item.before)) throw conflict()
        await rename(item.temp, item.path)
      } else await writeFile(item.path, await readFile(item.temp), { flag: 'wx' })
      applied.push(item)
    }
  } catch (error) {
    for (const item of applied.reverse()) {
      if (digest(await readFile(item.path)) !== item.hash) continue
      if (item.before) await writeFile(item.path, item.before)
      else await rm(item.path)
    }
    throw error
  } finally {
    for (const item of staged) await rm(item.temp, { force: true })
  }
}

export async function history(root: string, design: Files, command: HistoryCommand, active: () => boolean,
  view: { thumbnail?: string; includeThumbnails?: boolean } = {}) {
  const write = ['checkpoint', 'restore'].includes(command.action) || (command.action === 'boards' && !!command.name)
  return workspaceStateStore().withDesignDirectory(design.independent ? design.directory : root, write, async base => {
    const dir = join(base, 'history', digest(design.source))
    const state = await readFile(join(dir, 'index.json'), 'utf8').then(data => stateSchema.parse(JSON.parse(data)))
      .catch((e: NodeJS.ErrnoException): State => { if (e.code !== 'ENOENT') throw e; return { versions: [], boards: [] } })
    if (!active()) throw conflict()
    if (command.action === 'boards') {
      const { name, settings, remove } = command
      if (name) {
        const next = state.boards.filter(b => b.name !== name)
        if (settings && !remove) next.push({ name, settings })
        else if (!remove || settings || next.length === state.boards.length) throw new DesignCommandError('Invalid board change.')
        if (next.length > 12) throw new DesignCommandError('Use up to 12 boards per design.')
        state.boards = next
        await save(dir, state)
      }
      return { boards: state.boards }
    }
    if (command.action === 'history') {
      const versions = await Promise.all(state.versions.map(async ({ id, name, created, files }, index) => {
        const image = view.includeThumbnails && index < 12
          ? await readFile(join(dir, id + '.jpg')).catch(() => null) : null
        return { id, name, created, count: Object.keys(files).length, thumbnail: image ? 'data:image/jpeg;base64,' + image.toString('base64') : undefined }
      }))
      return { restorable: design.owned, versions, boards: state.boards }
    }
    if (command.action === 'diff') {
      const before = await readVersion(dir, revision(state, command.from))
      const after = await readVersion(dir, revision(state, command.to))
      const changes = []
      let remaining = 64000
      for (const file of new Set([...before.keys(), ...after.keys()])) {
        const a = before.get(file), b = after.get(file)
        if (a?.hash === b?.hash) continue
        const kind = !a ? 'added' : !b ? 'removed' : 'modified'
        const patch = remaining > 0 && /\.(?:[cm]?[jt]sx?|vue|html?|css|json)$/i.test(file)
          && (a?.bytes.length ?? 0) + (b?.bytes.length ?? 0) < 128000
          ? createTwoFilesPatch(file, file, a?.bytes.toString() ?? '', b?.bytes.toString() ?? '', '', '', { context: 2, timeout: 50 })?.slice(0, remaining) : undefined
        remaining -= patch?.length ?? 0
        changes.push({ file, kind, patch })
      }
      return { changes }
    }
    if (command.action === 'fork' || command.action === 'bundle') {
      if (!command.revision) return collectFiles(design)
      const item = revision(state, command.revision)
      return { files: await readVersion(dir, item), external: item.external }
    }
    const current = await collectFiles(design)
    if (!active()) throw conflict()
    if (command.action === 'checkpoint') {
      const item = await checkpoint(dir, state, current, command.name ?? 'Auto', !!command.name)
      const { thumbnail } = view
      if (thumbnail && thumbnail.length <= 100000 && thumbnail.startsWith('data:image/jpeg;base64,')) {
        await writeFile(join(dir, item.id + '.jpg'), Buffer.from(thumbnail.slice(23), 'base64'), { flag: 'wx', mode: 0o600 }).catch(() => { })
      }
      return item
    }
    if (command.action !== 'restore') throw conflict()
    if (state.versions[0]?.id !== command.expected || JSON.stringify(hashes(current.files)) !== JSON.stringify(state.versions[0].files)) throw conflict()
    const target = revision(state, command.revision)
    await restore(design, current.files, await readVersion(dir, target), active)
    return checkpoint(dir, state, await collectFiles(design), 'Restore ' + target.id.slice(0, 8))
  })
}

// Share one watcher per open design. Never watch a whole checkout or a project's shared component tree.
const watchers = new Map<string, { leases: Set<string>; watcher: FSWatcher; flush: () => void; timer?: ReturnType<typeof setTimeout> }>()
export async function watchDesign(root: string, source: string, lease: string, alive: () => boolean) {
  if (isProjectPage(source)) return
  const design = await designFiles(root, source)
  if (!design.owned || !alive()) return
  const key = JSON.stringify([design.directory, source])
  const prior = watchers.get(key)
  if (prior) { prior.leases.add(lease); return }
  const take = (closing = false) => history(root, design, { action: 'checkpoint', source }, () => closing || watchers.get(key) === entry).catch(() => { })
  const entry: NonNullable<ReturnType<typeof watchers.get>> = {
    leases: new Set([lease]), flush: () => { void take(true) }, watcher: watch(design.directory, { persistent: false, recursive: true }, (_event, name) => {
      if (name && (name.endsWith('.tmp') || !inside(design.directory, join(design.directory, name)))) return
      clearTimeout(entry.timer)
      entry.timer = setTimeout(() => { entry.timer = undefined; void take() }, 1000)
    }),
  }
  entry.watcher.on('error', () => { clearTimeout(entry.timer); entry.watcher.close(); watchers.delete(key) })
  watchers.set(key, entry)
  void take()
}
export function unwatchDesign(lease: string) {
  for (const [key, entry] of watchers) if (entry.leases.delete(lease) && !entry.leases.size) {
    if (entry.timer) { clearTimeout(entry.timer); entry.flush() }
    entry.watcher.close()
    watchers.delete(key)
  }
}
