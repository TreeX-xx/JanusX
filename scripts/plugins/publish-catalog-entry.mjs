import { readFile, writeFile } from 'node:fs/promises'
import { PLUGIN_API_VERSION } from '@janusx/plugin-sdk'
import { mergeCatalogRelease } from './build-catalog.mjs'
import { downloadPublicFile } from './check-published.mjs'
import { distributionLibrary } from './distribution-library.mjs'

const [plugin, catalogPath] = process.argv.slice(2)
if (!plugin || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(plugin) || !catalogPath) {
  throw new Error('Usage: node scripts/plugins/publish-catalog-entry.mjs PLUGIN CATALOG_JSON')
}
const readJson = async path => JSON.parse(await readFile(path, 'utf8'))
const trust = await readJson('plugins/catalog/trust.json')
const batch = await readJson('plugins/catalog/package-candidates.json')
const candidate = batch.packages[plugin] ?? batch.published?.[plugin]
const manifest = await readJson(`plugins/${plugin}/manifest.json`)
// A later independent release may supersede a pinned pre-release.
const reviewed = candidate?.version === manifest.version ? candidate : undefined
const host = reviewed ? batch.testedHost : (await readJson('package.json')).version
const api = await distributionLibrary()
const location = api.officialPluginReleaseLocation(manifest.id, manifest.version)
if (!location || manifest.id !== `official.${plugin}`) throw new Error('Invalid official plugin release identity')

const bytes = await downloadPublicFile(location.url, api.SIGNED_PACKAGE_LIMIT)
const { archive, envelope } = api.decodeSignedPluginPackage(bytes)
const release = api.verifyPluginRelease(envelope, trust.keys)
if (release.id !== manifest.id || release.version !== manifest.version || release.url !== location.url || release.packageFormat !== 'jxp/2') {
  throw new Error('The published package does not match the reviewed plugin version and release URL')
}
if (reviewed && release.contentDigest !== reviewed.contentDigest) throw new Error('Package differs from the reviewed build')
const pkg = await api.decodePluginArchive(archive, release)
if (pkg.manifest.native && !trust.nativePlugins[release.id]?.includes(envelope.keyId)) {
  throw new Error('The published native plugin is not authorized by the host')
}
for (const platform of release.platforms) api.assertPluginCompatibility(release, host, PLUGIN_API_VERSION, platform)

const previous = await readJson(catalogPath)
const next = await mergeCatalogRelease({ previous, envelope, keys: trust.keys, keyId: process.env.JANUSX_PLUGIN_KEY_ID,
  privateKey: process.env.JANUSX_PLUGIN_SIGNING_KEY })
if (next !== previous) await writeFile(catalogPath, JSON.stringify(next, null, 2) + '\n')
console.log(`${release.id} ${release.version} ${next === previous ? 'is already in' : 'added to'} the verified catalog.`)
