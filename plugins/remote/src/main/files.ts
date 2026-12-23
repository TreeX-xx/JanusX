import { randomUUID } from 'node:crypto'
import { posix, win32 } from 'node:path'
import { maxFileBytes, type Config } from '../shared'
import { configPath, configText, digest, fail } from './policy'
import type { Shell } from './ssh'
import { literal, wsl } from './windows'

// Same-directory replacement preserves Windows ACLs and keeps a backup. Refuse reparse points on the entire path.
export const fileScript = String.raw`# janusx.config
$f=[string]$p.path
try {
  $item=Get-Item -LiteralPath $f -Force
  if ($item -isnot [IO.FileInfo] -or $item.Length -gt ${maxFileBytes}) { 'FILE_SIZE'; exit 0 }
  while ($item) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { 'INVALID_PATH'; exit 0 }
    if ($item -is [IO.FileInfo]) { $item=$item.Directory } else { $item=$item.Parent }
  }
  $bytes=[IO.File]::ReadAllBytes($f)
  if (!$p.expected) { [Convert]::ToBase64String($bytes); exit 0 }
  $tmp=$f+'.janusx-'+$p.id+'.tmp'
  $bak=$f+'.janusx-'+$p.id+'.bak'
  $next=[Convert]::FromBase64String($p.value)
  $s=[IO.File]::Open($tmp,'CreateNew','Write','None')
  try {
    try { $s.Write($next,0,$next.Length); $s.Flush($true) } finally { $s.Dispose() }
    $sha=[Security.Cryptography.SHA256]::Create()
    try { $sum=[BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($f))).Replace('-','') }
    finally { $sha.Dispose() }
    if ($sum -ne $p.expected) { 'CONFLICT'; exit 0 }
    [IO.File]::Replace($tmp,$f,$bak)
    'SAVED'
  } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
} catch { 'FILE_FAILED' }
`

function linuxFile(path: string, change?: Change) {
  return String.raw`# janusx.config
f=${literal(path)}
[ "$(readlink -f -- "$f")" = "$f" ] && [ -f "$f" ] && [ ! -L "$f" ] || { echo INVALID_PATH; exit 0; }
[ "$(stat -c %s -- "$f")" -le ${maxFileBytes} ] || { echo FILE_SIZE; exit 0; }
${change ? String.raw`umask 077
bak="$f.janusx-${change.id}.bak"
tmp=$(mktemp -- "$f.janusx-XXXXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
cp -p -- "$f" "$tmp"
printf '%s' ${literal(change.value)} | base64 -d >"$tmp"
[ "$(stat -c %u:%g:%a -- "$f")" = "$(stat -c %u:%g:%a -- "$tmp")" ] || { echo FILE_FAILED; exit 0; }
[ "$(sha256sum -- "$f" | cut -d' ' -f1)" = '${change.expected}' ] || { echo CONFLICT; exit 0; }
ln -- "$f" "$bak"
mv -fT -- "$tmp" "$f"
echo SAVED` : 'base64 <"$f" | tr -d \'\\n\''}`
}

type Change = { expected: string; id: string; value: string }
export class Files {
  constructor(private shell: Shell, private env: string, private signal: AbortSignal) {}
  private async access(input: string, change?: Change) {
    const path = configPath(input, !!this.env)
    const result = this.env ? await wsl(this.shell, this.env, linuxFile(path, change), this.signal)
      : await this.shell.run(fileScript, { path, ...change }, this.signal)
    if (['CONFLICT', 'INVALID_PATH', 'FILE_FAILED', 'FILE_SIZE'].includes(result)) fail(result)
    return result
  }
  async read(path: string, reloadId: string | null): Promise<Config> {
    const result = await this.access(path)
    const raw = Buffer.from(result, 'base64')
    if (raw.toString('base64') !== result) fail('FILE_FAILED')
    return { path, reloadId, text: configText(raw), version: digest(raw) }
  }
  async replace(file: Config, value: string) {
    const id = randomUUID()
    const bytes = Buffer.from(value)
    if (configText(bytes) !== value || digest(file.text) !== file.version) fail('CONFLICT')
    const result = await this.access(file.path, { expected: file.version, id, value: bytes.toString('base64') })
    if (result !== 'SAVED') fail('FILE_FAILED')
    return file.path + '.janusx-' + id + '.bak'
  }
}

export function editedText(file: Config, before: string, after: string) {
  const eol = file.text.includes('\r\n') ? '\r\n' : '\n'
  const normalize = (s: string) => s.replace(/\r?\n/g, eol)
  const old = normalize(before)
  const offset = file.text.indexOf(old)
  if (offset < 0 || file.text.indexOf(old, offset + 1) !== -1) fail('AMBIGUOUS_EDIT')
  const value = file.text.slice(0, offset) + normalize(after) + file.text.slice(offset + old.length)
  if (value === file.text || configText(Buffer.from(value)) !== value) fail('INVALID_EDIT')
  if (file.text.startsWith('\ufeff') !== value.startsWith('\ufeff')) fail('FILE_ENCODING')
  if (/\.json$/i.test(file.path)) {
    try { JSON.parse(value.replace(/^\ufeff/, '')) } catch { fail('INVALID_JSON') }
  }
  return value
}

export function nginxPath(path: string, env: string) {
  const name = (env ? posix : win32).basename(path)
  if (!/^[a-zA-Z0-9_.-]+\.conf$/.test(name)) fail('INVALID_NGINX')
  return name === 'nginx.conf' ? '/etc/nginx/nginx.conf' : '/etc/nginx/conf.d/' + name
}
