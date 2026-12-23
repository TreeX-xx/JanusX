import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sshFixture, nativeRemote, panelClient, cid, desktop, notes, file, original } from './remote-fixture.mjs'

async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'janusx-remote-'))
  t.after(() => rm(directory, { recursive: true, maxRetries: 4 }))
  const server = await sshFixture()
  let closed = false
  const close = async () => { if (!closed) await server.close(); closed = true }
  t.after(close)
  const native = await nativeRemote(directory)
  t.after(() => native.shutdown())
  const scope = { projectId: randomUUID(), root: directory }
  const session = randomUUID()
  const envelope = { scope, session, managed: true }
  const panel = panelClient(input => native.call('remote.panel', { ...envelope, input }))
  const tool = (name, args = {}, fields = {}) => native.call('remote.tool', { ...envelope, ...fields, input: { name, args } })
  const events = []
  native.onEvent((name, value) => events.push([name, value]))
  const { credentials, f } = server
  await panel.snapshot()
  assert.equal((await tool('overview')).error, 'UNBOUND')
  await panel.action('connect', credentials)
  const verify = await panel.wait(s => s.phase !== 'connecting')
  assert.equal(verify.phase, 'verify', verify.error)
  assert.match(verify.fingerprint, /^SHA256:[\w+/]{43}$/)
  assert.equal(f.auth, 0)
  assert.equal((await panel.send('verify', 'wrong')).error, 'EXPIRED')
  assert.equal(f.auth, 0)
  await panel.action('verify', verify.fingerprint)
  const ready = await panel.wait(s => !s.busy)
  assert.equal(ready.phase, 'ready', ready.error)
  assert.equal(ready.sftp, true)
  assert.equal(ready.engine.available, false)
  assert.equal(f.connections, 1)
  assert.equal(f.auth, 1)
  assert.ok(!JSON.stringify([ready, events]).includes(credentials.password))
  const pick = async (pending, choice) => {
    const result = await native.call('remote.panel', { ...envelope, choice, input: {
      op: 'pickTransfer', session, revision: (await panel.snapshot()).revision, args: { action: pending.action, id: pending.id },
    } })
    await panel.snapshot()
    return result
  }
  return { f, directory, session, events, panel, tool, close, credentials, native, pick }
}

test('shared desktop access is explicit and expires on unbind, folder change and environment switch', async t => {
  const { f, panel, tool } = await setup(t)
  assert.equal((await tool('directory')).error, 'NO_FOLDER')
  const opened = await panel.action('folder', '')
  assert.equal(opened.directory.root, desktop)
  assert.equal(opened.directory.shared, false)
  assert.equal((await tool('directory')).error, 'NO_FOLDER')
  assert.equal((await tool('shareFolder', true)).error, 'NOT_ALLOWED')
  await panel.action('shareFolder', true)
  const listed = (await tool('directory')).data
  const { folderId } = listed
  assert.ok(listed.entries.some(e => e.name === '升级计划.md'))
  assert.ok(!JSON.stringify(listed).includes('secrets.json'))
  const old = { folderId, path: 'notes.txt' }
  assert.equal((await tool('document', old)).data.text, 'Atlas release\r\n')
  assert.ok(!(await tool('document', { folderId, path: 'service.log' })).data.text.includes('sensitive-value'))
  const sub = await tool('directory', { folderId, path: 'Archive', filter: 'apr' })
  assert.equal(sub.data.entries[0].name, 'April.csv')
  const found = await tool('directory', { folderId, filter: 'April', recursive: true })
  assert.equal(found.data.entries[0].name, 'Archive/April.csv')
  assert.equal((await tool('directory', { folderId, recursive: true })).error, 'INVALID_INPUT')
  assert.equal((await panel.snapshot()).directory.path, '')
  assert.equal((await panel.snapshot()).document, null)
  for (let i = 0; i < 62; i++) f.files.set(desktop + '\\example' + i + '.txt', Buffer.from('test'))
  assert.equal((await tool('directory', { folderId, offset: 50, filter: 'example' })).data.entries.length, 12)
  assert.equal((await tool('directory', { folderId, recursive: true, filter: 'example' })).data.limited, true)
  for (const path of ['../a.txt', 'd:\\outside\\a.txt', '/etc/passwd', 'Archive//April.csv', 'notes.txt:ads', '.ssh/data.txt', 'secrets.json']) {
    assert.equal((await tool('document', { folderId, path })).error, 'INVALID_PATH')
  }
  const remove = await tool('fileChange', { ...old, action: 'trashFile' })
  await panel.action('bind', false)
  assert.equal((await panel.send('approve', remove.operation.id)).error, 'EXPIRED')
  await panel.action('bind', true)
  assert.equal((await tool('directory')).error, 'NO_FOLDER')
  await panel.action('shareFolder', true)
  assert.equal((await tool('document', old)).error, 'STALE_TARGET')
  await panel.action('folder', desktop + '\\Archive')
  assert.equal((await tool('directory')).error, 'NO_FOLDER')
  await panel.action('select', 'Ubuntu-24.04')
  assert.equal((await panel.snapshot()).directory, null)
  assert.equal((await panel.send('folder', '')).error, 'WINDOWS_ONLY')
  assert.ok(f.files.has(notes))
})

