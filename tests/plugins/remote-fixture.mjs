// All credentials/host keys live in this loopback test. No incoming command is evaluated.
import { fork } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { stringify } from 'smol-toml'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { NativePeer } from '@janusx/plugin-sdk/native'

const { Server, utils } = createRequire(new URL('../../plugins/remote/package.json', import.meta.url))('ssh2')
export const cid = 'b'.repeat(64)
export const file = '/srv/atlas/nginx/nginx.conf'
export const original = 'server {\n    listen 80;\n    client_max_body_size 10m;\n}\n'
const pipe = 'npipe:////./pipe/docker_engine'
const socket = 'unix:///var/run/docker.sock'
const hash = s => createHash('sha256').update(s).digest('hex')
const b64 = str => Buffer.from(str).toString('base64')
export const desktop = 'C:\\Users\\ops\\Desktop'
export const notes = desktop + '\\notes.txt'
export const thumb = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sA/8AAAAASUVORK5CYII=', 'base64')

// Closed in-memory filesystem. Never evaluate incoming command text or resolve a path on the test host.
function fileFixture() {
  const files = new Map([
    [desktop, null], [desktop + '\\Archive', null], [notes, Buffer.from('Atlas release\r\n')],
    [desktop + '\\升级计划.md', Buffer.from('# 版本计划\n')],
    [desktop + '\\compose.yaml', Buffer.from('services: {}\n')], [desktop + '\\preview.png', thumb],
    [desktop + '\\service.log', Buffer.from('normal\npassword: sensitive-value\n')],
    [desktop + '\\design.zip', Buffer.from([0, 1, 255])], [desktop + '\\secrets.json', Buffer.from('private')],
    [desktop + '\\Archive\\April.csv', Buffer.from('time,total\n9,2\n')],
  ])
  const { STATUS_CODE: status, OPEN_MODE: mode } = utils.sftp
  const transport = accept => {
    const sftp = accept().on('error', () => {})
    let path, writing
    const fail = id => sftp.status(id, status.FAILURE)
    sftp.on('OPEN', (id, filename, flags) => {
      if (!filename.startsWith('/C:/Users/ops/Desktop/')) return fail(id)
      path = filename.slice(1).replaceAll('/', '\\')
      writing = Boolean(flags & mode.WRITE)
      if (writing) {
        if (!(flags & mode.EXCL) || files.has(path)) return fail(id)
        files.set(path, Buffer.alloc(0))
      } else if (!files.get(path)) return fail(id)
      sftp.handle(id, Buffer.from('a'))
    }).on('READ', (id, _handle, offset, length) => {
      const value = files.get(path)
      if (writing || !value) return fail(id)
      if (offset >= value.length) return sftp.status(id, status.EOF)
      sftp.data(id, value.subarray(offset, offset + Math.min(length, 20000)))
    }).on('WRITE', (id, _handle, offset, data) => {
      if (!writing || offset !== files.get(path).length) return fail(id)
      files.set(path, Buffer.concat([files.get(path), data]))
      sftp.status(id, status.OK)
    }).on('CLOSE', id => sftp.status(id, status.OK))
  }
  const reply = (kind, p) => {
    const x = p.path, y = p.destination
    if (kind === 'desktop') return desktop
    if (kind === 'directory' || kind === 'search') {
      if (files.get(x) !== null) return 'DIRECTORY_FAILED'
      const deep = kind === 'search'
      const all = [...files].filter(([path, data]) => path.startsWith(x + '\\') && (deep ? !!data : !path.slice(x.length + 1).includes('\\')))
        .map(([path, value]) => ({ name: path.slice(x.length + 1).replaceAll('\\', '/'), folder: !value, size: value?.length ?? 0, modified: 1760000000000 }))
        .filter(row => row.name.toLowerCase().includes(p.filter.toLowerCase()))
      return JSON.stringify({ entries: all.slice(p.offset, p.offset + p.limit), total: deep ? Math.min(50, all.length) : all.length,
        skipped: 0, limited: deep && all.length > 50 })
    }
    if (kind === 'stat') {
      if (p.absent) return files.has(x) ? 'EXISTS' : 'ABSENT'
      const data = files.get(x)
      if (!data) return 'FILE_FAILED'
      return data.length > p.limit ? 'TRANSFER_SIZE' : JSON.stringify({ size: data.length, version: hash(data) })
    }
    if (kind === 'config') {
      const value = files.get(x)
      if (!value) return 'FILE_FAILED'
      if (!p.expected) return b64(value)
      if (p.expected !== hash(value)) return 'CONFLICT'
      files.set(x + '.janusx-' + p.id + '.bak', value)
      files.set(x, Buffer.from(p.value, 'base64'))
      return 'SAVED'
    }
    if (files.has(y)) return 'EXISTS'
    if (x && (!files.get(x) || p.version !== hash(files.get(x)))) return 'CONFLICT'
    if (p.action === 'newFolder') files.set(y, null)
    else if (p.action === 'newFile') files.set(y, Buffer.from(p.value, 'base64'))
    else if (['moveFile', 'copyFile'].includes(p.action)) {
      files.set(y, files.get(x))
      if (p.action === 'moveFile') files.delete(x)
    } else throw Error('Unexpected action')
    return 'VERIFIED'
  }
  return { files, reply, transport }
}

