// weave:plugins-weave
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { runProcess } from '../platform/process-host'
import { freeWorkflowMcpName, projectWorkflowLaunch, workflowCliArgs, type McpLaunch } from './session-mcp'

/** Codex merges CLI tables with its effective project and user configuration, even for different transports. */
export async function codexWorkflowCliArgs(launch: McpLaunch | undefined, command: string, args: string[], cwd: string,
  env: NodeJS.ProcessEnv, blueprintUrl?: string, remoteUrl?: string) {
  const { values } = parseArgs({ args, strict: false, allowPositionals: true, options: {
    config: { type: 'string', short: 'c', multiple: true }, profile: { type: 'string', short: 'p' },
    cd: { type: 'string', short: 'C' }, sandbox: { type: 'string', short: 's' }, 'ignore-user-config': { type: 'boolean' },
  } })
  const ignoreUser = values['ignore-user-config']
  const config = (values.config ?? []).flatMap(value => typeof value === 'string' ? ['-c', value] : [])
  if (typeof values.profile === 'string' && !ignoreUser) config.push('--profile', values.profile)
  const directory = typeof values.cd === 'string' ? resolve(cwd, values.cd) : cwd
  const scoped = launch && projectWorkflowLaunch(launch, directory, { readOnly: values.sandbox === 'read-only'
    || values.config?.some(value => typeof value === 'string' && /^sandbox_mode\s*=\s*["']?read-only["']?$/.test(value)) })
  // exec --ignore-user-config skips user and profile layers. The read-only mcp subcommand has no such flag.
  const emptyHome = ignoreUser ? await mkdtemp(join(tmpdir(), 'janus-codex-config-')) : undefined
  let rows: unknown
  try {
    const result = await runProcess(command, [...config, 'mcp', 'list', '--json'], {
      cwd: directory, env: emptyHome ? { ...env, CODEX_HOME: emptyHome } : env, timeoutMs: 5000, maxOutputBytes: 512 * 1024,
    })
    if (result.status === 'exited' && result.exitCode === 0) {
      try { rows = JSON.parse(result.stdout) } catch { /* Never echo configuration or credentials into diagnostics. */ }
    }
  } catch (error) {
    if (launch) throw error
    return args
  } finally { if (emptyHome) await rm(emptyHome, { recursive: true, force: true }) }
  if (!Array.isArray(rows) || !rows.every(row => row && typeof row.name === 'string')) {
    if (!launch) return args
    throw new Error('Weave could not read this Codex session’s MCP configuration. Check that codex mcp list --json works in this project.')
  }
  const existing = rows.find(row => row.name === 'weave')
  const transport = existing?.transport
  const registered = launch && existing?.enabled && transport?.type === 'stdio' && transport.command === launch.command
    && isDeepStrictEqual(transport.args, launch.args) && isDeepStrictEqual(transport.env ?? {}, launch.env)
    && !transport.env_vars?.length && !transport.cwd
  // Preserve tool permissions and timeouts on an already registered copy of this launcher.
  let overrides: string[] = []
  if (registered && launch && scoped) {
    overrides.push('-c', 'mcp_servers.weave.required=true')
    for (const [key, value] of Object.entries(scoped.env)) {
      if (value !== launch.env[key]) overrides.push('-c', 'mcp_servers.weave.env.' + key + '=' + JSON.stringify(value))
    }
  } else if (scoped) {
    const name = freeWorkflowMcpName(new Set(rows.map(row => row.name)))
    const deactivate = existing?.enabled ? ['-c', 'mcp_servers.weave.enabled=false'] : []
    overrides = [...deactivate, ...workflowCliArgs('codex', scoped, name)]
  }
  if (blueprintUrl && scoped && directory === resolve(cwd) && !scoped.env.WEAVE_NOTE_ACCESS) {
    let name = 'janusx_blueprint'
    for (let n = 2; rows.some(row => row.name === name); n++) name = 'janusx_blueprint_' + n
    overrides.push('-c', 'mcp_servers.' + name + '={url=' + JSON.stringify(blueprintUrl) +
      ',bearer_token_env_var="JANUSX_HOOK_BLUEPRINT_TOKEN",enabled=true}')
  }
  // Optional, per app-server only. Never write configuration or merge into a user-managed entry.
  if (remoteUrl && directory === resolve(cwd)) {
    let name = 'janusx_remote'
    for (let n = 2; rows.some(row => row.name === name); n++) name = 'janusx_remote_' + n
    overrides.push('-c', 'mcp_servers.' + name + '={url=' + JSON.stringify(remoteUrl) +
      ',bearer_token_env_var="JANUSX_HOOK_REMOTE_TOKEN",enabled=true}')
  }
  // Apply to the effective configuration after the original overrides and before a literal user prompt.
  const result = [...args]
  const separator = result.indexOf('--')
  result.splice(separator < 0 ? result.length : separator, 0, ...overrides)
  return result
}
