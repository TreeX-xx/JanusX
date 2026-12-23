import { expect, it } from 'vitest'
import { fork, execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { build } from 'esbuild'
import { parse as parseToml } from 'smol-toml'
import { NativePluginService } from '../../src/main/plugins/native-service'
import { PluginService } from '../../src/main/plugins/service'
import { openWorkflowChat } from '../../src/main/plugins/workflow-chat'
import { PluginMcpClients } from '../../src/main/plugins/mcp-clients'
import { projectWorkflowLaunch, workflowCliArgs, workflowReadTools, workflowTools, type McpLaunch } from '../../src/main/plugins/session-mcp'
import { workflowWorkerStart } from '../../src/main/janus/superagent/workflow-mcp'
import { ProjectWorkflowKnowledge } from '../../src/main/janus/superagent/project-workflow-knowledge'
import { packagePlugin } from '../../scripts/plugins/package-plugin.mjs'

it('installs a signed market package, connects chat and terminals through the real launcher, pins running clients and rolls back', async () => {
  const root = await mkdtemp(join(tmpdir(), 'weave-market-'))
  const platform = process.platform + '-' + process.arch
  const workspace = join(root, 'workspace'), stage = join(root, 'stage'), directory = join(root, 'plugins'), output = join(root, 'signed')
  const plugin = resolve('plugins/weave'), meta = JSON.parse(await readFile(join(plugin, 'release.json'), 'utf8'))
  const manifest = JSON.parse(await readFile(join(plugin, 'manifest.json'), 'utf8')), id = manifest.id
  const key = generateKeyPairSync('ed25519'), keys = { test: key.publicKey.export({ type: 'spki', format: 'pem' }).toString() }
  const legacyId = 'official.workflowx'
  const trust = { keys, nativePlugins: { [id]: ['test'], [legacyId]: ['test'] } }
  const launcher = join(root, 'plugin-mcp.cjs')
  const launch: McpLaunch = { command: process.execPath, args: [launcher, id, 'weave'], env: { JANUSX_PLUGIN_HOME: directory } }
  const paths = { codex: join(root, 'home', 'config.toml'), claude: join(root, 'home', '.claude.json') }
  const registrations = new PluginMcpClients(join(root, 'receipts.json'), 'weave', paths, launch)
  const legacy = new PluginMcpClients(join(root, 'old.json'), 'workflowx', paths, {
    ...launch, args: [launcher, legacyId, 'workflowx'],
  })
  const hostVersion = '0.9.14'
  const service = new PluginService({ directory, official: { ...trust, hostVersion, platform },
    migrateWeaveClients: async () => {
      const probe = await openWorkflowChat(launch, AbortSignal.timeout(10_000))
      await probe.close()
      return registrations.migrateFrom(legacy)
    },
    resolveProject: async () => ({ root: workspace, name: 'Fixture' }), removeMcpClients: async () => registrations.removeOwned(),
    changed() {}, event() {}, openView() {}, toast() {}, createNativeService(_record, packageDirectory, stopped) {
      return new NativePluginService({ stopped, host: async method => { if (method === 'mcp.clients.status') return registrations.status(); throw new Error(method) },
        spawn(generation) {
          const child = fork(join(packageDirectory, manifest.native.entry), ['--janusx-native-generation=' + generation], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: [] })
          return { send: packet => { child.send(packet) }, listen: handler => { child.on('message', handler); return () => { child.off('message', handler) } },
            exited: handler => { child.on('exit', handler); return () => { child.off('exit', handler) } }, terminate: () => { child.kill() } }
        } })
    } })
  const controllers: Awaited<ReturnType<typeof openWorkflowChat>>[] = []
  const signal = AbortSignal.timeout(50_000)
  const connect = async () => { const chat = await openWorkflowChat(launch, signal); controllers.push(chat); return chat }
  async function pack(version: string, includeMcp = true, identity = id) {
    const mcp = { ...manifest.native.mcp, command: identity === legacyId ? 'workflowx' : 'weave' }
    await writeFile(join(stage, 'manifest.json'), JSON.stringify({ ...manifest, id: identity, version, native: { ...manifest.native, mcp: includeMcp ? mcp : undefined } }))
    const name = identity + '-' + version
    const pkg = await packagePlugin({ ...meta, platforms: [...new Set([...meta.platforms, platform])], url: 'https://example.com/' + name + '.jxp', directory: stage, output, keys, keyId: 'test',
      privateKey: key.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() })
    return { pkg, bytes: await readFile(join(output, name + '.jxp')) }
  }
  try {
    await mkdir(workspace); await mkdir(dirname(paths.codex), { recursive: true })
    await writeFile(paths.codex, '# keep\nmodel = "custom"\n')
    await writeFile(paths.claude, '{"mcpServers":{"weave":{"command":"my-own"}}}')
    await build({ entryPoints: ['src/main/plugins/plugin-mcp-entry.ts'], outfile: launcher, bundle: true, platform: 'node', mainFields: ['module', 'main'], format: 'cjs',
      plugins: [{ name: 'test-signing-identity', setup(b) {
        b.onResolve({ filter: /^\.\.\/\.\.\/\.\.\/package\.json$/ }, () => ({ path: 'desktop', namespace: 'test-host' }))
        b.onLoad({ filter: /.*/, namespace: 'test-host' }, () => ({ contents: JSON.stringify({ version: hostVersion }), loader: 'json' }))
        b.onResolve({ filter: /plugins\/catalog\/trust\.json$/ }, () => ({ path: 'keys', namespace: 'fixture' }))
        b.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: JSON.stringify(trust), loader: 'json' }))
      } }] })
    execFileSync(process.execPath, [join(plugin, 'build.mjs')], { env: { ...process.env, JANUSX_PLUGIN_BUILD_ROOT: stage } })
    const original = await pack(manifest.version)
    await service.initialize()
    await service.installPackage((await pack('0.2.0', true, legacyId)).bytes)
    await service.enable(legacyId, ['project'])
    await writeFile(join(directory, 'data', legacyId, 'native', 'saved.json'), '{"user":"kept"}')
    await legacy.change({ client: 'codex', revision: (await legacy.status())[0].revision, register: true })
    await service.installPackage(original.bytes)
    expect((await legacy.status())[0].state).toBe('registered')
    expect(await service.projectMcpCommand(id, 'project')).toBeUndefined()
    await service.enable(id)
    expect(service.snapshot().plugins.map(plugin => plugin.manifest.id)).toEqual([id])
    expect(service.snapshot().plugins[0].projects).toEqual(['project'])
    expect(await readFile(join(directory, 'data', id, 'native', 'saved.json'), 'utf8')).toBe('{"user":"kept"}')
    expect((await registrations.status())[0].state).toBe('registered')
    expect(await readFile(paths.codex, 'utf8')).not.toContain('workflowx')
    expect(await readFile(paths.codex, 'utf8')).toContain('model = "custom"')
    expect(await service.projectMcpCommand(id, 'project')).toBe('weave')
    expect(await readdir(workspace)).toEqual([])
    const old = await connect()
    expect(old.instructions).toContain('脉络 Weave')
    expect(old.tools.map(tool => tool.name)).toEqual(['weave_read'])
    const scoped = await openWorkflowChat(projectWorkflowLaunch(launch, workspace), signal, async () => {})
    controllers.push(scoped)
    expect(scoped.tools.map(tool => tool.name).sort()).toEqual([...workflowTools].sort())
    const note = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await scoped.tools.find(tool => tool.name === name)!.execute({ id: name, name, arguments: args }, signal)
      expect(result.isError, result.content).not.toBe(true)
      return JSON.parse(result.content)
    }
    const preview = await note('weave_init', { name: 'Market workspace' })
    expect(await readdir(workspace)).toEqual([])
    await note('weave_init', { previewId: preview.previewId })
    const owner = (await note('weave_list')).items[0].ref
    const page = await note('weave_get', { ref: owner })
    let optedIn = true
    const source = new ProjectWorkflowKnowledge(async id => id === 'project' ? workspace : undefined, async () => optedIn,
      async project => await service.projectMcpCommand(id, project) ? launch : undefined)
    const ref = 'weave:' + owner
    expect(await source.search('project', '', new AbortController().signal)).toContainEqual(expect.objectContaining({ ref }))
    const pinned = await source.resolve('project', [ref])
    expect(pinned).toMatchObject([{ ref, version: page.hash, text: page.text }])
    const coordinator = (await source.open('project', signal))!
    controllers.push(coordinator)
    expect(coordinator.tools.map(row => row.name).sort()).toEqual([...workflowReadTools].sort())
    expect(coordinator.tools.every(row => row.coordinatorAccess === 'read')).toBe(true)
    await expect(source.resolve('other-project', [ref])).rejects.toThrow('Weave')
    const missing = ref + '-removed'
    await expect(source.resolve('project', [missing])).rejects.toThrow(missing)
    const proposal = await note('weave_write', { path: page.path, expectedHash: page.hash, text: page.text + 'Deploy after checks pass.\n' })
    await note('weave_write', { path: page.path, previewId: proposal.previewId })
    expect(await readFile(join(workspace, '.weave/module.md'), 'utf8')).toContain('Deploy after checks pass.')
    const updated = await source.resolve('project', [ref])
    expect(updated[0].version).not.toBe(pinned[0].version)
    expect(updated[0].text).toContain('Deploy after checks pass.')
    expect(pinned[0].text).not.toContain('Deploy after checks pass.')
    optedIn = false
    await expect(source.authorize('project', pinned[0].workspacePath)).rejects.toThrow('revoked')
    await expect(source.resolve('project', [ref])).rejects.toThrow('Weave')
    await expect(source.resolve('project', [])).resolves.toEqual([])
    const get = coordinator.tools.find(row => row.name === 'weave_get')!
    expect((await get.execute({ name: 'weave_get', id: 'revoked', arguments: { ref: owner } }, signal)).isError).toBe(true)

    const read = (chat: typeof old, resource: string) => chat.tools.find(tool => tool.name === 'weave_read')!.execute({ id: 'read', name: 'weave_read', arguments: { resource } }, signal)
    expect((await read(old, 'engineeringX')).content).toContain('Use this checklist during implementation')
    expect((await read(old, 'knowledge')).content).toContain('.weave/')
    const native = service.officialNative(id, 'project')!
    const rows = await native.call('clients.status', { instanceId: 'test', input: {} }) as Awaited<ReturnType<typeof registrations.status>>
    const codex = rows.find(row => row.client === 'codex')!, claude = rows.find(row => row.client === 'claude')!
    expect(claude.state).toBe('conflict')
    await expect(registrations.change({ client: 'claude', revision: claude.revision, register: true })).rejects.toThrow()
    await registrations.change({ client: 'codex', revision: codex.revision, register: true })
    expect((await registrations.status()).find(row => row.client === 'codex')?.state).toBe('registered')
    const v2 = manifest.version.split('.').map(Number); v2[2]++
    const entry = join(stage, manifest.native.mcp.entry)
    const code = await readFile(entry, 'utf8')
    // Mark the embedded prompt regardless of its first sentence or encoded punctuation.
    const prompt = /(\binstructions:\s*[`'"])/
    expect(code).toMatch(prompt)
    await writeFile(entry, code.replace(prompt, '$1revision two · ').replace('Use this checklist during implementation', 'Second revision: Use this checklist during implementation'))
    const next = await pack(v2.join('.'))
    await service.installOfficial(next.bytes, next.pkg.signed, { digest: service.snapshot().plugins[0].digest, version: v2.join('.') })
    const newer = await connect()
    expect(newer.instructions).toContain('revision two')
    expect((await read(newer, 'engineeringX')).content).toContain('Second revision')
    expect((await read(old, 'engineeringX')).content).not.toContain('Second revision')
    await expect(service.uninstall(id)).rejects.toThrow('Close the independent MCP clients')
    await service.disable(id); await service.rollback(id); await service.enable(id, ['project'])
    expect((await connect()).instructions).toBe(old.instructions)
    await Promise.all(controllers.splice(0).map(client => client.close()))
    await writeFile(join(workspace, 'design.md'), 'project-owned Note')
    // Ownership survives an upgrade that stops advertising MCP. Failed cleanup is retryable.
    v2[2]++
    const withoutMcp = await pack(v2.join('.'), false)
    await service.installOfficial(withoutMcp.bytes, withoutMcp.pkg.signed, { digest: service.snapshot().plugins[0].digest, version: v2.join('.') })
    const receiptPath = join(root, 'receipts.json')
    const receipt = await readFile(receiptPath)
    await writeFile(receiptPath, '{')
    await expect(service.uninstall(id)).rejects.toThrow()
    expect(service.snapshot().plugins.some(plugin => plugin.manifest.id === id)).toBe(true)
    expect(await readFile(paths.codex, 'utf8')).toContain('weave')
    await writeFile(receiptPath, receipt)
    await service.uninstall(id)
    await expect(readFile(receiptPath)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(paths.codex, 'utf8')).toContain('model = "custom"')
    expect(await readFile(paths.codex, 'utf8')).not.toContain('weave')
    expect(await readFile(paths.claude, 'utf8')).toContain('my-own')
    expect(await readFile(join(workspace, 'design.md'), 'utf8')).toBe('project-owned Note')
    expect(await readFile(join(workspace, '.weave/module.md'), 'utf8')).toContain('Deploy after checks pass.')
    if (process.env.JANUSX_WEAVE_TEST_ARTIFACTS) {
      const dir = process.env.JANUSX_WEAVE_TEST_ARTIFACTS
      await mkdir(dir, { recursive: true }); await cp(join(output, original.pkg.basename + '.jxp'), join(dir, original.pkg.basename + '.jxp'))
    }
  } finally {
    await Promise.all(controllers.map(client => client.close())); await service.dispose(); await rm(root, { recursive: true, force: true })
  }
})

it('preserves restrictions while forwarding the exact selected launch to Codex and Claude', async () => {
  const launch = { command: '/a path/node', args: ['C:\\路径\\a "name".cjs'], env: { PATH_VALUE: 'a\nb' } }
  const [, toml] = workflowCliArgs('codex', launch)
  expect((parseToml(toml).mcp_servers as any).weave).toMatchObject(launch)
  expect(JSON.parse(workflowCliArgs('claude', launch)[1]).mcpServers).toEqual({ weave: launch })
  const opts = { cwd: '/checkout', worker: { backend: 'codex' }, configure: async () => ({ approvalPolicy: 'on-request', developerInstructions: 'assigned scope',
    config: { mcp_servers: { foreign: { enabled: false }, janus_worker: { enabled: true } } } }) } as any
  const restricted = await workflowWorkerStart(opts, launch).configure({})
  expect(restricted.developerInstructions).toContain('assigned scope')
  expect(restricted.developerInstructions).toContain('read-only project knowledge')
  expect(restricted).toMatchObject({ approvalPolicy: 'on-request', config: { mcp_servers: {
    foreign: { enabled: false }, janus_worker: { enabled: true }, weave: { ...projectWorkflowLaunch(launch, opts.cwd, { worker: true }), enabled_tools: workflowReadTools, default_tools_approval_mode: 'prompt', tools: Object.fromEntries(workflowReadTools.map(name => [name, { approval_mode: 'approve' }])) } } } })
  expect(workflowWorkerStart({ ...opts, worker: { backend: 'claude' } }, launch).workflowMcp).toEqual(projectWorkflowLaunch(launch, opts.cwd, { worker: true }))
})

it('retries a rename without taking over edited or conflicting client entries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'weave-upgrade-'))
  const paths = { claude: join(root, 'claude.json'), codex: join(root, 'config.toml') }
  const setup = (name: 'weave' | 'workflowx') => new PluginMcpClients(join(root, name + '.json'), name, paths,
    { command: 'node', args: ['/stable/plugin-mcp.js', 'official.' + name, name], env: {} })
  const before = setup('workflowx'), after = setup('weave')
  try {
    for (const { client, revision } of await before.status()) await before.change({ client, revision, register: true })
    const original = await readFile(paths.claude, 'utf8')
    const conflict = JSON.parse(original)
    conflict.mcpServers.weave = { command: 'other' }
    await writeFile(paths.claude, JSON.stringify(conflict))
    const manual = (await readFile(paths.codex, 'utf8')).replace('/stable/', '/custom/')
    await writeFile(paths.codex, manual)
    expect(await after.migrateFrom(before)).toBe(false)
    expect(await readFile(paths.claude, 'utf8')).toEqual(JSON.stringify(conflict))
    expect(await readFile(paths.codex, 'utf8')).toBe(manual)
    await writeFile(paths.claude, original)
    const standalone = new PluginMcpClients(join(root, 'weave.json'), 'weave', paths,
      { command: 'node', args: ['/local/weave-mcp.cjs'], env: {} })
    expect(await standalone.migrateFrom(before)).toBe(false)
    expect((await standalone.status())[1].state).toBe('registered')
    expect(await readFile(paths.claude, 'utf8')).toContain('weave-mcp.cjs')
    expect(await readFile(paths.claude, 'utf8')).not.toContain('workflowx')
    await writeFile(paths.codex, manual.replace('/custom/', '/stable/'))
    expect(await after.migrateFrom(before)).toBe(true)
    expect(await after.migrateFrom(before)).toBe(true)
    expect(await readFile(paths.claude, 'utf8')).toContain('official.weave')
    expect((await after.status()).every(row => row.state === 'registered')).toBe(true)
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('registers both external clients on request and leaves subsequently edited configuration alone', async () => {
  const root = await mkdtemp(join(tmpdir(), 'weave-registration-'))
  const paths = { claude: join(root, 'claude.json'), codex: join(root, 'config.toml') }
  const launch = { command: 'node', args: ['/stable/plugin-mcp.js', 'official.weave', 'weave'], env: {} }
  const clients = new PluginMcpClients(join(root, 'receipts.json'), 'weave', paths, launch)
  try {
    const rows = await clients.status()
    expect(rows.every(row => row.state === 'absent')).toBe(true)
    for (const { client, revision } of rows) await clients.change({ client, revision, register: true })
    const installed = await clients.status()
    expect(installed.every(row => row.state === 'registered')).toBe(true)
    const claude = installed.find(row => row.client === 'claude')!
    await clients.change({ client: 'claude', revision: claude.revision, register: false })
    expect(JSON.parse(await readFile(paths.claude, 'utf8')).mcpServers).toEqual({})
    const unregistered = (await clients.status()).find(row => row.client === 'claude')!
    await clients.change({ client: 'claude', revision: unregistered.revision, register: true })
    const manual = JSON.parse(await readFile(paths.claude, 'utf8'))
    manual.mcpServers.weave.args.push('--custom')
    const edited = JSON.stringify(manual)
    await writeFile(paths.claude, edited)
    const changed = 'model = "user draft with unfinished edits'
    await writeFile(paths.codex, changed)
    await clients.removeOwned()
    expect(await readFile(paths.codex, 'utf8')).toBe(changed)
    expect(await readFile(paths.claude, 'utf8')).toBe(edited)
  } finally { await rm(root, { recursive: true, force: true }) }
})
