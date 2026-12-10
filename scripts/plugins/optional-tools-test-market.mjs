// Test-only marketplace with an ephemeral signer and disposable profiles.
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, writeFile, cp, rm } from 'node:fs/promises'
import { createServer } from 'node:https'
import { join, resolve } from 'node:path'
import { packagePlugin } from './package-plugin.mjs'
import { buildCatalog } from './build-catalog.mjs'

export async function createWorkbenchTestMarket({ superAgent = false } = {}) {
  const evidence = resolve('artifacts/optional-tools')
  await mkdir(evidence, { recursive: true })
  const stage = await mkdtemp(join(evidence, 'desktop-')), appDirectory = join(stage, 'app')
  console.log('Desktop evidence', stage)
  const cert = join(stage, 'cert.pem'), tlsKey = join(stage, 'tls.key')
  const config = join(stage, 'openssl.cnf')
  await writeFile(config, '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=server\n[dn]\nCN=localhost\n[server]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,digitalSignature,keyEncipherment\n')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-config', config, '-keyout', tlsKey, '-out', cert], { stdio: 'ignore' })
  const files = new Map()
  let catalogOffline = false
  const server = createServer({ cert: await readFile(cert), key: await readFile(tlsKey) }, (req, res) => {
    if (catalogOffline && req.url === '/index.json') { res.writeHead(503); res.end(); return }
    const bytes = files.get(req.url)
    res.writeHead(bytes ? 200 : 404); res.end(bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'https://127.0.0.1:' + server.address().port
  const key = generateKeyPairSync('ed25519'), keyId = 'optional-tools-test'
  const keys = { [keyId]: key.publicKey.export({ type: 'spki', format: 'pem' }) }
  const signing = { keys, keyId, privateKey: key.privateKey.export({ type: 'pkcs8', format: 'pem' }) }
  const buildEnv = { ...process.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: stage }
  const close = async () => {
    server.closeAllConnections(); server.close()
    await rm(tlsKey, { force: true })
  }
  try {
    const releases = []
    for (const slug of ['automations', 'repository', ...(superAgent ? ['superagent'] : [])]) {
      const payload = join(stage, slug)
      execFileSync(process.execPath, [resolve('plugins', slug === 'superagent' ? 'superagent/build.mjs' : 'shared/workbench-panel/build.mjs')], { cwd: resolve('plugins', slug), env: { ...buildEnv, JANUSX_PLUGIN_BUILD_ROOT: payload } })
      await cp('plugins/' + slug + '/manifest.json', join(payload, 'manifest.json'))
      const meta = JSON.parse(await readFile('plugins/' + slug + '/release.json', 'utf8'))
      const manifest = JSON.parse(await readFile(join(payload, 'manifest.json'), 'utf8'))
      const asset = '/' + manifest.id + '-' + manifest.version + '.jxp'
      const result = await packagePlugin({ ...meta, ...(slug === 'superagent' ? { host: '>=0.9.14 <1.0.0' } : {}), url: origin + asset, publisher: 'Local integration test', directory: payload, output: stage, ...signing })
      releases.push(result.signed)
      files.set(asset, await readFile(join(stage, result.basename + '.jxp')))
      console.log('Verified test package', result.basename, result.bytes)
    }
    files.set('/index.json', Buffer.from(JSON.stringify(await buildCatalog({ releases, sequence: 1, ...signing }))))
    const production = JSON.parse(await readFile('plugins/catalog/trust.json', 'utf8'))
    const trust = { catalogUrl: origin + '/index.json', keys: { ...production.keys, ...keys }, nativePlugins: { ...production.nativePlugins, ...(superAgent ? { 'official.superagent': [...(production.nativePlugins['official.superagent'] ?? []), keyId] } : {}) } }
    await writeFile(join(stage, 'trust.json'), JSON.stringify(trust))
    await writeFile(join(stage, 'build.json'), JSON.stringify({ appDirectory, profile: join(stage, 'fresh') }))
    execFileSync(process.execPath, ['node_modules/electron-vite/bin/electron-vite.js', 'build', '--config', 'scripts/plugins/blueprint-dev.config.ts', '--outDir', appDirectory], { env: buildEnv, stdio: 'ignore' })

    return { stage, close, setOffline(value) { catalogOffline = value }, async launchEnvironment(profile) {
      const run = await mkdtemp(join(stage, 'launch-'))
      await writeFile(join(run, 'build.json'), JSON.stringify({ appDirectory, profile }))
      return { JANUSX_LOCAL_PLUGIN_DIRECTORY: run, NODE_EXTRA_CA_CERTS: cert }
    } }
  } catch (error) { await close(); throw error }
}
