// weave:desktop-platforms
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import signLocal from '../../scripts/sign-local-macos.cjs'

test('a missing local certificate stops packaging before signing', t => {
  const home = mkdtempSync(join(tmpdir(), 'janusx-no-pin-'))
  t.after(() => rmSync(home, { recursive: true }))
  const result = spawnSync(process.execPath, ['scripts/sign-local-macos.cjs'], {
    encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home },
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /identity\.pem/)
})

// Opt in because signing can prompt for keychain access.
test('two local builds accept each other and reject an ad hoc replacement', {
  skip: process.platform !== 'darwin' || process.env.JANUSX_TEST_LOCAL_SIGNING !== '1',
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'janusx-sign-'))
  t.after(() => rmSync(root, { recursive: true }))
  const builds = []
  for (const version of ['1', '2']) {
    const app = join(root, version, 'Probe.app')
    const contents = join(app, 'Contents')
    mkdirSync(join(contents, 'MacOS'), { recursive: true })
    copyFileSync('/usr/bin/true', join(contents, 'MacOS', 'Probe'))
    writeFileSync(join(contents, 'Info.plist'), `<plist version="1.0"><dict>
      <key>CFBundleIdentifier</key><string>com.janusx.signing-probe</string>
      <key>CFBundlePackageType</key><string>APPL</string>
      <key>CFBundleExecutable</key><string>Probe</string>
      <key>CFBundleVersion</key><string>${version}</string>
    </dict></plist>`)
    await signLocal({ app, platform: 'darwin', preAutoEntitlements: false,
      optionsForFile: () => ({ timestamp: 'none' }) })
    const result = spawnSync('/usr/bin/codesign', ['-d', '-r-', app], { encoding: 'utf8' })
    assert.equal(result.status, 0)
    const requirement = (result.stdout + result.stderr).match(/designated => (.+)/)?.[1]
    assert.match(requirement, /com\.janusx\.signing-probe/)
    builds.push({ app, requirement })
  }
  for (const [a, b] of [builds, [...builds].reverse()]) {
    execFileSync('/usr/bin/codesign', ['--verify', '-R', '=' + a.requirement, b.app])
  }
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', builds[1].app])
  assert.notEqual(spawnSync('/usr/bin/codesign', ['--verify', '-R', '=' + builds[0].requirement, builds[1].app]).status, 0)
})
