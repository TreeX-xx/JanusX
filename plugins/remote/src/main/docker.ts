import type { Container, ContainerAction, Engine, Log } from '../shared'
import type { Shell } from './ssh'
import { cleanLog, containerId, fail, parse, reason } from './policy'
import { literal, wsl } from './windows'

// Refuse nonlocal contexts, including environment overrides. Use the verified endpoint for *every* command.
export const dockerScript = String.raw`# janusx.docker
$ErrorActionPreference='Continue'
$exe=(Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (!$exe) { 'NO_CLI'; exit 0 }
$endpoint=$env:DOCKER_HOST
if (!$endpoint -or $env:DOCKER_CONTEXT) {
  $endpoint = & $exe context inspect --format '{{.Endpoints.docker.Host}}' 2>$null
  if ($LASTEXITCODE -ne 0 -or !$endpoint) { 'CONTEXT_FAILED'; exit 0 }
}
if ($endpoint -isnot [string] -or $endpoint -cnotmatch '^npipe:////\./pipe/(docker_engine|dockerDesktopLinuxEngine|dockerDesktopWindowsEngine)$') {
  'NONLOCAL'; exit 0
}
if ($p.expected -and $endpoint -cne $p.expected) { 'ENGINE_CHANGED'; exit 0 }
$env:DOCKER_CONTEXT=$null
$env:DOCKER_HOST=$null
$a=@('--host', $endpoint)+@($p.argv)
$text=(& $exe @a 2>&1 | ForEach-Object { [string]$_ }) -join [char]10
if ($LASTEXITCODE -ne 0) {
  if ($text -match 'access is denied|permission denied|拒绝访问') { 'DOCKER_DENIED' }
  else { 'DOCKER_FAILED' }
  exit 0
}
Write-Output $endpoint
Write-Output ([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)))
`
const socket = 'unix:///var/run/docker.sock'
const npipe = /^npipe:\/\/\/\/\.\/pipe\/(?:docker_engine|dockerDesktopLinuxEngine|dockerDesktopWindowsEngine)$/
function dockerLinux(argv: string[]) {
  return String.raw`# janusx.docker
command -v docker >/dev/null || { echo NO_CLI; exit 0; }
endpoint=$(printenv DOCKER_HOST || true)
if [ -z "$endpoint" ] || [ -n "$(printenv DOCKER_CONTEXT || true)" ]; then
  endpoint=$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null) || { echo CONTEXT_FAILED; exit 0; }
fi
[ "$endpoint" = '${socket}' ] || { echo NONLOCAL; exit 0; }
unset DOCKER_HOST DOCKER_CONTEXT
out=$(docker --host "$endpoint" ${argv.map(literal).join(' ')} </dev/null 2>&1) || {
  case "$out" in *'permission denied'*) echo DOCKER_DENIED;; *) echo DOCKER_FAILED;; esac
  exit 0
}
printf '%s\n' "$endpoint"
printf '%s' "$out" | base64 | tr -d '\n'
`
}
const allowedErrors = ['NO_CLI', 'NONLOCAL', 'CONTEXT_FAILED', 'ENGINE_CHANGED', 'DOCKER_DENIED', 'DOCKER_FAILED']

export class Docker {
  constructor(private shell: Shell, private env: string, private signal: AbortSignal, private endpoint?: string) {}
  private async invoke(argv: string[]) {
    const output = this.env ? await wsl(this.shell, this.env, dockerLinux(argv), this.signal)
      : await this.shell.run(dockerScript, { argv, expected: this.endpoint ?? '' }, this.signal)
    if (allowedErrors.includes(output)) fail(output)
    const [endpoint, ...parts] = output.split(/\r?\n/)
    if (this.env ? endpoint !== socket : !npipe.test(endpoint)) fail('NONLOCAL')
    if (this.endpoint && endpoint !== this.endpoint) fail('ENGINE_CHANGED')
    this.endpoint = endpoint
    const data = parts.join('')
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) fail('DOCKER_FAILED')
    return Buffer.from(data, 'base64').toString()
  }
  async check(): Promise<Engine> {
    try {
      const version = (await this.invoke(['version', '--format', '{{.Server.Version}}'])).trim()
      if (!/^\d+\.\d+[\w.+-]{0,64}$/.test(version)) fail('DOCKER_FAILED')
      return { available: true, endpoint: this.endpoint!, version }
    } catch (e) {
      if (this.signal.aborted) throw e
      return { available: false, error: reason(e) }
    }
  }
  async list(): Promise<Container[]> {
    const output = await this.invoke(['ps', '--all', '--no-trunc', '--format', '{{.ID}}|{{.Names}}|{{.Image}}|{{.State}}|{{.Status}}|{{.Ports}}'])
    if (!output.trim()) return []
    const result = output.trim().split(/\r?\n/).map(line => {
      const [id, name, image, state, status, ports, extra] = line.split('|')
      if (!containerId.safeParse(id).success || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name) || !image
        || !state || ports === undefined || extra !== undefined || line.length > 2048 || /[\p{Cc}\p{Cf}]/u.test(line)) fail('INVALID_LIST')
      return { id, name, image, state, status, ports }
    })
    if (new Set(result.map(c => c.id)).size !== result.length) fail('INVALID_LIST')
    return result
  }
  async logs(container: Container, lines: number): Promise<Log> {
    const raw = await this.invoke(['logs', '--timestamps', '--tail', String(lines), parse(containerId, container.id)])
    const text = cleanLog(raw)
    return { id: container.id, name: container.name, at: Date.now(), lines, limited: text.length > 24000, text: text.slice(-24000) }
  }
  async inspect(id: string) {
    const text = await this.invoke(['container', 'inspect', '--format',
      '{{.Id}}|{{.State.Status}}|{{.State.StartedAt}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}|{{.Name}}', parse(containerId, id)])
    const [actual, state, started, health, name] = text.trim().split('|')
    if (actual !== id || !state || !started || !name || !['', 'healthy', 'starting', 'unhealthy'].includes(health)) fail('CONTAINER_CHANGED')
    return { id, state, started, health, name: name.replace(/^\//, '') }
  }
  async operate(id: string, action: ContainerAction) {
    await this.invoke([action, ...(action === 'start' ? [] : ['--time', '5']), parse(containerId, id)])
  }
  async checkMount(id: string, path: string, expected: string) {
    const sum = await this.invoke(['exec', parse(containerId, id), 'sha256sum', path])
    if (sum.trim().split(/\s/)[0] !== expected) fail('MOUNT_CHANGED')
  }
  async nginx(id: string, reload: boolean) {
    await this.invoke(['exec', parse(containerId, id), 'nginx', ...(reload ? ['-s', 'reload'] : ['-t'])])
  }
}
