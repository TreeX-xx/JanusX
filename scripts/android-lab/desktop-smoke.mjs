import { _electron as electron, expect } from '@playwright/test'
import { _android as android } from 'playwright'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import WebSocket from 'ws'
const remoteDefaults = JSON.parse(await readFile(resolve('src/shared/remote-defaults.json'), 'utf8'))
const remoteScope = process.env.JANUSX_SMOKE_SCOPE || 'lan'
if (!['lan', 'develop'].includes(remoteScope)) throw Error('JANUSX_SMOKE_SCOPE must be lan or develop')
const lanOnly = remoteScope === 'lan'
const androidPackage = lanOnly ? 'com.janusx.p2plab.lan' : 'com.janusx.p2plab'
const androidComponent = `${androidPackage}/com.janusx.p2plab.MainActivity`
const androidSerial = process.env.ANDROID_SERIAL || 'emulator-5554'

const artifacts = resolve('artifacts/android-lab')
await mkdir(artifacts, { recursive: true })
const root = await mkdtemp(join(artifacts, 'desktop-smoke-'))
const tools = process.env.JANUSX_ANDROID_TOOLS || 'D:/JanusX-Android'
const executable = name => process.platform === 'win32' ? name + '.exe' : name
const adbPath = join(process.env.ANDROID_HOME || join(tools, 'sdk'), 'platform-tools', executable('adb'))
const adb = (...args) => execFileSync(adbPath, ['-s', androidSerial, ...args], { encoding: 'utf8' })
async function findJar(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, item.name)
    if (item.isFile() && item.name.endsWith('.jar')) return path
    if (item.isDirectory()) { const result = await findJar(path); if (result) return result }
  }
}
async function until(check, label, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) { if (await check()) return; await delay(500) }
  throw Error(`Timeout: ${label}`)
}
function dumpUi() {
  adb('shell', 'rm', '-f', '/sdcard/janus-smoke.xml')
  try { adb('shell', 'uiautomator', 'dump', '/sdcard/janus-smoke.xml') }
  catch (error) {
    // Some emulator images kill the UIAutomator process after writing the dump.
    if (!String(error.stdout).includes('UI hierchary dumped')) throw error
  }
  const xml = adb('shell', 'cat', '/sdcard/janus-smoke.xml')
  if (!xml.includes('<hierarchy') || !xml.includes('</hierarchy>')) throw Error('Incomplete Android UI dump')
  return xml
}
async function tap(text) {
  const xml = dumpUi()
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const node = xml.match(new RegExp(`<node[^>]*text="${escaped}"[^>]*>`))?.[0]
  const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
  if (!bounds) throw Error(`Android button missing: ${text}`)
  adb('shell', 'input', 'tap', String((+bounds[1] + +bounds[3]) >> 1), String((+bounds[2] + +bounds[4]) >> 1))
}
await build({ entryPoints: ['src/main/remote/signaling.ts'], outfile: join(root, 'signaling.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external' })
const { startSignaling } = await import(pathToFileURL(join(root, 'signaling.mjs')).href)
const signaling = await startSignaling(0, '0.0.0.0')
let app, page, terminalId, androidDevice, occupiedSocket
const report = { scope: 'Real Electron + Android emulator; local UDP, not Internet/optical scan validation', checks: [] }
const passed = name => { report.checks.push(name); console.log(`PASS: ${name}`) }
try {
  const env = { ...process.env, ELECTRON_RENDERER_URL: '', NODE_ENV: 'production', JANUSX_KNOWLEDGE_ROOT: join(root, 'knowledge') }
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({ args: [resolve('.'), `--user-data-dir=${join(root, 'profile')}`], env, timeout: 30000 })
  page = await app.firstWindow()
  page.on('pageerror', error => console.error('Renderer:', error.message))
  await page.waitForFunction(() => Boolean(window.electron?.remote && window.electron?.workspace))
  await page.evaluate(() => localStorage.setItem('janusx:learning:v1', JSON.stringify({ version: 1, introduced: true })))
  await page.reload()
  const cwd = join(root, 'workspace')
  await mkdir(join(cwd, '.claude'), { recursive: true })
  // Exercise local CLI help with ordinary permissions in this disposable workspace.
  await writeFile(join(cwd, '.claude/settings.local.json'), JSON.stringify({ permissions: { defaultMode: 'default' } }))
  const workspace = await page.evaluate(path => window.electron.workspace.create({ name: 'Android pairing smoke', path }), cwd)
  const disabledError = await page.evaluate(async options => {
    try { await window.electron.remote.start(options); return '' } catch (error) { return String(error) }
  }, { workspaceId: workspace.id, signalUrl: `ws://127.0.0.1:${signaling.port}/signal`, stunUrl: '' })
  expect(disabledError).toContain('创新功能')
  await expect(page.locator('[data-mobile-remote]')).toHaveCount(0)
  await page.evaluate(() => window.electron.experimental.update({ remoteControl: true }))
  await page.reload()
  await expect(page.getByRole('button', { name: /Android pairing smoke，拖动/ })).toBeVisible()
  await page.locator('[data-mobile-remote]').click()
  await expect(page.getByRole('combobox', { name: '授权工作区' })).toHaveText(workspace.name)
  passed('Remote feature defaults off, direct IPC is gated, selected workspace is the active workspace')
  if (lanOnly) {
    await expect(page.getByText('同一局域网', { exact: true })).toBeVisible()
    await expect(page.getByRole('combobox', { name: '连接环境' })).toHaveCount(0)
    await page.getByRole('button', { name: '连接设置', exact: true }).click()
    await expect(page.getByLabel('公网信令地址', { exact: true })).toHaveCount(0)
    await expect(page.getByLabel('STUN 地址（UDP 映射）', { exact: true })).toHaveCount(0)
    for (const options of [{ signalUrl: remoteDefaults.signalUrl, stunUrl: '' }, { signalUrl: '', stunUrl: remoteDefaults.stunUrl }]) {
      const error = await page.evaluate(async options => { try { await window.electron.remote.start(options); return '' } catch (error) { return String(error) } }, { workspaceId: workspace.id, ...options })
      expect(error).toContain('仅支持局域网测试')
    }
    passed('LAN release hides public/STUN controls and rejects public/STUN startup through main IPC')
  } else {
    await expect(page.getByRole('combobox', { name: '连接环境' })).toHaveText('异网连接')
    await page.getByRole('button', { name: '连接设置', exact: true }).click()
    await expect(page.getByLabel('公网信令地址', { exact: true })).toHaveValue(remoteDefaults.signalUrl)
    passed('Fresh desktop defaults to deployed public signaling without user network configuration')
    await page.getByLabel('公网信令地址', { exact: true }).fill('')
    await page.getByRole('button', { name: '开启并生成二维码', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('wss://')
    expect((await page.evaluate(() => window.electron.remote.status())).running).toBe(false)
    await page.getByLabel('公网信令地址', { exact: true }).fill('wss://signal.example.com/signal')
    await page.getByLabel('STUN 地址（UDP 映射）', { exact: true }).fill('stun:stun.example.com:3478')
    await page.waitForFunction(() => localStorage.getItem('remote.stunUrl') === 'stun:stun.example.com:3478')
    await page.reload()
    await page.locator('[data-mobile-remote]').click()
    await expect(page.getByRole('combobox', { name: '连接环境' })).toHaveText('异网连接')
    await page.getByRole('button', { name: '连接设置', exact: true }).click()
    await expect(page.getByLabel('公网信令地址', { exact: true })).toHaveValue('wss://signal.example.com/signal')
    await expect(page.getByLabel('STUN 地址（UDP 映射）', { exact: true })).toHaveValue('stun:stun.example.com:3478')
    await page.getByRole('combobox', { name: '连接环境' }).click()
    await page.getByRole('option', { name: '同一局域网' }).click()
    await expect(page.getByRole('combobox', { name: '手机可访问的电脑网卡' })).toContainText(/\d+\.\d+\.\d+\.\d+/)
    passed('Public signal URL required, network/STUN settings persist, and local interface selection is available')
  }
  if (process.env.JANUSX_SMOKE_QR === '1') {
    // Accelerate the five-minute main-process clock only in this isolated app.
    // Keep real WebRTC/Android clocks and production pairing code unchanged.
    await app.evaluate(() => {
      const now = Date.now, timeout = globalThis.setTimeout
      let elapsed = 0
      Date.now = () => now() + elapsed
      globalThis.setTimeout = ((callback, milliseconds, ...args) => {
        if (milliseconds >= 299000 && milliseconds <= 300000) {
          return timeout(() => { elapsed += 300000; callback(...args) }, 120000)
        }
        return timeout(callback, milliseconds, ...args)
      })
    })
  }
  if (lanOnly) await page.getByRole('button', { name: '开启并生成二维码', exact: true }).click()
  else await page.evaluate(options => window.electron.remote.start(options), { workspaceId: workspace.id, signalUrl: `ws://127.0.0.1:${signaling.port}/signal`, stunUrl: '' })
  await expect(page.getByRole('dialog', { name: '手机远程' }).getByRole('status').filter({ hasText: '信令已就绪' })).toBeVisible({ timeout: 15000 })
  passed('Sandboxed CJS preload loaded; desktop joined signaling')
  if (process.env.JANUSX_SMOKE_RETRY === '1') {
    // Test-only fault injection: neither side learns the first host's candidates.
    // Production SDP signatures and the second native UDP attempt stay intact.
    await app.evaluate(async ({ BrowserWindow }) => {
      const host = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('remote-host.html'))
      if (!host) throw Error('Remote host window missing')
      await host.webContents.executeJavaScript(`(() => {
        const NativePeer = window.RTCPeerConnection;
        let peers = 0, offers = 0;
        window.RTCPeerConnection = class extends NativePeer {
          constructor(config) {
            super(config);
            if (++peers === 1) this.addIceCandidate = async () => {};
          }
        };
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function(text) {
          const message = JSON.parse(text);
          if (message.type === 'offer') offers++;
          if (offers === 1 && message.type === 'candidate') return;
          return send.call(this, text);
        };
      })()`)
    })
  }
  const status = await page.evaluate(() => window.electron.remote.status())
  await expect(page.getByRole('timer')).toContainText(/0[0-5]:[0-5][0-9]/)
  const initialCountdown = await page.getByRole('timer').innerText()
  await expect(page.getByRole('timer')).not.toHaveText(initialCountdown, { timeout: 4000 })
  passed('Pairing QR shows a live expiry countdown')
  await writeFile(join(root, 'qr.png'), Buffer.from(status.qr.split(',')[1], 'base64'))
  const jdk = process.env.JAVA_HOME || join(tools, (await readdir(tools)).find(name => name.startsWith('jdk-17')))
  const core = await findJar(join(process.env.GRADLE_USER_HOME || join(tools, 'gradle-cache'), 'caches/modules-2/files-2.1/com.google.zxing/core/3.4.1'))
  const decoder = join(root, 'qr-decoder')
  await mkdir(decoder)
  execFileSync(join(jdk, 'bin', executable('javac')), ['-encoding', 'UTF-8', '--class-path', core, '-d', decoder, 'scripts/android-lab/ReadPairingQr.java'])
  execFileSync(join(jdk, 'bin', executable('java')), ['--class-path', core + delimiter + decoder, 'ReadPairingQr', join(root, 'qr.png'), join(root, 'qr.json')])
  const qr = JSON.parse(await readFile(join(root, 'qr.json'), 'utf8'))
  const signalPort = new URL(qr.signalUrl).port
  qr.signalUrl = `ws://10.0.2.2:${signalPort}/signal`
  const quoted = "'" + JSON.stringify(qr).replaceAll("'", "'\\''") + "'"
  const apkMetadata = JSON.parse(await readFile(resolve('apps/android-lab/app/build/outputs/apk/debug/output-metadata.json'), 'utf8'))
  expect(apkMetadata.applicationId).toBe(androidPackage)
  adb('install', '-r', resolve('apps/android-lab/app/build/outputs/apk/debug/app-debug.apk'))
  adb('shell', 'am', 'force-stop', androidPackage)
  adb('logcat', '-c')
  const unreachableQr = { ...qr, signalUrl: 'ws://10.0.2.2:1/signal' }
  const unreachableQuoted = "'" + JSON.stringify(unreachableQr).replaceAll("'", "'\\''") + "'"
  adb('shell', 'am', 'start', '-n', androidComponent, '--es', 'invite', unreachableQuoted, '--ez', 'autoconnect', 'true')
  await until(() => adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').includes('SIGNAL failed'), 'unreachable signal diagnosed')
  const failedLog = adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S')
  expect(failedLog).toContain('信令未连通')
  const devices = await android.devices()
  androidDevice = devices.find(device => device.serial() === androidSerial)
  await Promise.all(devices.filter(device => device !== androidDevice).map(device => device.close()))
  if (!androidDevice) throw Error(`Android device ${androidSerial} is unavailable`)
  const failedPage = await (await androidDevice.webView({ pkg: androidPackage })).page()
  await expect(failedPage.getByRole('status').filter({ hasText: '信令未连通' })).toBeVisible()
  await writeFile(join(root, 'unreachable-signal.log'), failedLog)
  adb('shell', 'am', 'force-stop', androidPackage)
  adb('logcat', '-c')
  passed('Android reports an unreachable signal before attempting UDP and keeps the actionable error visible')
  adb('shell', 'am', 'start', '-n', androidComponent, '--es', 'invite', quoted, '--ez', 'autoconnect', 'true')
  await until(async () => Boolean((await page.evaluate(() => window.electron.remote.status())).pending), 'Android pending approval', 45000)
  await expect(page.getByText(/Android.*请求访问工作区「Android pairing smoke」/)).toBeVisible({ timeout: 5000 })
  passed('Authenticated SDP, UDP DataChannel and pending approval appear automatically')
  if (process.env.JANUSX_SMOKE_RETRY === '1') {
    const log = adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S')
    expect(log.match(/SDP desktop verified/g)?.length).toBeGreaterThanOrEqual(2)
    expect(log).toContain('round=2')
    await writeFile(join(root, 'retry.log'), log)
    passed('First UDP negotiation blocked; Android keeps signaling and second native UDP attempt succeeds')
  }
  const webView = await androidDevice.webView({ pkg: androidPackage })
  const androidPage = await webView.page()
  const phoneButton = name => androidPage.getByRole('button', { name, exact: true })
  const tool = async name => { await phoneButton('终端工具').click(); await phoneButton(name).click() }
  const disconnect = async () => { await phoneButton('桌面已连接').click(); await phoneButton('断开连接').click() }
  const approvals = () => (adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').match(/RECV approved/g) || []).length
  const pairAgain = async () => {
    await phoneButton('重新配对').click()
    await phoneButton('粘贴配对信息').click()
    await androidPage.getByLabel('配对 JSON').fill(JSON.stringify(qr))
    await phoneButton('连接电脑').click()
    await expect(androidPage.getByRole('heading', { name: '等待电脑批准' })).toBeVisible({ timeout: 30000 })
  }
  await expect(androidPage.getByRole('heading', { name: '等待电脑批准' })).toBeVisible()
  await expect(phoneButton('新建')).toHaveCount(0)
  const wordmarkVisible = await androidPage.locator('.wordmark').evaluate(element =>
    ['::before', '::after'].every(layer => {
      const style = getComputedStyle(element, layer)
      return parseFloat(style.width) > 0 && parseFloat(style.height) > 0
    }))
  expect(wordmarkVisible).toBe(true)
  passed('Both JanusX wordmark layers occupy their visible bounds on the installed WebView')
  await androidPage.screenshot({ path: join(root, 'android-pending.png') })
  passed('Pending Android shows approval progress and hides the workspace')
  await page.getByRole('button', { name: '拒绝', exact: true }).click()
  await expect(androidPage.getByRole('heading', { name: '电脑已拒绝申请' })).toBeVisible()
  await expect(phoneButton('新建')).toHaveCount(0)
  await pairAgain()
  passed('Rejected phone returns to pairing and can submit a valid QR payload through the paste form')
  await page.getByRole('button', { name: '批准', exact: true }).click()
  await until(() => adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').includes('RECV approved'), 'approval reaches Android')
  passed('Desktop approval reaches Android')
  await expect(androidPage.getByRole('heading', { name: '已连接电脑' })).toBeVisible()
  await expect(androidPage.locator('.facts')).toContainText(workspace.name)
  await androidPage.screenshot({ path: join(root, 'android-device.png') })
  await page.getByRole('button', { name: '撤销授权', exact: true }).click()
  await expect(androidPage.getByRole('heading', { name: '电脑已撤销授权' })).toBeVisible()
  await expect(phoneButton('进入工作区')).toHaveCount(0)
  await pairAgain()
  await page.getByRole('button', { name: '批准', exact: true }).click()
  await expect(androidPage.getByRole('heading', { name: '已连接电脑' })).toBeVisible()
  passed('Desktop revocation locks the Android workbench until a fresh pairing is approved')
  await phoneButton('进入工作区').click()
  await expect(androidPage.getByText('当前工作区没有打开的终端。')).toBeVisible()
  await phoneButton('新建').click()
  await androidPage.getByLabel('会话名称').fill('安卓界面验证')
  await phoneButton('创建会话').click()
  await until(() => {
    terminalId = adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').match(/TERMINAL created ([a-f0-9-]+) pid=(\d+)/)?.[1]
    return Boolean(terminalId)
  }, 'real terminal creation', 60000)
  await until(() => /RECV (output|replay-data)/.test(adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S')), 'terminal output')
  let replay
  await until(async () => {
    replay = await page.evaluate(id => window.electron.terminal.replay(id), terminalId)
    const text = replay.data.replace(/\x1b\][^\x07]*?(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    return /Claude\s*Code|Anthropic|Welcome to Claude|Do you trust|trust this folder/i.test(text)
  }, 'actual Claude Code startup output', 60000)
  report.terminal = { id: terminalId, replayBytes: Buffer.byteLength(replay.data), seq: replay.seq, claudeStartupObserved: true }
  await writeFile(join(root, 'terminal-startup.txt'), replay.data)
  passed('Android creates real desktop Claude terminal and receives replay/output')
  const expand = page.getByRole('button', { name: /展开 Android pairing smoke 的工作树和终端/ })
  if (await expand.isVisible()) await expand.click()
  await expect(page.locator(`[data-sidebar-terminal="${terminalId}"]`)).toBeVisible()
  await expect(page.locator('.cli-terminal .xterm')).toBeVisible()
  await expect(page.locator('[data-mobile-remote]')).toHaveAccessibleName(/手机已连接 · 1 个远程终端/)
  passed('Phone-created Claude terminal appears in desktop sidebar, terminal pane and live status')
  await androidPage.waitForFunction(() => Boolean(window.mobileTerminal))
  await until(async () => /Claude\s*Code|Anthropic|Welcome|trust/i.test(await androidPage.locator('.xterm-rows').innerText()), 'actual ANSI screen painted on Android', 30000)
  const painted = await androidPage.locator('.xterm-rows').innerText()
  expect(painted).not.toContain('\x1b')
  expect(painted).not.toMatch(/RECV output|RECV replay/)
  const fits = await androidPage.evaluate(() => {
    const viewport = document.getElementById('viewport')
    const surface = document.getElementById('surface')
    return surface.getBoundingClientRect().width <= viewport.clientWidth
  })
  expect(fits).toBe(true)
  await tool('放大字号')
  await until(async () => await androidPage.evaluate(() => document.getElementById('surface').getBoundingClientRect().width > document.getElementById('viewport').clientWidth), 'readable font supports horizontal pan')
  await tool('适宽')
  await until(async () => await androidPage.evaluate(() => document.getElementById('surface').getBoundingClientRect().width <= document.getElementById('viewport').clientWidth), 'fit-width restores complete screen')
  passed('Phone shows complete terminal width and supports larger text with horizontal pan')
  await androidPage.getByLabel('回复内容').fill('未发送的草稿')
  await phoneButton('会话').click()
  const sessionRow = androidPage.getByRole('button', { name: /安卓界面验证.*Claude Code.*运行中/ })
  await expect(sessionRow).toBeVisible()
  await androidPage.screenshot({ path: join(root, 'android-sessions.png') })
  await androidPage.getByLabel('外观').selectOption('dark')
  await expect(androidPage.locator('.workbench')).toHaveClass(/dark/)
  await androidPage.screenshot({ path: join(root, 'android-sessions-dark.png') })
  await androidPage.getByLabel('外观').selectOption('light')
  await sessionRow.click()
  await expect(androidPage.getByLabel('回复内容')).toHaveValue('未发送的草稿')
  await phoneButton('会话导航').click()
  await expect(androidPage.getByRole('dialog').locator('[aria-current="page"]')).toHaveText('安卓界面验证')
  adb('shell', 'input', 'keyevent', '4')
  await expect(androidPage.getByRole('dialog')).toHaveCount(0)
  if (process.env.JANUSX_SMOKE_ROTATE === '1') {
    const auto = adb('shell', 'settings', 'get', 'system', 'accelerometer_rotation').trim()
    const rotation = adb('shell', 'settings', 'get', 'system', 'user_rotation').trim()
    try {
      adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0')
      adb('shell', 'settings', 'put', 'system', 'user_rotation', '1')
      await androidPage.waitForFunction(() => innerWidth > innerHeight)
      await androidPage.waitForFunction(() => document.querySelector('.composer').getBoundingClientRect().bottom <= innerHeight + 1 &&
        document.querySelector('.workbench').clientWidth >= innerWidth - 1)
      await expect(androidPage.getByLabel('回复内容')).toHaveValue('未发送的草稿')
      await androidPage.screenshot({ path: join(root, 'android-landscape.png') })
      passed('Rotating the Android Activity keeps the terminal, draft and composer visible at full landscape width')
    } finally {
      adb('shell', 'settings', 'put', 'system', 'user_rotation', rotation)
      adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', auto)
    }
  }
  await androidPage.getByLabel('回复内容').fill('')
  passed('Named real session appears in the authorized workspace; appearance and the unsent draft survive navigation')
  await writeFile(join(root, 'android-screen.txt'), painted)
  adb('shell', 'screencap', '-p', '/sdcard/janus-terminal.png')
  adb('pull', '/sdcard/janus-terminal.png', join(root, 'android-terminal.png'))
  await page.screenshot({ path: join(root, 'desktop-terminal.png') })
  passed('Bundled offline xterm paints real Claude screen without control codes or connection logs')
  if (process.env.JANUSX_SMOKE_RENDER_FAILURE === '1') {
    const log = adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S')
    expect(log).toMatch(/TERMINAL WebView=.+; Android=.+; App=/)
    expect(log).not.toContain('favicon.ico')
    await androidPage.evaluate(() => {
      const icon = document.createElement('img')
      document.body.appendChild(icon)
      icon.dispatchEvent(new Event('error'))
      icon.remove()
    })
    expect(await androidPage.locator('#loading').isVisible()).toBe(false)
    await androidPage.evaluate(() => window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught SyntaxError: Unexpected token ? [test fixture]' })))
    await until(() => adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').includes('Unexpected token ? [test fixture]'), 'script failure reaches native diagnostics')
    // A known syntax failure must not be replaced by a later generic timeout.
    await delay(21000)
    expect(dumpUi()).toContain('Unexpected token ? [test fixture]')
    await Promise.all([androidPage.waitForEvent('domcontentloaded'), tap('同步')])
    await until(async () => /Claude\s*Code|Anthropic|Welcome|trust/i.test(await androidPage.locator('.xterm-rows').innerText()), 'sync recovers renderer after a reported script failure')
    await expect(androidPage.locator('#loading')).toBeHidden()
    expect((await page.evaluate(() => window.electron.remote.status())).terminals.map(t => t.id)).toEqual([terminalId])
    passed('Icon errors stay nonfatal; script errors retain their cause past startup deadlines; sync restores the same PTY')
  }
  if (process.env.JANUSX_SMOKE_LEGACY_APIS === '1') {
    await androidPage.addInitScript(() => {
      delete window.queueMicrotask
      delete Element.prototype.replaceChildren
    })
  }
  await androidPage.reload()
  await until(async () => /Claude\s*Code|Anthropic|Welcome|trust/i.test(await androidPage.locator('.xterm-rows').innerText()), 'renderer reload automatically restores real terminal', 30000)
  expect((await page.evaluate(() => window.electron.remote.status())).terminals.map(t => t.id)).toEqual([terminalId])
  passed('Reloading the Android terminal renderer automatically replays the same live PTY without creating a process')
  if (process.env.JANUSX_SMOKE_LEGACY_APIS === '1') passed('Final APK restores real Claude output with queueMicrotask and replaceChildren removed before page initialization')
  if (process.env.JANUSX_SMOKE_QR === '1') {
    await until(async () => (await page.evaluate(() => window.electron.remote.status())).expiresAt > status.expiresAt, 'automatic pairing renewal while UDP remains connected', 150000)
    const renewed = await page.evaluate(() => window.electron.remote.status())
    expect(renewed.qr).not.toBe(status.qr)
    expect(renewed.connectedDeviceId).toBeTruthy()
    expect(renewed.terminals.map(t => t.id)).toEqual([terminalId])
    passed('Accelerated pairing clock rotates QR credentials while the real approved UDP connection and PTY remain alive')
  }
  if ((await androidPage.locator('.xterm-rows').innerText()).includes('Esc to close')) await tool('Esc')
  const beforeHelp = (await page.evaluate(id => window.electron.terminal.replay(id), terminalId)).seq
  await androidPage.getByLabel('回复内容').click()
  adb('shell', 'input', 'text', '/help')
  await expect(androidPage.getByLabel('回复内容')).toHaveValue('/help')
  await phoneButton('发送').click()
  await until(async () => {
    const current = await page.evaluate(id => window.electron.terminal.replay(id), terminalId)
    return current.seq > beforeHelp && /Help\s+General\s+Commands/.test(await androidPage.locator('.xterm-rows').innerText())
  }, 'real Claude local help response after Android input', 30000)
  await writeFile(join(root, 'android-help-screen.txt'), await androidPage.locator('.xterm-rows').innerText())
  passed('Android sends /help to the real Claude PTY and paints the resulting local command output')
  await tool('Esc')
  await androidPage.evaluate(id => {
    window.mobileTerminal.receive({ type: 'replay-start', terminalId: id, cols: 80, rows: 24, seq: 100 })
    window.mobileTerminal.receive({ type: 'replay-data', terminalId: id, data: '\x1b[2J\x1b[Hdiscard\r\x1b[' })
    window.mobileTerminal.receive({ type: 'replay-data', terminalId: id, data: '2K中文😀\r\nready' })
    window.mobileTerminal.receive({ type: 'replay-end', terminalId: id, seq: 100 })
  }, terminalId)
  await until(async () => (await androidPage.locator('.xterm-rows').innerText()).includes('中文😀'), 'split VT and Unicode rendering')
  expect(await androidPage.locator('.xterm-rows').innerText()).not.toContain('discard')
  await tool('同步')
  await until(async () => /Claude\s*Code|Anthropic|Welcome|trust/i.test(await androidPage.locator('.xterm-rows').innerText()), 'resync restores real terminal after rendering fixture')
  passed('VT rendering fixture handles split erase/cursor sequences and Chinese/emoji, then restores real output')
  const beforeReconnect = approvals()
  await disconnect()
  if (process.env.JANUSX_SMOKE_RETRY === '1') {
    // Wait for the original device's disconnect to reach the host before
    // installing a separate occupied-role fixture. TCP teardown is asynchronous.
    await until(async () => (await page.evaluate(() => window.electron.remote.status())).state.includes('手机已离开信令'), 'original signaling role released')
    // Hold the old room role deliberately to exercise native Android join retry.
    occupiedSocket = new WebSocket(`ws://127.0.0.1:${signalPort}/signal`)
    await new Promise((resolve, reject) => {
      occupiedSocket.once('error', reject)
      occupiedSocket.once('close', code => reject(Error(`Room was not released: ${code}`)))
      occupiedSocket.once('open', () => occupiedSocket.send(JSON.stringify({ type: 'join', role: 'client', invite: qr.invite })))
      occupiedSocket.on('message', raw => { if (JSON.parse(String(raw)).type === 'joined') resolve() })
    })
  }
  await phoneButton('重新连接').click()
  if (occupiedSocket) {
    await until(() => adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').includes('SIGNAL 尚未加入会话，正在自动重试'), 'temporary room occupancy retried', 5000)
    occupiedSocket.terminate(); occupiedSocket = undefined
    passed('Android waits and retries when the previous signaling role has not yet been released')
  }
  await until(() => approvals() > beforeReconnect, 'device reconnect approved')
  await until(async () => /Claude\s*Code|Anthropic|Welcome|trust/i.test(await androidPage.locator('.xterm-rows').innerText()), 'same terminal restored on phone')
  expect((await page.evaluate(() => window.electron.remote.status())).terminals.map(t => t.id)).toEqual([terminalId])
  passed('Reconnect restores the same terminal and screen without creating another process')
  const beforeSecondReconnect = approvals()
  await disconnect(); await phoneButton('重新连接').click()
  await until(() => approvals() > beforeSecondReconnect, 'second fast reconnect approved')
  expect((await page.evaluate(() => window.electron.remote.status())).terminals.map(t => t.id)).toEqual([terminalId])
  passed('Repeated fast reconnect releases the old socket and keeps the same terminal')
  const beforeStopLog = adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S')
  await page.evaluate(() => window.electron.experimental.update({ remoteControl: false }))
  expect((await page.evaluate(() => window.electron.remote.status())).running).toBe(false)
  await until(() => /Desktop left|DATA CLOSED|ICE FAILED|PEER FAILED/.test(adb('logcat', '-d', '-s', 'JanusXP2P:I', '*:S').slice(beforeStopLog.length)), 'desktop stop visible on Android')
  await expect(androidPage.getByRole('heading', { name: '连接已断开' })).toBeVisible()
  await expect(phoneButton('新建')).toHaveCount(0)
  expect((await page.evaluate(id => window.electron.terminal.replay(id), terminalId)).data.length).toBeGreaterThan(0)
  await page.reload()
  await expect(page.locator('[data-mobile-remote]')).toHaveCount(0)
  passed('Disabling the feature disconnects Android, hides the entry and preserves the desktop terminal')
} catch (error) {
  report.error = String(error)
  console.error(error)
  process.exitCode = 1
} finally {
  if (terminalId && page) {
    const replay = await page.evaluate(id => window.electron.terminal.replay(id), terminalId).catch(() => null)
    if (replay) await writeFile(join(root, 'terminal-startup.txt'), replay.data)
  }
  await writeFile(join(root, 'android.log'), adb('logcat', '-d', '-s', 'JanusXP2P:I', 'AndroidRuntime:E', '*:S'))
  await writeFile(join(root, 'report.json'), JSON.stringify(report, null, 2))
  if (terminalId && page) await page.evaluate(id => window.electron.terminal.kill(id), terminalId).catch(() => {})
  adb('shell', 'am', 'force-stop', androidPackage)
  await androidDevice?.close()
  await app?.close()
  occupiedSocket?.terminate()
  await signaling.close()
  console.log(`Evidence: ${root}`)
}
