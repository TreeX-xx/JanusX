// Note: .agents/notes/plugins/automations/automation-platform.md
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, parse } from 'node:path'
import type { AutomationCursor, FolderRange, TargetPreview } from '../../shared/automations'
import { directoryEntries } from '../platform/directory-entries'
import type { ReviewContext } from './git'

// Only hashes persist between runs. File contents live in the private model input for this run.
export type FolderCursor = AutomationCursor & { hashes?: Record<string, string> }
const ignoredDirectories = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'target', 'coverage', '__pycache__', 'venv', 'secrets'])
const sensitive = /(^|[._-])(credentials?|secrets?|passwords?|tokens?|private[_-]?key|id_rsa|id_ed25519|kubeconfig|keychain|env)([._-]|$)/i
const textFile = /^(?:readme|license|makefile|dockerfile|.+\.(?:txt|md|mdx|markdown|rst|adoc|tex|csv|tsv|json|jsonl|toml|ya?ml|xml|ini|conf|log|html?|css|scss|less|vue|svelte|[cm]?[jt]sx?|py|rb|php|go|rs|java|kt|swift|scala|dart|lua|c|cpp|cc|h|hpp|cs|sql|graphql|sh|bash|zsh|ps1|bat|r))$/i
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const MAX_FILE_BYTES = 100_000
const MAX_REVIEW_BYTES = 500_000
const MAX_REVIEW_FILES = 200
const MAX_SCAN_BYTES = 64 * 1024 * 1024

export async function resolveFolder(registered: string) {
  if (!isAbsolute(registered) || registered.includes('://')) throw new Error('A registered local folder is required')
  const root = await realpath(registered)
  if (parse(root).root === root || !(await stat(root)).isDirectory()) throw new Error('Select a local folder below the filesystem root')
  return root
}

export function applyChanges(previous: FolderCursor['hashes'], folder: FolderRange) {
  const next = new Map(Object.entries(previous ?? {}))
  for (const item of folder.changes) {
    if (item.kind === 'deleted') next.delete(item.path)
    else if (item.hash) next.set(item.path, item.hash)
    else throw new Error('Missing folder fingerprint')
  }
  return Object.fromEntries(next)
}

// Check the opened handle against the inspected file, including on platforms without O_NOFOLLOW.
async function readText(path: string, signal: AbortSignal) {
  const before = await lstat(path)
  if (!before.isFile() || before.nlink !== 1 || before.size > MAX_FILE_BYTES || await realpath(path) !== path) return
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const opened = await file.stat()
    if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.nlink !== 1 ||
      opened.size !== before.size || await realpath(path) !== path) throw new Error('Folder changed during scan')
    const data = Buffer.alloc(opened.size)
    let offset = 0
    while (offset < data.length) {
      signal.throwIfAborted()
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset)
      if (!bytesRead) throw new Error('File changed during scan')
      offset += bytesRead
    }
    const after = await file.stat()
    if (after.mtimeMs !== opened.mtimeMs || after.size !== opened.size) throw new Error('File changed during scan')
    return data
  } finally { await file.close() }
}

export async function folderRange(root: string, cursor: FolderCursor, signal: AbortSignal): Promise<{ preview: TargetPreview; context: ReviewContext }> {
  const previous = new Map(Object.entries(cursor.hashes ?? {}))
  const folder: FolderRange = { changes: [], remaining: 0, excluded: 0 }
  const contents: Record<string, string> = Object.create(null)
  let entries = 0, scanned = 0, bytes = 0
  const candidates: string[] = []
  const visit = async (directory: string, prefix: string, depth: number) => {
    signal.throwIfAborted()
    if (await realpath(directory) !== directory) throw new Error('Folder identity changed')
    if (depth > 64) throw new Error('folder_limit: choose a shallower folder')
    for await (const entry of await directoryEntries(directory)) {
      signal.throwIfAborted()
      if (++entries > 20_000) throw new Error('folder_limit: choose a smaller folder')
      const name = entry.name, relative = prefix + name
      if (name.startsWith('.') || sensitive.test(name) || entry.isSymbolicLink() || relative.length > 1024 || /[\x00-\x1f]/.test(name)) {
        folder.excluded++
      } else if (entry.isDirectory() && !ignoredDirectories.has(name.toLowerCase())) {
        await visit(join(directory, name), relative + '/', depth + 1)
      } else if (entry.isFile() && textFile.test(name)) candidates.push(relative)
      else folder.excluded++
    }
  }
  await visit(root, '', 0)
  // Make batch selection independent of directory enumeration order.
  for (const path of candidates.sort()) {
    signal.throwIfAborted()
    const old = previous.get(path)
    previous.delete(path)
    const data = await readText(join(root, path), signal)
    if (!data) { folder.excluded++; continue }
    scanned += data.length
    if (scanned > MAX_SCAN_BYTES) throw new Error('folder_limit: choose a smaller folder')
    const digest = hash(data)
    if (digest === old) continue
    const text = data.toString('utf8')
    if (text.includes('\0') || text.includes('\ufffd') || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) {
      folder.excluded++; continue
    }
    if (folder.changes.length >= MAX_REVIEW_FILES || bytes + data.length > MAX_REVIEW_BYTES) {
      folder.remaining++; continue
    }
    bytes += data.length
    contents[path] = text
    folder.changes.push({ path, kind: old ? 'modified' : 'added', hash: digest })
  }
  for (const path of previous.keys()) {
    if (folder.changes.length >= MAX_REVIEW_FILES) { folder.remaining++; continue }
    folder.changes.push({ path, kind: 'deleted' })
  }
  signal.throwIfAborted()
  const files = folder.changes.map(item => item.path)
  const head = files.length ? hash(JSON.stringify([cursor.commit, folder.changes])) : cursor.commit
  const preview = { root, head, base: cursor.commit, files, noChanges: !files.length, folder }
  const text = JSON.stringify({ changes: folder.changes.map(({ path, kind }) => ({ path, kind })), contents })
  return { preview, context: { ...preview, text, contents, skipped: [] } }
}