export const codexBinary = process.env.JANUSX_TEST_CODEX_BIN ?? (process.platform === 'win32'
  ? join(process.env.APPDATA, 'npm/node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe')
  : 'codex')

export async function modelFixture(cwd, name, tool, settings = {}) {
  const outputs = []
  const model = createServer(async (request, response) => {
    if (request.method !== 'POST' || !request.url.endsWith('/responses')) return response.writeHead(404).end()
    let body = ''
    for await (const chunk of request) body += chunk
    const { input, tools } = JSON.parse(body)
    const last = input.at(-1)
    const prompt = last.role === 'user' ? JSON.stringify(last) : ''
    const proposed = prompt.includes('REVIEW_STOP')
    const browse = prompt.includes('BROWSE_FILES')
    const operation = proposed ? 'remote_propose_container' : browse ? 'remote_list_directory' : tool
    const namespace = tools?.find(t => t.name === 'mcp__' + name && t.tools?.some(f => f.name === operation))
    if (last.type === 'function_call_output') outputs.push(JSON.stringify(last.output))
    const item = namespace && (prompt.includes('READ_CONTAINERS') || proposed || browse)
      ? { id: 'fc_' + randomUUID(), call_id: 'call_' + randomUUID(), type: 'function_call', namespace: namespace.name, name: operation,
        arguments: JSON.stringify(proposed ? { id: cid, action: 'stop' } : {}), status: 'completed' }
      : { id: 'msg_' + randomUUID(), type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done', annotations: [] }], status: 'completed' }
    const result = { id: 'resp_' + randomUUID(), object: 'response', model: 'gpt-5.4', created_at: 1 }
    const send = (type, fields) => response.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n')
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    send('response.created', { response: { ...result, status: 'in_progress', output: [] } })
    send('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress' } })
    send('response.output_item.done', { output_index: 0, item })
    send('response.completed', { response: { ...result, status: 'completed', output: [item] } })
    response.end()
  })
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  const config = stringify({
    model: 'gpt-5.4', model_provider: 'fixture', check_for_update_on_startup: false,
    projects: { [cwd]: { trust_level: 'trusted' } }, analytics: { enabled: false }, feedback: { enabled: false },
    model_providers: { fixture: { name: 'Local test', base_url: 'http://127.0.0.1:' + model.address().port + '/v1',
      wire_api: 'responses', requires_openai_auth: false } },
    ...settings,
  })
  return { outputs, config, close() { model.close(); model.closeAllConnections() } }
}

export async function until(read, done, timeout = 10000) {
  const limit = Date.now() + timeout
  while (Date.now() < limit) {
    const value = await read()
    if (done(value)) return value
    await delay(25)
  }
  throw Error('Expected Remote state did not arrive')
}

