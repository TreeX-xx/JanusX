import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { packagePlugin } from '../../scripts/plugins/package-plugin.mjs'
import { buildCatalog, mergeCatalogRelease } from '../../scripts/plugins/build-catalog.mjs'
import { distributionLibrary } from '../../scripts/plugins/distribution-library.mjs'

test('official plugin versions match their package, lock and release download', async () => {
  const api = await distributionLibrary()
  for (const dir of await readdir('plugins', { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const root = join('plugins', dir.name)
    const files = await readdir(root)
    if (!files.includes('manifest.json')) continue
    const read = async file => JSON.parse(await readFile(join(root, file), 'utf8'))
    const { id, version } = await read('manifest.json')
    if (!id.startsWith('official.')) continue
    assert.equal(id, 'official.' + dir.name)
    assert.equal((await read('package.json')).version, version, id)
    if (files.includes('package-lock.json')) {
      const lock = await read('package-lock.json')
      assert.equal(lock.version, version, id)
      assert.equal(lock.packages[''].version, version, id)
    }
    const { url } = await read('release.json')
    const location = api.officialPluginReleaseLocation(id, version)
    assert.ok(location, id)
    if (url.startsWith('https://github.com/TreeX-xx/JanusX/releases/download/')) {
      assert.equal(new URL(url).pathname.split('/').at(-1), location.filename, id)
    } else {
      assert.equal(url, location.url, id)
    }
  }
})

test('desktop tag supplies plugin code and permissions when applying reviewed release metadata', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'janusx-release-metadata-'))
  t.after(() => rm(cwd, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@localhost', ...args], { cwd, encoding: 'utf8' }).trim()
  const directory = join(cwd, 'plugins', 'example')
  await mkdir(directory, { recursive: true })
  await symlink(fileURLToPath(new URL('../../packages', import.meta.url)), join(cwd, 'packages'), 'junction')
  const put = (name, object) => writeFile(join(directory, name + '.json'), JSON.stringify(object))
  const get = async name => JSON.parse(await readFile(join(directory, name + '.json'), 'utf8'))
  const manifest = { id: 'official.example', version: '1.0.0', permissions: [] }
  const pkg = { version: '1.0.0', scripts: { build: 'tag-build' } }
  const root = 'https://example.org/releases/download/'
  const release = { host: '>=0.9.5 <1', url: root + 'v0.9.10/official.example-1.0.0.jxp' }
  await put('manifest', manifest)
  await put('package', pkg)
  await put('release', release)
  git('init', '-q')
  git('add', 'plugins')
  git('commit', '-qm', 'tag')
  const base = git('rev-parse', 'HEAD')
  const candidate = { ...release, host: '>=0.9.12 <1', url: root + 'v0.9.12/official.example-1.0.1.jxp' }
  await put('manifest', { ...manifest, version: '1.0.1', permissions: ['new-on-main'] })
  await put('package', { version: '1.0.1', scripts: { build: 'main-build' } })
  await put('release', candidate)
  git('commit', '-qam', 'reviewed metadata')
  const reviewed = git('rev-parse', 'HEAD')
  await put('release', { ...candidate, host: '*' })
  git('commit', '-qam', 'overbroad range')
  const overbroad = git('rev-parse', 'HEAD')
  git('checkout', '-q', '--detach', base)
  const helper = fileURLToPath(new URL('../../scripts/plugins/apply-release-metadata.mjs', import.meta.url))
  const apply = (tag, revision) => execFileSync(process.execPath, [helper, tag, revision], { cwd, stdio: 'pipe' })
  assert.throws(() => apply('v0.9.12', overbroad), /Invalid reviewed release metadata/)
  apply('v0.9.10', reviewed)
  assert.deepEqual(await get('manifest'), manifest)
  apply('v0.9.12', reviewed)
  assert.deepEqual(await get('manifest'), { ...manifest, version: '1.0.1' })
  assert.deepEqual(await get('package'), { ...pkg, version: '1.0.1' })
  assert.deepEqual(await get('release'), { ...release, host: candidate.host })
})

test('release tools produce host-verifiable artifacts and enforce pinned signing identity and monotonic catalog', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'janus-release-tools-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const pair = generateKeyPairSync('ed25519')
  const keys = { fixture: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() }
  const signing = { keyId: 'fixture', privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), keys }
  const manifest = JSON.parse(await readFile('packages/plugin-sdk/template/manifest.json', 'utf8'))
  await mkdir(join(directory, 'dist'))
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(manifest))
  for (const view of manifest.contributes.views) await writeFile(join(directory, view.entry), '<p>release fixture</p>')
  const input = { directory, output: join(directory, 'output'), publisher: 'JanusX', host: '^0.9.4',
    url: 'https://example.test/release.jxp', platforms: ['win32-x64'], ...signing }
  await assert.rejects(packagePlugin({ ...input, keys: {} }), /Signing key/)
  const built = await packagePlugin(input)
  const api = await distributionLibrary()
  const release = api.verifyPluginRelease(built.signed, keys)
  const archive = await readFile(join(input.output, `${built.basename}.jxp`))
  const contained = api.decodeSignedPluginPackage(archive)
  assert.deepEqual(contained.envelope, built.signed)
  assert.equal(api.pluginDownloadBytes(release, built.signed), archive.length)
  assert.equal((await api.decodePluginArchive(contained.archive, api.verifyPluginRelease(contained.envelope, keys))).manifest.id, manifest.id)
  await assert.rejects(packagePlugin(input), /EEXIST/)
  const first = await buildCatalog({ ...signing, releases: [built.signed], sequence: 1 })
  assert.equal(api.verifyPluginCatalog(first, keys).releases[0].release.id, manifest.id)
  await assert.rejects(buildCatalog({ ...signing, releases: [built.signed], sequence: 1, previous: first }), /must increase/)
  const next = await buildCatalog({ ...signing, releases: [built.signed], sequence: 2, previous: first })
  assert.equal(api.verifyPluginCatalog(next, keys, 2).sequence, 2)
  await assert.rejects(buildCatalog({ ...signing, releases: [built.signed, built.signed], sequence: 3 }), /INVALID_PACKAGE/)

  const sign = payload => api.signPluginPayload(payload, signing.keyId, pair.privateKey)
  const other = sign({ ...release, id: 'official.other' })
  const previous = await buildCatalog({ ...signing, releases: [built.signed, other], sequence: Math.floor(Date.now() / 1000) + 10 })
  const envelope = sign({ ...release, version: '2.0.0' })
  const merged = await mergeCatalogRelease({ ...signing, previous, envelope })
  const before = api.verifyPluginCatalog(previous, keys)
  const after = api.verifyPluginCatalog(merged, keys)
  assert.equal(after.sequence, before.sequence + 1)
  assert.deepEqual(after.releases.map(item => item.envelope), [envelope, other])
  assert.equal(await mergeCatalogRelease({ ...signing, previous: merged, envelope }), merged)
  await assert.rejects(mergeCatalogRelease({ ...signing, previous: merged, envelope: built.signed }), /must increase/)
  await assert.rejects(mergeCatalogRelease({ ...signing, previous: merged,
    envelope: sign({ ...release, version: '2.0.0', url: 'https://example.test/different.jxp' }) }), /must increase/)
})
