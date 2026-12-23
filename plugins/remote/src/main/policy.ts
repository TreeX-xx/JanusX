import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { stripVTControlCharacters } from 'node:util'
import { posix, win32 } from 'node:path'
import { z } from 'zod'
import { fileActions, maxFileBytes, maxLogLines } from '../shared'

export class RemoteError extends Error {}
export function fail(code: string): never { throw new RemoteError(code) }
export const reason = (error: unknown) => error instanceof RemoteError ? error.message : 'REQUEST_FAILED'
export const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
export const distroName = /^(?!docker-desktop(?:-data)?$)[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/i
export const containerId = z.string().regex(/^[a-f0-9]{64}$/)
const safeText = z.string().trim().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const credentials = z.object({
  host: z.string().trim().max(253).refine(s => isIP(s) !== 0 || s.split('.').every(part =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)) && /[a-z]/i.test(s)).transform(s => s.toLowerCase()),
  username: safeText, password: z.string().min(1).max(1024).regex(/^[^\0\r\n]+$/),
  port: z.number().int().min(1).max(65535), label: safeText.or(z.literal('')),
  bind: z.boolean(),
}).strict()
const version = z.string().regex(/^[a-f0-9]{64}$/)
const text = z.string().min(1).max(maxFileBytes)
const path = z.string().min(1).max(255)
export const changeRequest = z.object({
  folderId: z.string().uuid(), action: z.enum(fileActions), path,
  destination: path.optional(), version: version.optional(), text: z.string().max(maxFileBytes).optional(),
}).strict()
export const queries = {
  overview: z.object({}).strict(), list: z.object({}).strict(),
  logs: z.object({ id: containerId, lines: z.number().int().min(1).max(maxLogLines).default(50) }).strict(),
  read: z.object({}).strict(),
  edit: z.object({ version, before: text, after: z.string().max(maxFileBytes) }).strict(),
  operate: z.object({ id: containerId, action: z.enum(['start', 'stop', 'restart']) }).strict(),
  operation: z.object({ id: z.string().uuid() }).strict(),
  directory: z.object({
    folderId: z.string().uuid().optional(), path: z.string().max(255).default(''),
    offset: z.number().int().min(0).max(10000).default(0), filter: z.string().max(128).default(''), recursive: z.boolean().default(false),
  }).strict(),
  document: z.object({ folderId: z.string().uuid(), path }).strict(),
  fileChange: changeRequest,
}
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data)
  if (!result.success) fail('INVALID_INPUT')
  return result.data
}

// One explicitly selected, regular text configuration. No UNC, device, alternate streams, traversal or hidden components.
export function configPath(input: string, wsl: boolean): string {
  const path = wsl ? input : input.replaceAll('/', '\\')
  if (path.length > 360 || !/\.(?:conf|ini|toml|ya?ml|json|properties)$/i.test(path)) fail('INVALID_PATH')
  if (wsl ? !path.startsWith('/') || posix.normalize(path) !== path || /^\/(?:dev|proc|sys|run)\//.test(path)
    : !/^[a-z]:\\/i.test(path) || win32.normalize(path) !== path || /^[a-z]:\\Windows\\/i.test(path)) fail('INVALID_PATH')
  const parts = path.slice(wsl ? 1 : 3).split(wsl ? '/' : '\\')
  if (parts.some(s => !/^[\p{L}\p{N}_-][\p{L}\p{N} ._-]*$/u.test(s) || /[ .]$/.test(s)
    || /^(?:aux|prn|con|nul|com\d|lpt\d)(?:\.|$)/i.test(s)
    || /(?:^|[_.-])(?:passwords?|credentials?|secrets?|tokens?|id_rsa|authorized_keys)(?:[_.-]|$)/i.test(s))) fail('INVALID_PATH')
  return path
}

const secret = /(?:-----BEGIN [A-Z ]*PRIVATE KEY|(?:[a-z][\w+.-]{0,32}:\/\/)[^\s/:@]*:[^\s/@]+@|\b(?:bearer|basic)\s+[A-Za-z0-9/+_.=-]{6,}|(?:password|passwd|pwd|auth(?:orization)?|token|api[_-]?key|cookie|secret|access[_-]?key|private[_-]?key|session[_-]?id)["']?[ \t]*(?:[:=]|\s)\s*[^\s,;}]+|\b(?:sk-|gh[pousr]_|AKIA|eyJ)[a-zA-Z0-9._-]{12,})/i
export function cleanLog(input: string) {
  let inKey = false
  return stripVTControlCharacters(input).replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ch => ch === '\n' || ch === '\t' ? ch : '')
    .split('\n').map(line => {
      if (/-----BEGIN .*PRIVATE KEY/.test(line)) inKey = true
      const hide = inKey || secret.test(line) || /-----END .*PRIVATE KEY|(?:^|\s)[A-Za-z0-9+/]{64,}={0,2}(?:\s|$)/.test(line)
      if (/-----END .*PRIVATE KEY/.test(line)) inKey = false
      return hide ? '[redacted]' : line.replace(/([?&])[^#\s"]+/g, '$1[redacted]')
    }).join('\n')
}

export function configText(bytes: Buffer): string {
  if (!bytes.length || bytes.length > maxFileBytes) fail('FILE_SIZE')
  const value = bytes.toString('utf8')
  if (!Buffer.from(value).equals(bytes) || /\r(?!\n)/.test(value)
    || /[\p{Cc}\p{Cf}]/u.test(value.replace(/^\ufeff/, '').replace(/[\r\n\t]/g, ''))) fail('FILE_ENCODING')
  if (secret.test(value) || /-----BEGIN /.test(value)) fail('SENSITIVE')
  return value
}