test('reviewed file operations reject races, preserve originals, allow one-time recovery and never overwrite', async t => {
  const { f, panel, tool } = await setup(t)
  await panel.action('folder', '')
  const folderId = (await panel.action('shareFolder', true)).directory.id
  const propose = async (action, path, fields = {}) => {
    const result = await tool('fileChange', { action, folderId, path, ...fields })
    assert.equal(result.ok, true, result.error)
    return result.operation.id
  }
  const finish = async (id, expected = 'completed') => {
    await panel.action('approve', id)
    const s = await panel.wait(s => !s.busy)
    const op = s.history.find(o => o.id === id)
    assert.equal(op.state, expected, op.code)
    assert.equal((await panel.send('approve', id)).error, 'EXPIRED')
    return op
  }
  const entry = { folderId, path: 'notes.txt' }
  const version = (await tool('document', entry)).data.version
  const edit = await propose('editFile', entry.path, { text: 'second\n', version })
  assert.equal((await panel.snapshot()).pending.edit.to, 'second\r\n')
  assert.equal(f.files.get(notes).toString(), 'Atlas release\r\n')
  f.files.set(notes, Buffer.from('third party'))
  assert.equal((await finish(edit, 'failed')).code, 'CONFLICT')
  assert.equal(f.files.get(notes).toString(), 'third party')
  const remove = await propose('trashFile', entry.path)
  await panel.action('reject', remove)
  assert.ok(f.files.has(notes))
  await finish(await propose('newFolder', 'Docs'))
  await finish(await propose('newFile', 'Docs/说明.txt', { text: '草稿' }))
  const copy = await propose('copyFile', 'Docs/说明.txt', { destination: 'copy.txt' })
  f.files.set(desktop + '\\copy.txt', Buffer.from('keep'))
  assert.equal((await finish(copy, 'failed')).code, 'EXISTS')
  assert.equal(f.files.get(desktop + '\\copy.txt').toString(), 'keep')
  await finish(await propose('copyFile', 'Docs/说明.txt', { destination: 'another.txt' }))
  await finish(await propose('moveFile', 'another.txt', { destination: 'Archive/renamed.txt' }))
  const deleted = await finish(await propose('trashFile', 'Archive/renamed.txt'))
  assert.equal(f.files.get(deleted.backup).toString(), '草稿')
  assert.equal((await tool('fileChange', { folderId, action: 'restoreFile', path: deleted.id })).error, 'NOT_ALLOWED')
  const restored = await panel.action('fileChange', { folderId, action: 'restoreFile', path: deleted.id })
  await finish(restored.pending.id)
  assert.equal(f.files.get(desktop + '\\Archive\\renamed.txt').toString(), '草稿')
  assert.equal(f.files.has(deleted.backup), false)
})

test('SFTP transfers use a separate picker, compare digests and reject unauthorized or changing local targets', async t => {
  const { f, panel, tool, directory, pick } = await setup(t)
  await panel.action('folder', '')
  const folderId = (await panel.action('shareFolder', true)).directory.id
  const upload = join(directory, 'release.zip'), download = join(directory, 'copy.zip')
  const content = Buffer.alloc(99001, 37)
  await writeFile(upload, content)
  const req = { folderId, path: 'release.zip', action: 'upload' }
  assert.equal((await tool('fileChange', { ...req, local: upload })).error, 'INVALID_INPUT')
  const start = async action => {
    const op = await tool('fileChange', { ...req, action })
    assert.ok(op.ok, op.error)
    const pending = (await panel.snapshot()).pending
    assert.equal((await panel.send('approve', pending.id)).error, 'LOCAL_FILE')
    return pending
  }
  const finish = async (pending, expected) => {
    await panel.action('approve', pending.id)
    const { history } = await panel.wait(s => !s.busy)
    assert.equal(history[0].state, expected, history[0].code)
    assert.ok(!JSON.stringify(await tool('operation', { id: pending.id })).includes('copy.zip'))
  }
  const changed = await start('upload')
  assert.equal((await pick(changed, upload)).ok, true)
  await writeFile(upload, Buffer.from('other'))
  await finish(changed, 'failed')
  assert.equal(f.files.has(desktop + '\\release.zip'), false)
  await writeFile(upload, content)
  const send = await start('upload')
  await pick(send, upload)
  await finish(send, 'completed')
  assert.deepEqual(f.files.get(desktop + '\\release.zip'), content)
  const receive = await start('download')
  assert.equal((await pick(receive, upload)).error, 'EXISTS')
  assert.equal((await pick(receive, download)).ok, true)
  await finish(receive, 'completed')
  assert.deepEqual(await readFile(download), content)
  assert.equal(f.connections, 1)
})

