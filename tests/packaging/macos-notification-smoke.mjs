// Run on a logged-in Mac against the installed bundle so Notification Center sees its real identity.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright'

assert.equal(process.platform, 'darwin')
const bundle = resolve(process.argv[2] ?? '/Applications/JanusX.app')
const profile = await mkdtemp(join(tmpdir(), 'janusx-notification-'))
let application
try {
  application = await _electron.launch({
    executablePath: join(bundle, 'Contents/MacOS/JanusX'),
    args: ['--user-data-dir=' + profile],
    env: { ...process.env, ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(profile, 'knowledge'), JANUSX_OFFICECLI_BINARY: join(profile, 'no-officecli') },
  })
  const id = randomUUID()
  await application.evaluate(async ({ app, Notification }, id) => {
    await app.whenReady()
    if (!Notification.isSupported()) throw new Error('Native notifications unavailable')
    const notice = new Notification({ id, title: 'JanusX', body: '桌面通知测试', silent: true })
    let failure
    notice.once('failed', (_event, error) => { failure = error || 'Native notification failed' })
    try {
      notice.show()
      const deadline = Date.now() + 15000
      while (Date.now() < deadline) {
        if (failure) throw new Error(failure)
        if ((await Notification.getHistory()).some(row => row.id === id)) return
        await new Promise(done => setTimeout(done, 250))
      }
      throw new Error('Test notification was not found in macOS Notification Center')
    } finally { notice.close() }
  }, id)
  console.log('macOS Notification Center confirmed delivery')
} finally {
  try { if (application) await application.close() }
  finally { await rm(profile, { recursive: true, force: true }) }
}
