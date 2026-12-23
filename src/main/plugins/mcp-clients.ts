import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import { collection, IntegrationError, parseConfig, updateServer } from '../local-integrations/config'
import type { McpLaunch } from './session-mcp'

const clientIds = ['codex', 'claude'] as const
type Client = typeof clientIds[number]
const change = z.object({ client: z.enum(clientIds), revision: z.string().regex(/^[a-f0-9]{64}$/), register: z.boolean() }).strict()
const launchShape = z.object({ command: z.string(), args: z.array(z.string()), env: z.record(z.string()) }).strict()
const receiptShape = z.array(z.object({ path: z.string(), client: z.enum(clientIds), launch: launchShape })).max(128)
type Receipt = z.infer<typeof receiptShape>[number]
const keys = (client: Client) => [client === 'codex' ? 'mcp_servers' : 'mcpServers']
const hash = (raw: string) => createHash('sha256').update(raw).digest('hex')
const standalone = (row: Receipt) => row.launch.args.length === 1
  && /[\\/]weave-mcp\.cjs$/.test(row.launch.args[0]) && !Object.keys(row.launch.env).length
async function read(path: string) {
  try {
    const stat = await lstat(path)
    if (!stat.isFile()) throw new IntegrationError('not-regular-file')
    return { raw: await readFile(path, 'utf8'), mode: stat.mode & 0o777 }
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { raw: '', mode: 0o600 }; throw error }
}
async function replace(path: string, original: string, next: string, mode: number) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  try {
    await writeFile(tmp, next, { flag: 'wx', mode })
    if ((await read(path)).raw !== original) throw new Error('Client configuration changed. Refresh and retry.')
    await rename(tmp, path)
  } finally { await rm(tmp, { force: true }) }
}

/** A receipt precedes each configuration write so an interrupted registration is recoverable. */
export class PluginMcpClients {
  private queue = new SerialQueue()
  constructor(private receiptFile: string, private name: string, private paths: Record<Client, string>, private launch: McpLaunch) {}
  private async receipts(): Promise<Receipt[]> {
    const { raw } = await read(this.receiptFile)
    return raw ? receiptShape.parse(JSON.parse(raw)) : []
  }
  private save(rows: Receipt[]) { return writeFileAtomic(this.receiptFile, JSON.stringify(rows)) }
  async hasStandaloneRegistration() { return (await this.receipts()).some(standalone) }
  /** Only move entries that still match a registration made by this host. Each
   * client gets one atomic config change, with both receipts valid across a crash. */
  migrateFrom(previous: PluginMcpClients) {
    if (previous.name !== 'workflowx' || this.name !== 'weave') throw new Error('Unexpected migration')
    return this.queue.run(() => previous.queue.run(async () => {
      const legacy = await previous.receipts()
      const current = await this.receipts()
      // A standalone build may bridge the period before the upgraded desktop
      // ships. Rebind only our exact registration after the signed probe succeeds.
      if (this.launch.args.at(-2) === 'official.weave') {
        for (const row of [...current]) {
          const { client, path } = row
          if (path !== this.paths[client] || !standalone(row)) continue
          const entry = await this.inspect(client, path, [row])
          if (entry.state !== 'registered') continue
          const next = updateServer(entry.raw, client, keys(client), this.name, { ...this.launch })
          const replacement = { path, client, launch: this.launch }
          await this.save([...current, replacement])
          await replace(path, entry.raw, next, entry.mode)
          current.splice(current.indexOf(row), 1, replacement)
          await this.save(current)
        }
      }
      if (!legacy.length) return true
      const pending: Receipt[] = []
      for (const row of legacy) {
        const { path, client } = row
        if (this.paths[client] !== path) { pending.push(row); continue }
        const prior = await previous.inspect(client, path, [row])
        if (prior.state === 'absent') continue
        const target = await this.inspect(client, path, current)
        if (prior.raw !== target.raw || prior.state !== 'registered' || target.state === 'conflict'
          || !isDeepStrictEqual(row.launch, previous.launch)) {
          pending.push(row)
          continue
        }
        let next = updateServer(prior.raw, client, keys(client), previous.name, undefined)
        if (target.state === 'absent') {
          next = updateServer(next, client, keys(client), this.name, { ...this.launch })
          const index = current.findIndex(item => item.client === client && item.path === path)
          if (index >= 0) current.splice(index, 1)
          current.push({ path, client, launch: this.launch })
          await this.save(current)
        }
        await replace(path, prior.raw, next, prior.mode)
      }
      if (pending.length) await previous.save(pending)
      else await rm(previous.receiptFile, { force: true })
      return pending.length === 0
    }))
  }
  private async inspect(client: Client, path: string, rows: Receipt[]) {
    const { raw, mode } = await read(path)
    const entry = collection(parseConfig(raw, client), keys(client))[this.name]
    const parsed = entry === undefined ? undefined : JSON.parse(JSON.stringify(entry))
    const owned = rows.find(row => row.path === path && row.client === client && isDeepStrictEqual(row.launch, parsed))
    return { raw, mode, state: entry === undefined ? 'absent' as const : owned ? 'registered' as const : 'conflict' as const }
  }
  status() {
    return this.queue.run(async () => {
      const rows = await this.receipts()
      return Promise.all(clientIds.map(async client => {
        try { const item = await this.inspect(client, this.paths[client], rows); return { client, state: item.state, revision: hash(item.raw) } }
        catch { return { client, state: 'unavailable', revision: '' } }
      }))
    })
  }
  change(value: unknown) {
    const { client, revision, register } = change.parse(value)
    return this.queue.run(async () => {
      const path = this.paths[client], rows = await this.receipts()
      const { raw, mode, state } = await this.inspect(client, path, rows)
      if (hash(raw) !== revision || state === 'conflict') throw new Error('Configuration changed or the server name is already in use.')
      if (register === (state === 'registered')) return
      const remaining = rows.filter(row => row.path !== path || row.client !== client)
      const next = updateServer(raw, client, keys(client), this.name, register ? { ...this.launch } : undefined)
      if (register) await this.save([...remaining, { path, client, launch: this.launch }])
      await replace(path, raw, next, mode)
      if (!register) await this.save(remaining)
    })
  }
  removeOwned() {
    return this.queue.run(async () => {
      const rows = await this.receipts()
      for (const { path, client } of rows) {
        let current: Awaited<ReturnType<typeof this.inspect>>
        try {
          current = await this.inspect(client, path, rows)
        } catch (error) {
          // A replaced file or an unrecognizable user configuration no longer proves ownership.
          if (!(error instanceof IntegrationError && ['invalid-config', 'not-regular-file'].includes(error.code))) throw error
          continue
        }
        if (current.state === 'registered') {
          const next = updateServer(current.raw, client, keys(client), this.name, undefined)
          await replace(path, current.raw, next, current.mode)
        }
      }
      if (rows.length) await rm(this.receiptFile, { force: true })
    })
  }
}
export function externalWorkflowClients(directory: string, home: string, env: NodeJS.ProcessEnv, launch: McpLaunch, name: 'weave' | 'workflowx' = 'weave') {
  // The host must retain ownership receipts across plugin data resets and package upgrades.
  return new PluginMcpClients(join(directory, 'mcp-registrations', 'official.' + name + '.json'), name, {
    codex: join(env.CODEX_HOME ?? join(home, '.codex'), 'config.toml'),
    claude: join(env.CLAUDE_CONFIG_DIR ?? home, '.claude.json'),
  }, launch)
}
