import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// The workflow runs this reviewed helper outside the detached desktop checkout.
const require = createRequire(realpathSync('packages/plugin-sdk/package.json'))
const semver = require('semver')
const [tag, reviewedCommit] = process.argv.slice(2)
if (!/^v\d+\.\d+\.\d+$/.test(tag) || !/^[0-9a-f]{40}$/.test(reviewedCommit)) throw Error('Invalid release input')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const reviewed = path => JSON.parse(execFileSync('git', ['show', reviewedCommit + ':' + path], { encoding: 'utf8' }))
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n')

for (const name of readdirSync('plugins')) {
  const directory = 'plugins/' + name
  const manifestPath = directory + '/manifest.json'
  if (!existsSync(manifestPath)) continue
  const releasePath = directory + '/release.json'
  const manifest = read(manifestPath)
  const release = read(releasePath)
  const candidate = reviewed(releasePath)
  const destination = new URL('../' + tag + '/', release.url)
  if (new URL('.', candidate.url).href !== destination.href) continue

  const { id, version } = reviewed(manifestPath)
  if (id !== manifest.id || semver.valid(version) !== version || semver.prerelease(version)
    || semver.lt(version, manifest.version) || candidate.url !== new URL(id + '-' + version + '.jxp', destination).href
    || !semver.satisfies(tag.slice(1), candidate.host) || !semver.subset(candidate.host, release.host)) {
    throw Error('Invalid reviewed release metadata for ' + manifest.id)
  }
  // Build scripts, dependencies, publisher, platforms and trust all come from the tag.
  if (version !== manifest.version) {
    write(manifestPath, { ...manifest, version })
    const packagePath = directory + '/package.json'
    write(packagePath, { ...read(packagePath), version })
    const lockPath = directory + '/package-lock.json'
    if (existsSync(lockPath)) {
      const lock = read(lockPath)
      lock.version = version
      lock.packages[''].version = version
      write(lockPath, lock)
    }
  }
  if (candidate.host !== release.host) write(releasePath, { ...release, host: candidate.host })
  console.log(manifest.id, version, candidate.host)
}
