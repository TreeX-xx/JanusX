// Note: .agents/notes/planning/workflowx-plugin.md
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import semver from 'semver'
import { PLUGIN_API_VERSION } from '@janusx/plugin-sdk'
import { distributionLibrary } from './distribution-library.mjs'
import { packagePlugin } from './package-plugin.mjs'

const [payloads, output, publishedCatalog] = process.argv.slice(2)
if (!payloads || !output || !publishedCatalog) throw new Error('Expected payload directory, output directory and published catalog')
const json = async path => JSON.parse(await readFile(path, 'utf8'))
const batch = await json(process.env.REVIEWED_BATCH ?? 'plugins/catalog/package-candidates.json')
if (!/^[a-f0-9]{40}$/.test(batch.reviewedSourceRevision)) throw new Error('Invalid reviewed source revision')
execFileSync('git', ['merge-base', '--is-ancestor', batch.reviewedSourceRevision, 'HEAD'])
const sourceJson = path => JSON.parse(execFileSync('git', ['show', batch.reviewedSourceRevision + ':' + path], { encoding: 'utf8' }))
const trust = await json('plugins/catalog/trust.json')
const api = await distributionLibrary()
const catalog = api.verifyPluginCatalog(await json(publishedCatalog), trust.keys, 0, Date.now(), true)
const keyId = process.env.JANUSX_PLUGIN_KEY_ID

for (const [name, expected] of Object.entries(batch.packages)) {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !/^[a-f0-9]{64}$/.test(expected.contentDigest)) throw new Error('Invalid reviewed package record')
  const source = join('plugins', name)
  const manifest = sourceJson(source + '/manifest.json')
  const metadata = sourceJson(source + '/release.json')
  const built = join(payloads, name)
  const location = api.officialPluginReleaseLocation(manifest.id, manifest.version)
  if (manifest.id !== 'official.' + name || manifest.version !== expected.version || !location || metadata.url !== location.url
      || !isDeepStrictEqual(manifest, await json(join(built, 'manifest.json')))) throw new Error('Package identity or manifest mismatch: ' + name)
  if (manifest.native && !trust.nativePlugins[manifest.id]?.includes(keyId)) throw new Error('Unauthorized native publisher for ' + name)
  const current = catalog.releases.find(item => item.release.id === manifest.id)
  if (current && !semver.gt(manifest.version, current.release.version)) throw new Error('Version is already published: ' + name)
  const { release } = await packagePlugin({ ...metadata, directory: built, output, keys: trust.keys, keyId,
    privateKey: process.env.JANUSX_PLUGIN_SIGNING_KEY, expectedContentDigest: expected.contentDigest })
  for (const platform of release.platforms) api.assertPluginCompatibility(release, batch.testedHost, PLUGIN_API_VERSION, platform)
  console.log(`Verified ${release.id} ${release.version} for ${release.host} (${release.contentDigest})`)
}
