// weave:plugins-integrations-remote
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { stringify } from 'smol-toml'
import { CodexManagedTransport } from '@janus-agent/janus-agent/superagent/native/codex-managed-transport'
import { createGrant, openBridge, tool as overviewTool } from './bridge.mjs'
import { readPinned, readWindows, selectTarget, verifyLocalMarker } from './windows.mjs'

assert.equal(process.platform, 'win32', 'Windows is required')
const selected = selectTarget(process.argv.slice(2))
const { target } = selected
const grant = createGrant({ localMarker: selected.localMarker })
const tool = grant.tool
const bin = process.env.JANUSX_TEST_CODEX_BIN ?? join(process.env.APPDATA,
  'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
let name
const pass = check => console.log('PASS', check)

// Local Responses fixture. Only the model decision is simulated. The app-server
// must discover the tool, execute it and include its result in the next request.
const path = '/' + randomUUID()
let returnedOutput
const model = createServer((req, res) => {
  if (req.method !== 'POST' || req.url !== path + '/responses') return res.writeHead(404).end()
  respond(req, res).catch(() => res.writeHead(400).end())
})
async function respond(req, res) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = JSON.parse(raw)
  const last = body.input.at(-1)
  if (last.type === 'function_call_output' && last.call_id === 'call_probe') returnedOutput = last.output
  const namespace = body.tools?.find(t => t.name === 'mcp__' + name && t.tools?.some(f => f.name === tool))
  const item = namespace && last.role === 'user' && JSON.stringify(last).includes('SAMPLE')
    ? { id: 'fc_probe', call_id: 'call_probe', type: 'function_call', namespace: namespace.name, name: tool,
        arguments: JSON.stringify({ target }), status: 'completed' }
    : { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'OK', annotations: [] }], status: 'completed' }
  const response = { id: 'resp_' + randomUUID(), object: 'response', model: body.model, created_at: 1 }
  const send = (type, data) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...data }) + '\n\n')
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  send('response.created', { response: { ...response, status: 'in_progress', output: [] } })
  send('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress' } })
  send('response.output_item.done', { output_index: 0, item })
  send('response.completed', { response: { ...response, output: [item], status: 'completed' } })
  res.end()
}

const events = []
const makeClient = () => new CodexManagedTransport(message => {
  if (message.id != null && message.method) {
    client.send({ id: message.id, error: { code: -32601, message: 'No interactive requests' } })
  } else events.push(message)
}, () => { process.exitCode = 1 })
let client = makeClient()

async function turn(threadId, text) {
  const { turn } = await client.call('turn/start', { threadId, input: [{ type: 'text', text, text_elements: [] }] })
  const until = Date.now() + (selected.pin && text === 'SAMPLE' ? 175000 : 25000)
  while (Date.now() < until) {
    const done = events.find(e => e.method === 'turn/completed' && e.params.threadId === threadId && e.params.turn.id === turn.id)
    if (done) {
      assert.equal(done.params.turn.status, 'completed')
      return events.filter(e => e.method === 'item/completed' && e.params.threadId === threadId && e.params.turnId === turn.id)
        .map(e => e.params.item)
    }
    await delay(50)
  }
  throw new Error('Turn deadline exceeded')
}

const start = async (config, threadId) => (await client.call(threadId ? 'thread/resume' : 'thread/start', {
  threadId,
  cwd, config, sandbox: 'read-only', approvalPolicy: 'never', modelProvider: 'fixture', model: 'gpt-5.4',
})).thread.id
const status = async threadId => (await client.call('mcpServerStatus/list', {
  threadId, serverName: name, detail: 'toolsAndAuthOnly',
})).data.find(row => row.name === name)
const call = (threadId, args, tool = overviewTool) => client.call('mcpServer/tool/call', {
  threadId, server: name, tool, arguments: args,
})
async function expectDenied(threadId, args, code, method = tool) {
  const reply = await call(threadId, args, method)
  assert.equal(reply.isError, true)
  assert.equal(reply.content[0].text, code)
}

const root = await mkdtemp(join(tmpdir(), 'janusx-remote-probe-'))
const cwd = join(root, 'workspace')
const configFile = join(root, 'config.toml')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(path|systemroot|windir|comspec|temp|tmp|pathext|programfiles|programfiles\(x86\))$/i.test(key)))
Object.assign(env, { USERPROFILE: root, HOME: root, CODEX_HOME: root, APPDATA: join(root, 'Roaming'),
  LOCALAPPDATA: join(root, 'Local'), NO_PROXY: '127.0.0.1,localhost' })
