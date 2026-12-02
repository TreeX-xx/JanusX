import assert from 'node:assert/strict'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { inspectMachO, checkMacNativeResources } from '../../scripts/check-macos-resources.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
for (const arch of ['arm64', 'x64']) test('inspects actual node-pty resources for ' + arch, async () => {
  const bytes = await readFile(new URL(`../../node_modules/node-pty/prebuilds/darwin-${arch}/pty.node`, import.meta.url))
  const result = inspectMachO(bytes, arch)
  assert.equal(result.architecture, arch)
  assert.match(result.deploymentTarget, /^\d+\.\d+\.\d+$/)
  assert.throws(() => inspectMachO(bytes, arch === 'arm64' ? 'x64' : 'arm64'), /architecture mismatch/)
  assert.throws(() => inspectMachO(bytes.subarray(0, 40), arch), /Invalid Mach-O/)
  const invalid = Buffer.from(bytes); invalid.writeUInt32LE(0, 36)
  assert.throws(() => inspectMachO(invalid, arch), /load command size/)
})
test('rejects foreign formats and missing deployment metadata', () => {
  assert.throws(() => inspectMachO(Buffer.from('MZ'), 'x64'), /Mach-O/)
  const bytes = Buffer.alloc(32); bytes.writeUInt32LE(0xfeedfacf); bytes.writeUInt32LE(0x0100000c, 4)
  assert.throws(() => inspectMachO(bytes, 'arm64'), /deployment target/)
})
// Office assets are downloaded explicitly; the packaging hook itself must fail if absent.
test('rejects invalid architecture before packaging', async () => {
  await assert.rejects(checkMacNativeResources({ root, arch: 'universal' }), /Unsupported Mac architecture/)
})

test('the dev Dock PNG matches the packaged Mac icon and its catalog resolves by name', { skip: process.platform !== 'darwin' }, async t => {
  const { mac } = parse(await readFile(join(root, 'electron-builder.yml'), 'utf8'))
  const catalog = mac.extraResources.find(resource => resource.to === 'Assets.car')
  const temp = await mkdtemp(join(tmpdir(), 'janusx-mac-icon-'))
  t.after(() => rm(temp, { recursive: true, force: true }))
  const fallback = join(temp, 'fallback.iconset'), named = join(temp, 'catalog.iconset')
  execFileSync('iconutil', ['-c', 'iconset', '-o', fallback, join(root, mac.icon)])
  execFileSync('iconutil', ['-c', 'iconset', '-o', named, join(root, catalog.from), mac.extendInfo.CFBundleIconName])
  const retina = 'icon_512x512@2x.png'
  const dock = await readFile(join(root, 'resources/macos/dock-icon.png'))
  assert.equal(dock.readUInt32BE(16), 1024)
  assert.ok(dock.equals(await readFile(join(fallback, retina))))
  assert.equal((await readFile(join(named, retina))).readUInt32BE(16), 1024)
})

test('requires Mac signing and rejects a valid signature for a different application', async t => {
  const config = parse(await readFile(join(root, 'electron-builder.yml'), 'utf8'))
  assert.equal(config.mac.forceCodeSigning, true)
  const { default: verify } = await import(new URL('../../' + config.afterSign, import.meta.url))
  if (process.platform !== 'darwin') return
  const appOutDir = await mkdtemp(join(tmpdir(), 'janusx-signature-'))
  t.after(() => rm(appOutDir, { recursive: true, force: true }))
  const app = join(appOutDir, 'Probe.app')
  const contents = join(app, 'Contents')
  await mkdir(join(contents, 'MacOS'), { recursive: true })
  await copyFile('/usr/bin/true', join(contents, 'MacOS/Probe'))
  await writeFile(join(contents, 'Info.plist'), `<plist version="1.0"><dict>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleExecutable</key><string>Probe</string>
    <key>CFBundleIdentifier</key><string>com.janusx.app</string>
  </dict></plist>`)
  const context = { electronPlatformName: 'darwin', appOutDir, packager: { appInfo: { productFilename: 'Probe', id: config.appId } } }
  const sign = id => execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--identifier', id, app], { stdio: 'pipe' })
  sign('Electron')
  assert.throws(() => verify(context))
  sign(config.appId)
  verify(context)
})
