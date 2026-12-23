import { randomUUID } from 'node:crypto'
import { win32 } from 'node:path'
import { z } from 'zod'
import { maxFileBytes, pageSize, transferLimit, type Directory, type DocumentPreview } from '../shared'
import { directoryScript, desktopScript, searchScript, statScript } from './directory-scripts'
import { fileScript } from './files'
import { digest, fail } from './policy'
import { preview, previewLimit } from './preview'
import type { Shell } from './ssh'

const listing = z.object({
  limited: z.boolean().optional(),
  total: z.number().int().min(0).max(10000), skipped: z.number().nonnegative().int(),
  entries: z.array(z.object({
    name: z.string().min(1).max(255), folder: z.boolean(),
    size: z.number().int().safe().nonnegative(), modified: z.number().int().safe(),
  }).strict()).max(pageSize),
}).strict()
const fileStat = z.object({
  size: z.number().int().min(0).max(transferLimit), version: z.string().regex(/^[a-f0-9]{64}$/),
}).strict()

export function allowedName(name: string) {
  return name.length <= 255 && /^[\p{L}\p{N}_([][\p{L}\p{N}\p{M} _.,@+()[\]#&'!-]*$/u.test(name)
    && !/[ .]$/.test(name)
    && !/^(?:aux|prn|con|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)
    && !/(?:^|[_. -])(?:passwords?|credentials?|secrets?|tokens?|id_rsa|authorized_keys|private[_-]?key|janusx-[a-f0-9-]{36})(?:[_. -]|$)/i.test(name)
    && !/^(?:AppData|Start Menu|Startup|System Volume Information)$/i.test(name)
}
export function rootPath(input: string) {
  const path = input.replaceAll('/', '\\').replace(/\\$/, '')
  if (path.length > 220 || !/^[a-z]:\\/i.test(path) || /^(?:[a-z]:\\)(?:windows|program files(?: \(x86\))?|programdata|recovery|users$)(?:\\|$)/i.test(path)
    || !path.slice(3).split('\\').every(allowedName)) fail('INVALID_PATH')
  return path
}
export function relative(input: string, allowRoot = false) {
  if (!input && allowRoot) return ''
  const path = input.replaceAll('\\', '/')
  if (!path.split('/').every(allowedName)) fail('INVALID_PATH')
  return path
}
export function absolute(root: string, input: string, allowRoot = false) {
  const path = win32.join(rootPath(root), relative(input, allowRoot))
  if (path.length > 255) fail('INVALID_PATH')
  return path
}
export function checkedReply(value: string) {
  if (['EXISTS', 'STATE_MISMATCH', 'CONFLICT', 'FILE_FAILED', 'DIRECTORY_FAILED', 'TOO_MANY', 'TRANSFER_SIZE', 'INVALID_PATH'].includes(value)) fail(value)
  return value
}

export class DirectoryAccess {
  constructor(readonly shell: Shell, readonly signal: AbortSignal) {}

  async start(input: string): Promise<Directory> {
    const root = rootPath(input || await this.shell.run(desktopScript, {}, this.signal))
    return this.list({ root, id: randomUUID(), shared: false }, '', 0, '')
  }

  async list(scope: Pick<Directory, 'root' | 'id' | 'shared'>, input: string, offset: number, filter: string, recursive = false): Promise<Directory> {
    if (recursive && (!filter.trim() || offset)) fail('INVALID_INPUT')
    const path = relative(input, true)
    const data = { path: absolute(scope.root, path, true), filter, offset, limit: pageSize }
    const raw = checkedReply(await this.shell.run(recursive ? searchScript : directoryScript, data, this.signal))
    try {
      const result = listing.parse(JSON.parse(raw))
      const entries = result.entries.filter(e => recursive ? e.name.split('/').every(allowedName) : allowedName(e.name))
      return { root: scope.root, id: scope.id, shared: scope.shared, path, offset, filter, entries,
        recursive, limited: !!result.limited, total: result.total, skipped: result.skipped + result.entries.length - entries.length }
    } catch { fail('DIRECTORY_FAILED') }
  }

  async stat(path: string, limit = transferLimit) {
    const result = checkedReply(await this.shell.run(statScript, { path, limit }, this.signal))
    try {
      const value = fileStat.parse(JSON.parse(result))
      if (value.size <= limit) return value
    } catch { fail('FILE_FAILED') }
    fail('TRANSFER_SIZE')
  }

  async absent(path: string) {
    const result = checkedReply(await this.shell.run(statScript, { path, absent: true }, this.signal))
    if (result !== 'ABSENT') fail('FILE_FAILED')
  }

  async bytes(path: string, stat: z.infer<typeof fileStat>, sftp: boolean) {
    let bytes: Buffer
    if (sftp && this.shell.transfer) {
      bytes = await this.shell.transfer(path, stat.size, this.signal)
    } else {
      if (stat.size > maxFileBytes) fail('NO_SFTP')
      const encoded = checkedReply(await this.shell.run(fileScript, { path }, this.signal))
      bytes = Buffer.from(encoded, 'base64')
      if (bytes.toString('base64') !== encoded) fail('FILE_FAILED')
    }
    if (digest(bytes) !== stat.version || bytes.length !== stat.size) fail('CONFLICT')
    return bytes
  }

  async read(scope: Directory, input: string, sftp: boolean): Promise<DocumentPreview> {
    const path = relative(input), target = absolute(scope.root, path)
    const stat = await this.stat(target, previewLimit(path))
    return preview(path, await this.bytes(target, stat, sftp))
  }
}