const bridge = await openBridge()
try {
  await mkdir(cwd)
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const config = {
    model: 'gpt-5.4', model_provider: 'fixture', check_for_update_on_startup: false,
    projects: { [cwd]: { trust_level: 'trusted' } }, analytics: { enabled: false }, feedback: { enabled: false },
    model_providers: { fixture: { name: 'Local test', base_url: 'http://127.0.0.1:' + model.address().port + path,
      wire_api: 'responses', requires_openai_auth: false } },
    mcp_servers: { remote: { enabled: false, command: 'existing-user-entry' } },
  }
  await writeFile(configFile, stringify(config))
  console.log(execFileSync(bin, ['--version'], { env, cwd, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim())
  await client.start({ command: bin, cwd, env, args: [] })
  const registered = (await client.call('config/read', { cwd })).config.mcp_servers
  name = ['remote', 'janusx_remote', 'janusx_remote_2'].find(key => !Object.hasOwn(registered, key))
  assert.equal(name, 'janusx_remote')
  const panel = []
  const registration = bridge.register(grant)
  if (selected.pin) registration.tool_timeout_sec = 165
  const a = await start({ ['mcp_servers.' + name]: registration })
  const inventory = await status(a)
  assert.deepEqual(Object.keys(inventory?.tools ?? {}), [tool])
  await expectDenied(a, { target }, 'UNBOUND')
  assert.equal(await readFile(configFile, 'utf8'), stringify(config))
  pass('unbound thread denied, conflicting remote config preserved')
  const other = createGrant()
  const b = await start({ ['mcp_servers.' + name]: bridge.register(other) })
  other.authorize(b, 'OTHER', () => ({ version: '1.2.3', freeKiB: 0, processes: 1 }))
  await expectDenied(b, { target }, 'NOT_ALLOWED', overviewTool)
  assert.equal((await call(b, { target: 'OTHER' })).structuredContent.target, 'OTHER')
  const read = selected.pin ? readPinned : readWindows
  grant.authorize(a, target, selected.localMarker ? verifyLocalMarker : signal => read(selected, signal))
  grant.subscribe(e => panel.push(e))
  await expectDenied(a, { target: 'OTHER' }, 'NOT_ALLOWED')
  await expectDenied(a, { target, command: 'denied' }, 'NOT_ALLOWED')
  assert.deepEqual(panel, [])
  pass('cross-thread and extra arguments denied')
  const items = await turn(a, 'SAMPLE')
  const calls = items.filter(i => i.type === 'mcpToolCall')
  if (panel.at(-1)?.state === 'failed') throw new Error('Windows sample: ' + panel.at(-1).code)
  assert.equal(calls.length, 1)
  const [result] = calls
  assert.equal(result.server, name)
  assert.equal(result.tool, tool)
  assert.equal(result.status, 'completed')
  assert.deepEqual(panel.map(p => p.state), ['running', 'completed'])
  assert.equal(panel[0].operationId, panel[1].operationId)
  assert.deepEqual(JSON.parse(result.result.content[0].text), panel[1])
  assert.ok(returnedOutput?.includes(panel[1].operationId))
  if (selected.localMarker) {
    assert.ok(panel[1].separateProcess && panel[1].matched && panel[1].cleared)
    assert.ok(returnedOutput.includes('cleared'))
    pass('Codex turn → MCP → isolated local PSRP marker set, read back and cleared → model fixture and panel subscriber')
  } else {
    assert.ok(returnedOutput.includes(panel[1].version))
    assert.ok(returnedOutput.includes(String(panel[1].freeKiB)))
    assert.ok(returnedOutput.includes(String(panel[1].processes)))
    const via = selected.pin ? 'WinRM HTTPS (verified certificate, Windows credential dialog)' : selected.host ? 'WinRM HTTPS' : 'local PSRP'
    pass('Codex turn → MCP → ' + via + ' → model fixture and panel subscriber')
    if (selected.pin) {
      const { version, freeKiB, processes } = panel[1]
      console.log('Verified overview', JSON.stringify({ version, freeKiB, processes }))
    }
  }
  await expectDenied(a, { target }, 'ALREADY_ATTEMPTED')
  grant.revoke()
  await expectDenied(a, { target }, 'REVOKED')
  pass('no replay, revocation')
  const c = await start()
  const d = await start()
  await turn(c, 'BOOT')
  assert.equal(await status(c), undefined)
  const stub = createGrant()
  const entry = bridge.register(stub)
  await start({ ['mcp_servers.' + name]: entry }, c)
  await turn(c, 'AFTER_RESUME')
  assert.equal(await status(c), undefined)
  pass('active resume did not inject a new server')
  // Only an unprivileged fixture can enter the throwaway disk configuration.
  await writeFile(configFile, stringify({ ...config, mcp_servers: { ...config.mcp_servers, [name]: entry } }))
  await client.call('config/mcpServer/reload', {})
  await turn(c, 'ADDED')
  await turn(d, 'OBSERVE')
  stub.authorize(c, 'FIXTURE', () => ({ version: '4.5.6', freeKiB: 1, processes: 2 }))
  await expectDenied(d, { target: 'FIXTURE' }, 'UNBOUND', overviewTool)
  assert.equal((await call(c, { target: 'FIXTURE' })).structuredContent.target, 'FIXTURE')
  stub.revoke()
  pass('disk reload reached both threads, shared fixture rejected the wrong thread ID')
  await writeFile(configFile, stringify(config))
  await client.call('config/mcpServer/reload', {})
  await turn(c, 'REMOVED')
  await turn(d, 'CHECK')
  assert.equal(await status(c), undefined)
  assert.equal(await status(d), undefined)
  pass('disk removal reflected in both threads after next turn')
  await client.stop()
  client = makeClient()
  await client.start({ command: bin, cwd, env, args: [] })
  const fresh = createGrant()
  const restored = await start({ ['mcp_servers.' + name]: bridge.register(fresh) }, c)
  assert.equal(restored, c)
  await expectDenied(restored, { target: 'FIXTURE' }, 'UNBOUND', overviewTool)
  fresh.authorize(restored, 'RESUMED', () => ({ version: '4.5.6', freeKiB: 1, processes: 2 }))
  assert.equal((await call(restored, { target: 'RESUMED' })).structuredContent.target, 'RESUMED')
  assert.equal(await readFile(configFile, 'utf8'), stringify(config))
  pass('cold resume, same thread ID, new registration and explicit authorization')
} finally {
  grant.revoke()
  try {
    await client.stop()
  } finally {
    await bridge.close()
    model.close()
    model.closeAllConnections()
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
