// weave:plugins-weave
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import semver from 'semver'
import { downloadPublicFile } from './check-published.mjs'

// Bind the upstream by immutable repository ID across the GitHub rename.
const repositoryId = 1436023407
const stable = /^mcp-v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const json = bytes => JSON.parse(bytes.toString('utf8'))
const readJson = async path => json(await readFile(path))

export async function syncWeave(root, tag, download = downloadPublicFile) {
  const upstream = json(await download('https://api.github.com/repositories/' + repositoryId, 64 * 1024))
  const repository = upstream.full_name
  if (upstream.id !== repositoryId || !['TreeX-xx/Weave', 'TreeX-xx/WorkFlowX'].includes(repository)) {
    throw new Error('Unexpected Weave repository identity')
  }
  const api = 'https://api.github.com/repos/' + repository
  if (!tag) {
    const releases = json(await download(api + '/releases?per_page=100', 4 * 1024 * 1024))
    const versions = releases.filter(r => !r.prerelease && !r.draft && stable.test(r.tag_name)).map(r => r.tag_name.slice(5))
    if (!versions.length) return
    tag = 'mcp-v' + versions.sort(semver.rcompare)[0]
  }
  const version = stable.exec(tag)?.[1]
  if (!version || !semver.valid(version)) throw new Error('Expected a stable Weave MCP tag')
  const file = name => join(root, name)
  const lockPath = file('upstream/weave-release.json'), archivePath = file('upstream/weave-mcp.cjs.gz')
  const previous = await readJson(lockPath)
  if (semver.lt(version, previous.version)) return
  const release = json(await download(api + '/releases/tags/' + tag, 256 * 1024))
  if (release.draft || release.prerelease || release.tag_name !== tag) throw new Error('Expected a published stable release')
  async function asset(name, limit) {
    const matches = release.assets.filter(asset => asset.name === name)
    const url = 'https://github.com/' + repository + '/releases/download/' + tag + '/' + name
    if (matches.length !== 1 || matches[0].browser_download_url !== url || matches[0].size > limit) throw new Error('Invalid release asset ' + name)
    const bytes = await download(url, limit)
    if (bytes.length !== matches[0].size || matches[0].digest && matches[0].digest !== 'sha256:' + digest(bytes)) throw new Error('Release asset digest or size mismatch')
    return bytes
  }
  const lock = json(await asset('weave-release.json', 4096))
  const commit = json(await download(api + '/commits/' + tag, 4 * 1024 * 1024))
  if (lock.version !== version || !/^[a-f0-9]{40}$/.test(lock.revision) || commit.sha !== lock.revision) throw new Error('Release metadata does not match its tagged commit')
  const archive = await asset('weave-mcp.cjs.gz', 4 * 1024 * 1024)
  if (digest(archive) !== lock.sha256) throw new Error('Upstream archive SHA-256 mismatch')
  if (version === previous.version) {
    if (previous.revision !== lock.revision || previous.sha256 !== lock.sha256 || digest(await readFile(archivePath)) !== lock.sha256) throw new Error('A pinned Weave release changed')
    return
  }
  const manifest = await readJson(file('manifest.json')), pkg = await readJson(file('package.json'))
  if (pkg.version !== manifest.version || !semver.valid(pkg.version)) throw new Error('Plugin versions disagree')
  const next = semver.inc(pkg.version, 'patch')
  const metadata = await readJson(file('release.json'))
  const url = 'https://github.com/TreeX-xx/JanusX-Plugins/releases/download/weave-v' + next + '/official.weave-' + next + '.jxp'
  // A PR contains the complete lock, candidate and metadata. Keep existing manifest formatting intact.
  async function setField(path, key, oldValue, value) {
    const original = await readFile(path, 'utf8'), field = '"' + key + '": ' + JSON.stringify(oldValue)
    if (original.split(field).length !== 2) throw new Error('Ambiguous release metadata field ' + key)
    return [path, original.replace(field, '"' + key + '": ' + JSON.stringify(value))]
  }
  const updates = [await setField(file('manifest.json'), 'version', manifest.version, next),
    await setField(file('package.json'), 'version', pkg.version, next), await setField(file('release.json'), 'url', metadata.url, url),
    [archivePath, archive], [lockPath, JSON.stringify({ version, revision: lock.revision, sha256: lock.sha256 }, null, 2) + '\n']]
  for (const [path, contents] of updates) await writeFile(path, contents)
  return { tag, version: next }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const candidate = await syncWeave(resolve('plugins/weave'), process.argv[2])
  console.log(candidate ? 'Prepared ' + candidate.tag + ' as plugin ' + candidate.version : 'The pin is current.')
}