export async function sshFixture(port = 0) {
  const password = randomUUID()
  const drive = fileFixture()
  const pair = utils.generateKeyPairSync('ed25519')
  const f = {
    files: drive.files,
    auth: 0, connections: 0, writes: 0, reloads: 0, starts: 0, tests: 0, commands: [], oldMount: false,
    text: original, invalid: false, running: true, wsl: true, engine: false, context: true, started: 1, dropped: false, pipe, samples: 0,
  }
  const clients = new Set()
  function reply(command, stdin) {
    if (!/^powershell\.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand [A-Za-z0-9+/=]+$/.test(command)) throw Error('Unexpected transport')
    const ps = Buffer.from(command.split(' ').at(-1), 'base64').toString('utf16le')
    const p = JSON.parse(Buffer.from(stdin, 'base64').toString())
    const linux = ps.includes('# janusx.wsl')
    const script = linux ? Buffer.from(p.payload, 'base64').toString() : ps
    if (linux && (!f.wsl || p.name !== 'Ubuntu-24.04')) return 'WSL_STOPPED'
    const kind = script.match(/# janusx\.(\w+)/)?.[1]
    f.commands.push([linux ? 'wsl' : 'windows', kind])
    if (['desktop', 'stat', 'directory', 'search', 'change'].includes(kind) || (!linux && kind === 'config' && p.path.startsWith(desktop + '\\'))) return drive.reply(kind, p)
    if (kind === 'overview') return JSON.stringify({
      hostname: 'TEST-01', system: 'Windows Server', cpu: f.samples++ ? 24 : 18, totalMB: 8192, freeMB: f.samples === 1 ? 5600 : 4920,
      distros: f.wsl ? ['Ubuntu-24.04'] : [],
    })
    if (kind === 'config') {
      const expected = linux ? script.match(/ = '([a-f0-9]{64})' \]/)?.[1] : p.expected
      if (!expected) return b64(f.text)
      if (expected !== hash(f.text)) return 'CONFLICT'
      const data = linux ? script.match(/printf '%s' '([^']+)' \| base64 -d/)?.[1] : p.value
      f.writes++
      f.text = Buffer.from(data, 'base64').toString()
      return 'SAVED'
    }
    if (kind !== 'docker') throw Error('Unexpected script')
    if (!f.context) return 'NONLOCAL'
    if (!linux && p.expected && p.expected !== f.pipe) return 'ENGINE_CHANGED'
    if (!f.engine && !linux) return 'DOCKER_FAILED'
    const argv = linux ? [...script.match(/out=\$\(docker .*? <\/dev\/null/)?.[0].matchAll(/'([^']*)'/g) ?? []].map(m => m[1]) : p.argv
    const respond = value => (linux ? socket : f.pipe) + '\n' + b64(value)
    switch (argv[0]) {
      case 'version': return respond('29.4.3')
      case 'ps': return respond([
        [cid, 'nginx', 'nginx:1.27', f.running ? 'running' : 'exited', 'Up', '0.0.0.0:8080->80/tcp'],
        ['a'.repeat(64), 'api', 'atlas-api:2.1', 'running', 'Up', '3000/tcp'],
        ['c'.repeat(64), 'redis', 'redis:7.4', 'running', 'Up', '6379/tcp'],
        ['d'.repeat(64), 'worker', 'worker:2.1', 'exited', 'Exited (0)', ''],
      ].map(row => row.join('|')).join('\n'))
      case 'logs': return respond('10:42:18 GET /health 200\n10:42:29 POST /upload 413\n10:42:36 GET /health 200\nAuthorization: Bearer mock-must-not-leak')
      case 'container': return respond([cid, f.running ? 'running' : 'exited', 'T' + f.started, 'healthy', '/nginx'].join('|'))
      case 'start': case 'stop': case 'restart':
        f.running = argv[0] !== 'stop'
        if (f.running) f.started++
        f.starts++
        if (f.dropped) { for (const client of clients) client.end() }
        return respond(cid)
      case 'exec':
        if (argv[2] === 'sha256sum') return respond(hash(f.oldMount ? original : f.text) + '  ' + argv[3])
        if (argv[2] !== 'nginx') throw Error('Unexpected executable')
        if (argv[3] === '-t') { f.tests++; if (f.invalid) return 'DOCKER_FAILED' }
        if (argv[3] === '-s') f.reloads++
        return respond('ok')
      default: throw Error('Unexpected invocation')
    }
  }
  const server = new Server({ hostKeys: [pair.private] }, client => {
    clients.add(client)
    f.connections++
    client.on('error', () => {})
    client.on('close', () => clients.delete(client))
    client.on('authentication', ctx => {
      f.auth++
      if (ctx.method === 'password' && ctx.username === 'ops' && ctx.password === password) ctx.accept()
      else ctx.reject(['password'])
    })
    client.on('ready', () => client.on('session', accept => {
      const session = accept()
      session.on('sftp', drive.transport)
      session.on('exec', (accept, _reject, info) => {
        const channel = accept()
        const input = []
        channel.on('error', () => {})
        channel.on('data', chunk => input.push(chunk))
        channel.on('end', () => {
          try {
            const response = reply(info.command, Buffer.concat(input).toString())
            channel.write(response + '\r\n')
            channel.exit(0)
          } catch { channel.exit(1) }
          channel.end()
        })
      })
    }))
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const credentials = { host: '127.0.0.1', port: server.address().port, username: 'ops', password, label: 'Atlas', bind: true }
  return { f, credentials, async close() {
    for (const client of clients) client.end()
    await new Promise(done => server.close(done))
  } }
}

export async function nativeRemote(directory) {
  const generation = randomUUID()
  const child = fork(resolve('plugins/remote/dist/service.cjs'), ['--janusx-native-generation=' + generation], {
    execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true,
  })
  const peer = new NativePeer({
    send: packet => child.send(packet),
    listen: listener => { child.on('message', listener); return () => child.off('message', listener) },
  }, generation, async () => null)
  const controller = new AbortController()
  child.on('exit', () => { controller.abort(); peer.close() })
  const call = (method, value, signal) => peer.call(method, value, signal, 12000)
  try { await call('lifecycle.start', { directory, pluginId: 'official.remote' }) }
  catch (e) { child.kill(); throw e }
  return {
    call, onEvent: fn => peer.onEvent(fn), signal: controller.signal,
    get active() { return !controller.signal.aborted },
    async shutdown() {
      try { await call('lifecycle.stop', null) }
      finally { controller.abort(); peer.close(); child.kill() }
    },
  }
}

export function panelClient(invoke) {
  let last
  const send = async (op, args) => {
    const req = op === 'snapshot' ? { op } : { op, session: last.session, revision: last.revision, args: args ?? {} }
    const result = await invoke(req)
    if (result.snapshot) last = result.snapshot
    return result
  }
  const snapshot = async () => (await send('snapshot')).snapshot
  return {
    send, snapshot, wait: fn => until(snapshot, fn),
    async action(op, args) {
      const r = await send(op, args)
      if (!r.ok) throw Error(op + ': ' + r.error)
      return r.snapshot
    },
  }
}
