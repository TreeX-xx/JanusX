// Real Codex app-server + production host bridge + native plugin + loopback SSH. No cloud model or user profile.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { build } from 'esbuild'
import { CodexManagedTransport } from '@janus-agent/janus-agent/superagent/native/codex-managed-transport'
import { cid, file, notes, thumb, nativeRemote, panelClient, sshFixture, until, codexBinary as bin, modelFixture } from './remote-fixture.mjs'

const name = 'janusx_remote_2'
const tool = 'remote_list_containers'

test('managed Codex discovers and invokes Remote, sees panel approval and loses access on revocation', { timeout: 90000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-remote-call-'))
  let client
  t.after(async () => {
    if (!client) return
    // On Windows taskkill and process exit can race. Recheck ownership through the transport.
    try { await client.stop() } catch (error) {
      if (process.platform !== 'win32') throw error
      await client.stop()
    }
  })
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 6 }))
  const cwd = join(root, 'workspace')
  const configFile = join(root, 'config.toml')
  await mkdir(cwd)
  await mkdir('.cache', { recursive: true })
  const entry = resolve('.cache/remote-host-' + randomUUID() + '.mjs')
  t.after(() => rm(entry, { force: true }))
  const paths = join(root, 'desktop-paths.mjs')
  await writeFile(paths, 'export const app = { getPath: () => ' + JSON.stringify(root) + ' }')
  await build({ alias: { electron: paths }, stdin: { contents: [
    "export { RemoteSessions } from './src/main/plugins/remote-sessions'",
    "export { AgentHookBridge } from './src/main/notifications/agent-hook-bridge'",
    "export { codexWorkflowCliArgs } from './src/main/plugins/codex-session-mcp'",
  ].join('\n'), resolveDir: process.cwd() }, outfile: entry, bundle: true, packages: 'external', platform: 'node', format: 'esm' })
  const { RemoteSessions, AgentHookBridge, codexWorkflowCliArgs } = await import(pathToFileURL(entry).href)
  const ssh = await sshFixture()
  t.after(ssh.close)
  const native = await nativeRemote(root)
  t.after(() => native.shutdown())
  const sessions = new RemoteSessions()
  const events = [], badges = []
  let enabled = true
  sessions.configure({ backend: () => enabled ? native : undefined, project: async () => ({ root: cwd }), badge: (...args) => badges.push(args) })
  const bridge = new AgentHookBridge({ onPayload() {}, onRemote: (id, token) => sessions.authorize(id, token) })
  await bridge.start()
  t.after(async () => { sessions.clear(); await bridge.stop() })
  const terminal = randomUUID()
  const access = await sessions.open(terminal, 'test', cwd, bridge.getEnv().JANUSX_HOOK_PORT)
  sessions.select(terminal)
  const scope = { projectId: 'test', root: cwd }
  const owner = randomUUID()
  const panel = panelClient(input => sessions.panel(native, scope, owner, input, new AbortController().signal))
  const model = await modelFixture(cwd, name, tool, {
    mcp_servers: { janusx_remote: { enabled: false, command: 'existing-user-entry' } },
  })
  t.after(model.close)
  const { outputs, config } = model
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(path|systemroot|windir|comspec|temp|tmp|pathext|programfiles|programfiles\(x86\))$/i.test(key)))
  Object.assign(env, { USERPROFILE: root, HOME: root, CODEX_HOME: root, APPDATA: join(root, 'Roaming'),
    LOCALAPPDATA: join(root, 'Local'), NO_PROXY: '127.0.0.1,localhost', GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0' })
  await writeFile(configFile, config)
  const args = await codexWorkflowCliArgs(undefined, bin, [], cwd, env, undefined, access.url)
  assert.ok(args.some(arg => arg.startsWith('mcp_servers.' + name + '=')))
  assert.ok(!JSON.stringify(args).includes(access.token))
  client = new CodexManagedTransport(message => {
    if (message.id != null && message.method) client.send({ id: message.id, error: { code: -32601, message: 'No interactive requests' } })
    else events.push(message)
  }, () => {})
  await client.start({ command: bin, cwd, env: { ...env, JANUSX_HOOK_REMOTE_TOKEN: access.token }, args })
  const start = async () => (await client.call('thread/start', { cwd, sandbox: 'read-only', approvalPolicy: 'never',
    modelProvider: 'fixture', model: 'gpt-5.4' })).thread.id
  const threadId = await start()
  access.bind(threadId)
  const status = await client.call('mcpServerStatus/list', { threadId, serverName: name, detail: 'toolsAndAuthOnly' })
  assert.deepEqual(Object.keys(status.data.find(row => row.name === name)?.tools ?? {}).sort(), [
    'remote_get_operation', 'remote_get_overview', tool, 'remote_propose_config', 'remote_propose_container', 'remote_read_config', 'remote_read_logs',
    'remote_list_directory', 'remote_read_file', 'remote_propose_file',
  ].sort())
  const call = async (toolName, input = {}, thread = threadId) => client.call('mcpServer/tool/call', {
    threadId: thread, server: name, tool: toolName, arguments: input,
  })
  const data = async (name, args) => {
    const response = await call(name, args)
    assert.ok(!response.isError, response.content[0].text)
    return JSON.parse(response.content[0].text)
  }
  assert.equal((await call(tool)).isError, true)
  assert.equal((await panel.snapshot()).managed, true)
  await panel.action('connect', ssh.credentials)
  await panel.action('verify', (await panel.wait(s => s.phase === 'verify')).fingerprint)
  await panel.wait(s => s.bound)
  assert.equal((await data('remote_get_overview')).data.sample.hostname, 'TEST-01')
  await panel.action('folder', '')
  assert.ok((await call('remote_list_directory')).isError)
  await panel.action('shareFolder', true)
  const { folderId, entries } = (await data('remote_list_directory')).data
  assert.ok(entries.some(e => e.name === 'notes.txt'))
  const itemPath = { folderId, path: 'notes.txt' }
  const doc = (await data('remote_read_file', itemPath)).data
  assert.equal(doc.text, 'Atlas release\r\n')
  const picture = await call('remote_read_file', { folderId, path: 'preview.png' })
  assert.equal(picture.content[1].type, 'image')
  assert.equal(picture.content[1].data, thumb.toString('base64'))
  assert.ok((await call('remote_propose_file', { ...itemPath, action: 'download', local: 'forbidden' })).isError)
  const proposalFile = await data('remote_propose_file', { ...itemPath, action: 'editFile', text: 'Release ready\n', version: doc.version })
  assert.equal(proposalFile.operation.state, 'pending')
  assert.equal(ssh.f.files.get(notes).toString(), doc.text)
  const pendingFile = (await panel.snapshot()).pending
  assert.equal(pendingFile.id, proposalFile.operation.id)
  assert.equal(pendingFile.edit.to, 'Release ready\r\n')
  await panel.action('approve', pendingFile.id)
  await panel.wait(s => !s.busy)
  assert.equal((await data('remote_get_operation', { id: pendingFile.id })).operation.state, 'completed')
  assert.equal((await data('remote_read_file', itemPath)).data.text, 'Release ready\r\n')
  await panel.action('shareFolder', false)
  assert.ok((await call('remote_read_file', itemPath)).isError)
  await panel.action('select', 'Ubuntu-24.04')
  assert.equal((await call(tool, { command: 'invalid' })).isError, true)
  const { turn } = await client.call('turn/start', { threadId, input: [{ type: 'text', text: 'READ_CONTAINERS', text_elements: [] }] })
  await until(() => events.some(e => e.method === 'turn/completed' && e.params.turn.id === turn.id), Boolean, 25000)
  const item = events.find(e => e.method === 'item/completed' && e.params.item.type === 'mcpToolCall')?.params.item
  assert.equal(item?.status, 'completed')
  const listed = JSON.parse(item.result.content[0].text)
  assert.equal(listed.operation.id, (await panel.snapshot()).history[0].id)
  assert.ok(outputs.some(s => s.includes(listed.operation.id)))
  assert.equal((await data('remote_read_logs', { id: cid })).data.name, 'nginx')
  await panel.action('open', { path: file, reloadId: cid })
  const fileData = (await data('remote_read_config')).data
  const change = await data('remote_propose_config', { version: fileData.version, before: '10m;', after: '100m;' })
  assert.equal(change.operation.state, 'pending')
  assert.equal(ssh.f.writes, 0)
  assert.ok(badges.some(([id, target, distro, pending]) => id === terminal && target === 'Atlas' && pending && distro === 'Ubuntu-24.04'))
  const other = await start()
  assert.equal((await call(tool, {}, other)).isError, true)
  sessions.select('unrelated')
  assert.equal((await panel.send('approve', change.operation.id)).ok, false)
  assert.equal(ssh.f.writes, 0)
  sessions.select(terminal)
  await panel.snapshot()
  await panel.action('approve', change.operation.id)
  await panel.wait(s => !s.busy)
  assert.equal((await data('remote_get_operation', { id: change.operation.id })).operation.state, 'completed')
  assert.equal(ssh.f.reloads, 1)
  const proposal = await data('remote_propose_container', { id: cid, action: 'stop' })
  await panel.action('reject', proposal.operation.id)
  assert.equal((await data('remote_get_operation', { id: proposal.operation.id })).operation.state, 'rejected')
  assert.equal(ssh.f.starts, 0)
  access.bind(other)
  assert.equal((await call(tool)).isError, true)
  assert.equal((await call(tool, {}, other)).isError, true)
  assert.equal((await panel.snapshot()).bound, false)
  enabled = false
  assert.equal(sessions.authorize(terminal, access.token), undefined)
  assert.equal(await readFile(configFile, 'utf8'), config)
  assert.ok(!JSON.stringify([events, outputs, badges]).includes(ssh.credentials.password))
})
