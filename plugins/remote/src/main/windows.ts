import { z } from 'zod'
import { distroName, fail } from './policy'
import type { Shell } from './ssh'
import type { SystemSample } from '../shared'

// All scripts are owned by this plugin. Paths, configuration and other values travel on stdin as data.
export function encodeScript(script: string) {
  const ps = String.raw`$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
$InputEncoding=[Text.Encoding]::UTF8
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
${script}`
  const command = 'powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ' + Buffer.from(ps, 'utf16le').toString('base64')
  if (command.length > 8000) fail('COMMAND_SIZE')
  return command
}

// Windows PowerShell 5.1 can decode wsl.exe's UTF-16 output as OEM text. Only accept portable distro names.
const listRunning = String.raw`
function Running {
  if (Get-Command wsl.exe -CommandType Application -ErrorAction SilentlyContinue) {
    $rows = & wsl.exe --list --running --quiet 2>$null
    if ($LASTEXITCODE -eq 0) {
      foreach ($r in $rows) {
        $n = ($r -replace '\0', '').Trim()
        if ($n -cmatch '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' -and $n -notmatch '^docker-desktop(-data)?$') { $n }
      }
    }
  }
}
`
export const overviewScript = String.raw`# janusx.overview
$ErrorActionPreference='SilentlyContinue'
${listRunning}
$os=Get-CimInstance Win32_OperatingSystem
$cpu=(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average
@{hostname=[Environment]::MachineName;system=[string]$os.Caption;cpu=$cpu;
  totalMB=if ($os.TotalVisibleMemorySize) {[int]($os.TotalVisibleMemorySize/1024)} else {$null};
  freeMB=if ($os.TotalVisibleMemorySize) {[int]($os.FreePhysicalMemory/1024)} else {$null};
  distros=@(Running)} | ConvertTo-Json -Compress
`
const overviewSchema = z.object({
  hostname: z.string().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u), system: z.string().max(256),
  cpu: z.number().min(0).max(100).nullable(), totalMB: z.number().positive().nullable(),
  freeMB: z.number().nonnegative().nullable(), distros: z.array(z.string().regex(distroName)).max(128),
}).strict()

export async function overview(shell: Shell, signal: AbortSignal): Promise<SystemSample> {
  const output = await shell.run(overviewScript, {}, signal)
  try { return { ...overviewSchema.parse(JSON.parse(output)), at: Date.now() } }
  catch { fail('INVALID_OVERVIEW') }
}

// Always check the *running* set again. Never default to another distro or issue a start/install command.
// WSL reads a fixed script from stdin to avoid command-line length, shell quoting and code page conversions.
export const wslScript = String.raw`# janusx.wsl
${listRunning}
$ErrorActionPreference='SilentlyContinue'
if (@(Running) -cnotcontains $p.name) { 'WSL_STOPPED'; exit 0 }
$ErrorActionPreference='Stop'
$cmd=New-Object Diagnostics.ProcessStartInfo
$cmd.FileName=(Get-Command wsl.exe -CommandType Application).Source
$cmd.Arguments='--distribution '+$p.name+' --exec /bin/sh -s'
$cmd.UseShellExecute=$false
$cmd.RedirectStandardInput=$true
$proc=[Diagnostics.Process]::Start($cmd)
$b=[Convert]::FromBase64String($p.payload)
$proc.StandardInput.BaseStream.Write($b,0,$b.Length)
$proc.StandardInput.Close()
$proc.WaitForExit()
exit $proc.ExitCode
`

export function wsl(shell: Shell, name: string, script: string, signal: AbortSignal): Promise<string> {
  if (!distroName.test(name)) fail('INVALID_ENVIRONMENT')
  const payload = Buffer.from('set -eu\n' + script.replace(/\r\n/g, '\n') + '\n').toString('base64')
  return shell.run(wslScript, { name, payload }, signal).then(result => {
    if (result === 'WSL_STOPPED') fail('WSL_STOPPED')
    return result
  })
}

// The only shell interpolation in the Linux adapter uses single-quoted literal arguments.
export const literal = (data: string) => "'" + data.replaceAll("'", "'\\''") + "'"