test('SSH verification precedes login, saved pin rejects replacement before authentication', async t => {
  const { directory, panel, close, credentials, f } = await setup(t)
  const files = await readdir(directory)
  assert.equal(files.length, 1)
  assert.match(await readFile(join(directory, files[0]), 'utf8'), /^SHA256:[\w+/]{43}$/)
  await panel.action('disconnect')
  await panel.action('connect', credentials)
  assert.equal((await panel.wait(s => !s.busy)).phase, 'ready')
  assert.equal(f.auth, 2)
  await panel.action('disconnect')
  await close()
  const next = await sshFixture(credentials.port)
  t.after(() => next.close())
  await panel.action('connect', next.credentials)
  assert.equal((await panel.wait(s => !s.busy)).error, 'HOST_CHANGED')
  assert.equal(next.f.auth, 0)
})

test('an authentication rejection ends that request without a second attempt or password disclosure', async t => {
  const { panel, credentials, f, events } = await setup(t)
  await panel.action('disconnect')
  const password = randomUUID()
  await panel.action('connect', { ...credentials, password })
  const failed = await panel.wait(s => !s.busy)
  assert.equal(failed.error, 'AUTH')
  assert.equal(failed.bound, false)
  assert.equal(f.auth, 2)
  assert.equal(f.connections, 2)
  assert.ok(!JSON.stringify([events, failed]).includes(password))
})

test('separate Windows/WSL engines, sanitized logs and strict tool boundaries', async t => {
  const { f, session, panel, tool, native } = await setup(t)
  assert.equal((await tool('list')).error, 'DOCKER_FAILED')
  assert.equal((await panel.send('select', 'Other')).error, 'INVALID_ENVIRONMENT')
  assert.ok(!f.commands.some(([env]) => env === 'wsl'))
  assert.equal((await panel.action('select', 'Ubuntu-24.04')).engine.available, true)
  const result = await tool('list')
  assert.equal(result.data.length, 4)
  assert.equal((await panel.snapshot()).history[0].id, result.operation.id)
  assert.equal((await tool('list', { command: 'anything' })).error, 'INVALID_INPUT')
  assert.equal((await tool('logs', { id: cid, lines: 3000 })).error, 'INVALID_INPUT')
  assert.equal((await tool('logs', { id: '0'.repeat(64) })).error, 'CONTAINER_CHANGED')
  const logs = await tool('logs', { id: cid, lines: 18 })
  assert.equal(logs.data.lines, 18)
  assert.match(logs.data.text, /413/)
  assert.doesNotMatch(JSON.stringify(logs), /mock-must-not-leak/)
  assert.equal((await tool('read')).error, 'NO_FILE')
  assert.equal((await tool('approve')).error, 'NOT_ALLOWED')
  assert.equal((await tool('list', {}, { session: randomUUID() })).error, 'UNBOUND')
  assert.equal((await tool('list', {}, { scope: { root: 'different', projectId: 'other' } })).error, 'UNBOUND')
  f.context = false
  assert.equal((await tool('list')).error, 'NONLOCAL')
  f.context = true
  f.wsl = false
  assert.equal((await tool('list')).error, 'WSL_STOPPED')
  await panel.action('bind', false)
  assert.equal((await tool('list')).error, 'UNBOUND')
  await native.call('remote.release', session)
  assert.equal((await tool('overview')).error, 'UNBOUND')
})

