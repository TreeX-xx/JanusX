import { execFile } from 'node:child_process'
import { isIPv4 } from 'node:net'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execute = promisify(execFile)
const windowsEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|systemroot|windir|comspec|temp|tmp|pathext|programfiles|programfiles\(x86\)|programdata|appdata|localappdata|computername|userprofile)$/i.test(key)))
const sample = `
  $ErrorActionPreference = 'Stop'
  $sample = {
    $ErrorActionPreference = 'Stop'
    $os = Get-CimInstance -ClassName Win32_OperatingSystem -Property CSName,Version,FreePhysicalMemory,NumberOfProcesses
    [pscustomobject]@{
      computer = $os.CSName
      version = $os.Version
      freeKiB = $os.FreePhysicalMemory
      processes = $os.NumberOfProcesses
    } | ConvertTo-Json -Compress
  }
`

function localSession(body) {
  return `
  $session = New-PSSession -UseWindowsPowerShell
  try {
    if ($session.Transport -ne 'Process') { throw 'Unexpected transport' }
    ${body}
  } finally { Remove-PSSession -Session $session }
`
}
const local = localSession('Invoke-Command -Session $session -ScriptBlock $sample')
// This action has no host or script arguments. Never use the HTTPS path for it.
const marker = "$ErrorActionPreference = 'Stop'\n" + localSession(`
  $value = [guid]::NewGuid().ToString('N')
  $worker = Invoke-Command -Session $session -ArgumentList $value -ScriptBlock {
    param($value)
    New-Variable -Name JanusXProbe -Scope Global -Value $value -ErrorAction Stop
    $PID
  }
  $observed = Invoke-Command -Session $session -ScriptBlock { $global:JanusXProbe }
  Invoke-Command -Session $session -ScriptBlock { Remove-Variable -Name JanusXProbe -Scope Global -ErrorAction Stop }
  $absent = Invoke-Command -Session $session -ScriptBlock { -not (Test-Path Variable:global:JanusXProbe) }
  [pscustomobject]@{
    separateProcess = ($worker -gt 0 -and $worker -ne $PID)
    matched = ($value -ceq $observed)
    cleared = ($absent -eq $true)
  } | ConvertTo-Json -Compress
`)
const https = `
  $options = New-PSSessionOption -OpenTimeout 5000 -OperationTimeout 8000 -MaxConnectionRetryCount 0 -MaximumRedirection 0 -NoMachineProfile -ProxyAccessType NoProxyServer
  Invoke-Command -ComputerName $env:PROBE_HOST -UseSSL -Port ([int]$env:PROBE_PORT) -SessionOption $options -ScriptBlock $sample
`

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
export function selectTarget(args) {
  if (!args.length) return { target: 'LOCAL', expected: hostname() }
  if (args.length === 1 && args[0] === '--local-marker') return { target: 'LOCAL', localMarker: true }
  const { values, tokens } = parseArgs({ args, tokens: true,
    options: { 'winrm-https': { type: 'string' }, 'expect-computer': { type: 'string' },
      'verified-cert-sha256': { type: 'string' }, 'local-account-host': { type: 'string' } } })
  const host = values['winrm-https']
  const expected = values['expect-computer']
  const pin = values['verified-cert-sha256']
  const accountHost = values['local-account-host']
  if (pin !== undefined && (!isIPv4(host) || !/^[a-f0-9]{64}$/i.test(pin))) {
    throw new Error('An IPv4 address and an independently verified SHA-256 certificate fingerprint are required')
  }
  if (accountHost !== undefined && (!pin || !label.test(accountHost) ||
    accountHost.toLowerCase() !== expected?.slice(0, 15).toLowerCase())) {
    throw new Error('Expected an independently confirmed local account host for the pinned computer')
  }
  if (tokens.length !== Object.keys(values).length || !host || host.length > 253 || !expected || !label.test(expected) ||
    !(isIPv4(host) || (/[a-z]/i.test(host) && host.split('.').every(part => label.test(part))))) {
    throw new Error('Specify one HTTPS host and its expected Windows computer name')
  }
  return { target: 'AUTHORIZED', host, expected, port: 5986, ...(pin && { pin }), ...(accountHost && { accountHost }) }
}

// Use the 5.1 native credential dialog. No credential ever crosses into Node or Codex.
export async function readPinned({ host, expected, pin, accountHost }, signal) {
  const exe = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const script = fileURLToPath(new URL('./pinned-overview.ps1', import.meta.url))
  let stdout
  try {
    const args = ['-NoProfile', '-STA', '-File', script, '-Address', host, '-CertificateSha256', pin]
    if (accountHost) args.push('-LocalAccountHost', accountHost)
    const result = await execute(exe, args,
      { env: windowsEnv, windowsHide: true, signal, timeout: 150000, maxBuffer: 8192 })
    stdout = result.stdout
  } catch (error) {
    if (error.killed && !signal?.aborted) {
      const waiting = error.stderr?.trim().endsWith('WAITING_FOR_INPUT')
      throw new DOMException('No sample received', waiting ? 'InputTimeout' : 'TimeoutError')
    }
    let code
    try { code = JSON.parse(error.stdout).failure } catch { /* No raw PowerShell diagnostics. */ }
    if (!/^(INPUT|CLIENT|PROMPT_OWNER|ACCOUNT_HOST|CREDENTIAL_CANCELLED|TLS_OR_TRANSPORT|HTTP_\d{3}|INVALID_REPLY)$/.test(code)) {
      code = 'CLIENT'
    }
    if (code === 'HTTP_401') {
      const offered = error.stderr?.match(/^NEGOTIATE_OFFERED=(True|False)$/m)
      if (offered) console.error('Negotiate offered in final response:', offered[1])
      throw new DOMException('Authentication required', 'Unauthorized')
    }
    if (code === 'CREDENTIAL_CANCELLED') throw new DOMException('No credentials submitted', 'InputCancelled')
    console.error('Windows overview stopped:', code)
    throw new Error('No verified Windows sample')
  }
  return verifyComputer(stdout, expected, accountHost)
}

async function runPowerShell(script, signal, host, port) {
  const exe = join(process.env.ProgramFiles, 'PowerShell/7/pwsh.exe')
  let stdout
  try {
    const result = await execute(exe, ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, signal, maxBuffer: 8192, timeout: 16000,
      env: { ...windowsEnv, PROBE_HOST: host ?? '', PROBE_PORT: String(port), POWERSHELL_TELEMETRY_OPTOUT: '1' },
    })
    stdout = result.stdout
  } catch (error) {
    if (error.killed) throw new DOMException('Windows query timed out', 'TimeoutError')
    throw new Error('Windows query failed')
  }
  return stdout
}

export async function verifyLocalMarker(signal) {
  return JSON.parse(await runPowerShell(marker, signal))
}

export async function readWindows({ host, expected, port }, signal) {
  return verifyComputer(await runPowerShell(sample + (host ? https : local), signal, host, port), expected)
}

export function verifyComputer(stdout, expected, accountHost) {
  const { computer, ...overview } = JSON.parse(stdout)
  if (typeof computer !== 'string' ||
    (computer.toLowerCase() !== expected.toLowerCase() && computer.toLowerCase() !== accountHost?.toLowerCase())) {
    throw new DOMException('Unexpected computer', 'HostMismatch')
  }
  return overview
}
