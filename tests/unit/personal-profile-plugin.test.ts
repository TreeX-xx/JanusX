import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { ToolRegistry } from '@janus-agent/agent-core'
import { execFileSync, fork } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parsePluginManifest } from '@janusx/plugin-sdk'
import { NativePluginService } from '../../src/main/plugins/native-service'
import { DEFAULT_PERSONAL_MEMORY_SETTINGS } from '../../src/shared/personal-memory-settings'
import { reviewCandidateInput } from '../../src/shared/review-candidate-snapshot'
import type { CandidateFact } from '../../src/shared/knowledge'
import { profileViewMethods } from '../../src/shared/personal-profile-plugin'
import { alternateProfileSource } from '../../src/main/personal-profile/legacy-source'
import { markPluginDataReset } from '../../src/main/plugins/data-reset'
import { connectProfilePlugin } from '../../src/main/personal-profile/port'
import { syncProfileTools } from '../../src/main/agent/runtime/tools/user-memory-tools'

vi.mock('../../src/main/config/service', () => ({ configService: { getPersonalMemorySettings: async () => ({ useInChat: false }) } }))

let stage: string
const services: NativePluginService[] = []
const settings = { ...DEFAULT_PERSONAL_MEMORY_SETTINGS, captureConversations: false }
beforeAll(async () => {
  stage = await mkdtemp(join(tmpdir(), 'janus-profile-plugin-'))
  execFileSync(process.execPath, ['plugins/personal-profile/build.mjs'], { env: { ...process.env, JANUSX_PLUGIN_BUILD_ROOT: stage } })
})
afterAll(async () => {
  await Promise.all(services.map(s => s.shutdown().catch(() => {})))
  await rm(stage, { recursive: true, force: true })
})
function service() {
  const native = new NativePluginService({
    stopped: () => {},
    host: async (method, value) => {
      if (method === 'profile.settings.read') return { ...settings }
      if (method === 'profile.settings.update') return { ...Object.assign(settings, value) }
      if (method === 'profile.processing.read') return { enabled: true, mode: 'deterministic-only', autoAcceptDeterministicFacts: false }
      if (method === 'profile.badge.update' || method === 'profile.terminal-event') return null
      throw new Error('Unexpected host call')
    },
    spawn(generation) {
      const child = fork(join(stage, 'dist/service.cjs'), ['--janusx-native-generation=' + generation], { execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
      child.stderr?.resume()
      return { send: packet => child.send(packet), listen: cb => { child.on('message', cb); return () => { child.off('message', cb) } },
        exited: cb => { child.on('exit', cb); return () => { child.off('exit', cb) } }, terminate: () => { child.kill() } }
    },
  })
  services.push(native)
  return native
}
async function view<T>(native: NativePluginService, method: string, input: unknown = null): Promise<T> {
  const result = await native.call(method, { project: null, input: JSON.parse(JSON.stringify(input)) }) as { ok: boolean; value: T; error?: string }
  if (!result.ok) throw new Error(result.error)
  return result.value
}
it('declares only view operations and explicitly requests access to personal memory', async () => {
  const manifest = parsePluginManifest(await readFile('plugins/personal-profile/manifest.json', 'utf8'))
  expect(manifest.native?.methods).toEqual(Object.values(profileViewMethods))
  expect(manifest.permissions).toContainEqual({ name: 'memory.personal' })
  expect(manifest.contributes.views.map(v => [v.location, v.scope])).toEqual([['workbench', 'application'], ['right', 'application'], ['settings', 'application']])
})
it('offers legacy data from a different profile only for an eligible first enable', async () => {
  const appData = join(stage, 'cross-profile')
  const profile = join(appData, 'JanusX-Dev')
  const legacy = join(appData, 'JanusX', 'janusx', 'knowledge')
  await mkdir(legacy, { recursive: true })
  expect(await alternateProfileSource(profile, appData)).toBe(legacy)
  expect(await alternateProfileSource(profile, appData, join(stage, 'explicit'))).toBeUndefined()
  expect(await alternateProfileSource(join(appData, 'Other'), appData)).toBeUndefined()
  const own = join(profile, 'janusx', 'knowledge')
  await mkdir(own, { recursive: true })
  expect(await alternateProfileSource(profile, appData)).toBeUndefined()
  await rm(own, { recursive: true })
  await markPluginDataReset(join(profile, 'janusx', 'plugins'), 'official.personal-profile')
  expect(await alternateProfileSource(profile, appData)).toBeUndefined()
})
it('exposes tools only while authorized and rejects stale approvals after reactivation', async () => {
  const registry = new ToolRegistry()
  let active: NativePluginService | undefined
  connectProfilePlugin(() => active)
  try {
    syncProfileTools(registry)
    expect(registry.list()).toEqual([])
    active = service()
    syncProfileTools(registry)
    const context = { workspaceId: '', workspaceRoot: '', signal: new AbortController().signal }
    const save = registry.get('user-memory.save')!
    expect(save.actionRisk).toBe('write')
    expect(registry.get('user-memory.forget')?.actionRisk).toBe('delete')
    expect(await registry.get('user-memory.search')!.execute({ query: 'sample' }, context)).toMatchObject({ matches: [] })
    active = undefined
    syncProfileTools(registry)
    expect(registry.list()).toEqual([])
    active = service()
    syncProfileTools(registry)
    await expect(save.execute({ content: 'sample' }, context)).rejects.toThrow('Personal profile unavailable')
  } finally {
    connectProfilePlugin(() => undefined)
    syncProfileTools(registry)
  }
})
it('recovers a failed migration, admits one reviewed memory, recalls it and preserves forgetting across restart and reset', async () => {
  const legacy = join(stage, 'app/janusx/knowledge'), directory = join(stage, 'plugin')
  const start = (allowLegacyImport: boolean) => ({ directory, applicationDataDirectory: join(stage, 'app'), allowLegacyImport })
  await mkdir(join(legacy, 'profile'), { recursive: true })
  await mkdir(join(legacy, 'facts'), { recursive: true })
  const oldProfile = JSON.stringify({ identity: 'Featured profile fixture' })
  await writeFile(join(legacy, 'profile/overrides.json'), oldProfile)
  const source = join(legacy, 'facts/facts.jsonl')
  await writeFile(source, '{interrupted line')
  await expect(service().start(start(true))).rejects.toThrow()
  await expect(readFile(join(directory, 'memory/migration.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  const engineering = JSON.stringify({ id: 'old-project', scope: 'project', provenance: { workspaceId: 'project' }, content: 'Project-only fact' }) + '\n'
  await writeFile(source, engineering)
  const native = service()
  await native.start(start(true))
  expect(await readFile(source, 'utf8')).toBe(engineering)
  expect(await readFile(join(directory, 'memory/facts/facts.jsonl'), 'utf8')).toBe('')
  expect(await view(native, 'profile.context')).toMatchObject({ overrides: { identity: 'Featured profile fixture' } })
  const event = { sessionId: 'fixture', sourceEventId: 'turn-1' }
  const remember = { input: { content: 'I prefer alpine notebooks for weekly reviews' }, event }
  const first = await native.call('host.user-memory.save', remember)
  expect(first).toMatchObject({ status: 'queued' })
  expect(await native.call('host.user-memory.save', remember)).toEqual(first)
  await expect.poll(async () => (await view<CandidateFact[]>(native, 'review.list')).length).toBe(1)
  const [candidate] = await view<CandidateFact[]>(native, 'review.list')
  await view(native, 'review.apply', await reviewCandidateInput(candidate))
  const recalled = () => native.call('host.recall', { query: 'alpine notebooks' })
  expect(await recalled()).toMatchObject({ compactContext: expect.stringContaining('alpine notebooks') })
  await view(native, 'settings.update', { useInChat: false })
  expect(await recalled()).toMatchObject({ compactContext: '' })
  await view(native, 'settings.update', { useInChat: true })
  await native.call('host.user-memory.forget', { input: { query: 'alpine notebooks', confirm: true } })
  expect(JSON.stringify(await recalled())).not.toContain('alpine notebooks')
  await native.shutdown()
  await expect(native.call('host.user-memory.save', remember)).rejects.toThrow()
  await writeFile(join(legacy, 'profile/overrides.json'), '{"identity":"later legacy edit"}')
  const restarted = service()
  await restarted.start(start(true))
  expect(await view(restarted, 'profile.context')).toMatchObject({ overrides: { identity: 'Featured profile fixture' } })
  expect(JSON.stringify(await restarted.call('host.recall', { query: 'alpine notebooks' }))).not.toContain('alpine notebooks')
  await restarted.shutdown()
  await rename(directory, directory + '-saved')
  const reset = service()
  await reset.start(start(false))
  expect(await view(reset, 'profile.context')).toMatchObject({ overrides: {} })
  await reset.shutdown()
  await writeFile(join(directory, 'memory/migration.json'), '{"version":2}')
  await expect(service().start(start(true))).rejects.toThrow()
  expect(await readFile(join(directory, 'memory/migration.json'), 'utf8')).toBe('{"version":2}')
}, 30000)