test('a failed engine probe neither clears the pin nor transfers the pending approval to another local pipe', async t => {
  const { f, panel, tool } = await setup(t)
  f.engine = true
  await panel.action('list')
  await tool('logs', { id: cid })
  const { operation } = await tool('operate', { id: cid, action: 'restart' })
  f.engine = false
  const snapshot = await panel.action('overview')
  assert.equal(snapshot.containers, null)
  assert.equal(snapshot.pending, null)
  assert.equal(snapshot.log, null)
  f.engine = true
  f.pipe = 'npipe:////./pipe/dockerDesktopLinuxEngine'
  for (let n = 0; n < 2; n++) assert.equal((await tool('list')).error, 'ENGINE_CHANGED')
  assert.equal((await panel.send('approve', operation.id)).error, 'EXPIRED')
  assert.equal(f.starts, 0)
})

test('a background read does not overwrite the current editor after a third-party change', async t => {
  const { panel, tool, f } = await setup(t)
  await panel.action('select', 'Ubuntu-24.04')
  const opened = await panel.action('open', { path: file, reloadId: null })
  const proposal = await tool('edit', { version: opened.config.version, before: '10m', after: '30m' })
  f.text = original.replace('10m', '20m')
  assert.equal((await tool('read')).error, 'CONFLICT')
  assert.equal((await panel.snapshot()).config.text, original)
  assert.equal((await panel.send('approve', proposal.operation.id)).error, 'EXPIRED')
  assert.equal((await panel.action('read')).config.text, f.text)
  await panel.action('forget')
  assert.equal((await tool('read')).error, 'NO_FILE')
  assert.equal(f.writes, 0)
})

test('review and approve exactly once, compare versions, verify reload and roll back', async t => {
  const { panel, tool, f } = await setup(t)
  await panel.action('select', 'Ubuntu-24.04')
  await tool('list')
  for (const path of ['/etc/../private.conf', '/tmp/.ssh/config.json', '/app/credentials.json', 'relative.conf']) {
    assert.equal((await panel.send('open', { path, reloadId: null })).error, 'INVALID_PATH')
  }
  const open = () => panel.action('open', { path: file, reloadId: cid })
  const propose = async () => {
    const { data } = await tool('read')
    const result = await tool('edit', { version: data.version, before: '10m;', after: '100m;' })
    assert.equal(result.operation.state, 'pending')
    return result.operation.id
  }
  const approve = async id => {
    await panel.action('approve', id)
    assert.equal((await panel.send('approve', id)).error, 'EXPIRED')
    const s = await panel.wait(s => !s.busy)
    return s.history.find(op => op.id === id)
  }
  await open()
  const first = await propose()
  await panel.action('reject', first)
  assert.equal((await tool('operation', { id: first })).operation.state, 'rejected')
  assert.equal(f.writes, 0)
  const second = await propose()
  f.text += '# externally changed\n'
  assert.equal((await approve(second)).code, 'CONFLICT')
  assert.equal(f.writes, 0)
  f.text = original
  await open()
  f.invalid = true
  const rollback = await approve(await propose())
  assert.equal(rollback.state, 'failed')
  assert.ok(rollback.steps.includes('restored'))
  assert.equal(f.text, original)
  assert.equal(f.reloads, 0)
  f.invalid = false
  f.oldMount = true
  const stale = await approve(await propose())
  assert.equal(stale.code, 'MOUNT_CHANGED')
  assert.equal(f.text, original)
  assert.equal(f.reloads, 0)
  f.oldMount = false
  const done = await approve(await propose())
  assert.equal(done.state, 'completed')
  assert.equal(f.reloads, 1)
  assert.equal(f.text, original.replace('10m;', '100m;'))
  assert.match(done.backup, /\.bak$/)
})

test('container identity guard, unbind, one-shot restart and disconnect without retry', async t => {
  const { f, panel, tool } = await setup(t)
  f.engine = true
  await panel.action('list')
  const proposal = async () => (await tool('operate', { id: cid, action: 'restart' })).operation.id
  const obsolete = await proposal()
  await panel.action('bind', false)
  assert.equal((await panel.send('approve', obsolete)).error, 'EXPIRED')
  await panel.action('bind', true)
  const stale = await proposal()
  f.started++
  await panel.action('approve', stale)
  assert.equal((await panel.wait(s => !s.busy)).error, 'CONTAINER_CHANGED')
  assert.equal(f.starts, 0)
  await panel.action('list')
  await panel.action('approve', await proposal())
  assert.equal((await panel.wait(s => !s.busy)).history[0].state, 'completed')
  assert.equal(f.starts, 1)
  f.dropped = true
  const last = await proposal()
  await panel.action('approve', last)
  const offline = await panel.wait(s => s.phase === 'offline')
  assert.equal(offline.history.find(op => op.id === last).state, 'unknown')
  assert.equal(f.starts, 2)
  assert.equal(f.connections, 1)
})
