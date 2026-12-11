// Exercise the production downloader and verifier against a signed HTTPS market in a disposable profile.
import { generateKeyPairSync } from 'node:crypto'
import { createServer } from 'node:https'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { generate } from 'selfsigned'
import { buildCatalog } from '../../../scripts/plugins/build-catalog.mjs'
import { packagePlugin } from '../../../scripts/plugins/package-plugin.mjs'
import { electron, expect, test as base, type Page } from './desktop-test'

type Launch = NonNullable<Parameters<typeof electron.launch>[0]>
type Market = { launch(options: Launch): ReturnType<typeof electron.launch>; publish(index: number): void; corrupt(value: boolean): void; pauseNextDownload(): () => void; hits: string[] }
const run = promisify(execFile)
export const test = base.extend<{}, { market: Market }>({
  market: [async ({}, use) => {
    const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-design-market-'))
    const cert = await generate([{ name: 'commonName', value: '127.0.0.1' }], { extensions: [
      { name: 'basicConstraints', cA: true }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, keyCertSign: true },
      { name: 'extKeyUsage', serverAuth: true }, { name: 'subjectAltName', altNames: [{ type: 7, ip: '127.0.0.1' }] },
    ] })
    const files = new Map<string, Buffer>(), catalogs: Buffer[] = [], hits: string[] = []
    let version = 0, corrupt = false
    let downloadGate: Promise<void> | undefined
    const server = createServer({ key: cert.private, cert: cert.cert }, (req, res) => {
      const path = req.url!
      hits.push(path)
      const bytes = path === '/index.json' ? catalogs[version] : files.get(path)
      if (!bytes) { res.writeHead(404).end(); return }
      res.setHeader('content-length', bytes.length)
      const send = () => res.end(corrupt && path.endsWith('.jxp') ? Buffer.alloc(bytes.length) : bytes)
      if (downloadGate && path.endsWith('.jxp')) {
        void downloadGate.then(send)
        downloadGate = undefined
      } else send()
    })
    try {
      await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
      const origin = 'https://127.0.0.1:' + (server.address() as { port: number }).port
      const key = generateKeyPairSync('ed25519'), keyId = 'design-market-test'
      const keys = { [keyId]: String(key.publicKey.export({ type: 'spki', format: 'pem' })) }
      const signing = { keyId, keys, privateKey: String(key.privateKey.export({ type: 'pkcs8', format: 'pem' })) }
      const pkg = join(root, 'package'), out = join(root, 'app')
      await symlink(resolve('node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
      const ca = join(root, 'ca.pem')
      await writeFile(ca, cert.cert)
      await writeFile(join(root, 'trust.json'), JSON.stringify({ catalogUrl: origin + '/index.json', keys, nativePlugins: { 'official.design': [keyId], 'official.superagent': [keyId] } }))
      await writeFile(join(root, 'build.json'), '{}')
      await run(process.execPath, ['plugins/design/build.mjs'], { env: { ...process.env, JANUSX_PLUGIN_BUILD_ROOT: pkg } })
      const manifest = JSON.parse(await readFile('plugins/design/manifest.json', 'utf8'))
      const tools = []
      for (const name of ['automations', 'repository', 'superagent']) {
        const directory = resolve('plugins', name)
        const stage = join(root, name)
        const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8'))
        await run(process.execPath, [name === 'superagent' ? 'build.mjs' : '../shared/build-host-panel.mjs'], {
          cwd: directory, env: { ...process.env, JANUSX_PLUGIN_BUILD_ROOT: stage },
        })
        await writeFile(join(stage, 'manifest.json'), JSON.stringify(manifest))
        const path = '/' + manifest.id + '-' + manifest.version + '.jxp'
        const result = await packagePlugin({ ...signing, directory: stage, output: root, publisher: 'Fixture', host: '>=0.9.13',
          platforms: [process.platform + '-' + process.arch], url: origin + path })
        files.set(path, await readFile(join(root, result.basename + '.jxp')))
        tools.push(result.signed)
      }
      for (const [index, next] of ['0.1.0', '0.1.1', '0.1.2'].entries()) {
        manifest.version = next
        if (index === 2) { manifest.capabilities.required.push('ui.toast'); manifest.permissions.push({ name: 'ui.toast' }) }
        await writeFile(join(pkg, 'manifest.json'), JSON.stringify(manifest))
        const path = '/' + manifest.id + '-' + next + '.jxp'
        const result = await packagePlugin({ ...signing, directory: pkg, output: root, publisher: 'Fixture', host: '>=0.9.13',
          platforms: [process.platform + '-' + process.arch], url: origin + path })
        files.set(path, await readFile(join(root, result.basename + '.jxp')))
        catalogs.push(Buffer.from(JSON.stringify(await buildCatalog({ ...signing, releases: [result.signed, ...tools], sequence: index + 1 }))))
      }
      await run(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', out],
        { env: { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: root }, maxBuffer: 16 * 1024 * 1024 })
      await use({ hits, publish: index => { version = index }, corrupt: value => { corrupt = value },
        pauseNextDownload() {
          let resume!: () => void
          downloadGate = new Promise<void>(resolve => { resume = resolve })
          return resume
        }, async launch(options) {
        const profile = options.args?.find(arg => arg.startsWith('--user-data-dir='))!.slice('--user-data-dir='.length)!
        const descriptor = join(dirname(profile), 'market-build')
        await mkdir(descriptor, { recursive: true })
        await writeFile(join(descriptor, 'build.json'), JSON.stringify({ profile, appDirectory: out }))
        const args = options.args?.filter(arg => !arg.endsWith('index.js') && !arg.endsWith('.mjs')) ?? []
        if (!options.executablePath) args.unshift(resolve('scripts/plugins/blueprint-dev-entry.mjs'))
        return electron.launch({ ...options, args, timeout: 30000, env: { ...options.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: descriptor, NODE_EXTRA_CA_CERTS: ca } })
      } })
    } finally { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); await rm(root, { recursive: true, force: true }) }
  }, { scope: 'worker', timeout: 150_000 }],
})
export const designPanel = (page: Page, name: string) => page.frameLocator('iframe[data-design-panel]:visible').getByRole('complementary', { name, exact: true })
export async function installDesign(page: Page) {
  // Playwright checks inner-frame coordinates independently of the animated outer split.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForFunction(() => Boolean(window.electron?.plugins))
  const result = await page.evaluate(async () => {
    const api = window.electron.plugins!
    const list = await api.request({ type: 'list' })
    if (!list.ok || (list.data as { plugins: { manifest: { id: string } }[] }).plugins.some((plugin: { manifest: { id: string } }) => plugin.manifest.id === 'official.design')) return list
    const downloaded = await api.request({ type: 'installOfficial', id: 'official.design' })
    return downloaded.ok ? api.request({ type: 'enable', id: 'official.design' }) : downloaded
  })
  expect(result.ok, JSON.stringify(result)).toBe(true)
}
