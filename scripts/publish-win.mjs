// Desktop releases — keep the original CLI path for Windows recovery builds.
// Both platforms stage independently. Only a complete draft can go public. weave:desktop-release-download
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, readdirSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

function releaseSpec(root, platform) {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const { productName, publish } = parse(readFileSync(join(root, 'electron-builder.yml'), 'utf8'))
  if (publish?.provider !== 'github' || !publish.owner || !publish.repo) throw new Error('A GitHub publish owner and repo are required')
  const match = /^(?:\d+\.){2}\d+(?:-([a-zA-Z][\w-]*)(?:\.[\w-]+)*)?$/.exec(version)
  if (!match) throw new Error('Invalid desktop release version')
  const channel = match[1] ?? 'latest'
  const mac = platform === 'mac'
  const prefix = `${productName}-${version}`
  const primary = mac ? `${prefix}-arm64-mac.zip` : `${prefix}-x64-setup.exe`
  const secondary = mac ? `${prefix}-arm64.dmg` : `${prefix}-x64-portable.exe`
  const manifest = `${channel}${mac ? '-mac' : ''}.yml`
  // Retain the published SHA256SUMS file ordering on each platform.
  const names = mac
    ? [secondary, primary, `${primary}.blockmap`, `${secondary}.blockmap`, manifest]
    : [primary, secondary, `${primary}.blockmap`, manifest]
  return { tag: `v${version}`, repo: `${publish.owner}/${publish.repo}`, prerelease: Boolean(match[1]), version,
    platform, manifest, names, targets: mac ? [primary, secondary] : [primary], sums: `SHA256SUMS-${platform}.txt` }
}

export function releaseFiles(root, outputDirectory, platform = 'win') {
  const spec = releaseSpec(root, platform)
  const directory = outputDirectory ?? join(root, 'release', spec.version)
  const files = spec.names.map(name => join(directory, name))
  for (const file of files) {
    const stat = statSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile() || !stat.size) throw new Error(`Release artifact missing or empty: ${basename(file)}`)
  }
  const update = parse(readFileSync(join(directory, spec.manifest), 'utf8'))
  if (update?.version !== spec.version || update.path !== spec.targets[0] || update.packages != null ||
      !Array.isArray(update.files) || update.files.length !== spec.targets.length) {
    throw new Error(`${spec.manifest} does not match the current version and target artifacts`)
  }
  // Never resolve arbitrary paths from the manifest. Validate every permitted file, including the DMG.
  for (const name of spec.targets) {
    const entry = update.files.find(item => item?.url === name)
    const file = join(directory, name)
    const sha512 = fileHash(file, 'sha512', 'base64')
    if (!entry || entry.sha512 !== sha512 || entry.size !== statSync(file).size || (name === update.path && update.sha512 !== sha512)) {
      throw new Error(`${name} does not match the update manifest hash and size`)
    }
  }
  return { ...spec, files, directory }
}

function withTemporaryDirectory(action) {
  const directory = mkdtempSync(join(tmpdir(), 'janusx-release-'))
  try { return action(directory) } finally { rmSync(directory, { recursive: true, force: true }) }
}

function runner(root) {
  return (command, args, { capture = false } = {}) => execFileSync(command, args, {
    cwd: root, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })
}

function githubJson(run, endpoint) {
  return JSON.parse(run('gh', ['api', endpoint], { capture: true }))
}

function assertSource(run, release) {
  if (run('git', ['status', '--porcelain'], { capture: true }).trim()) {
    throw new Error('Release staging/publication requires a clean checkout of the version tag')
  }
  const head = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim()
  const remote = githubJson(run, `repos/${release.repo}/commits/${encodeURIComponent(`refs/tags/${release.tag}`)}`)
  if (remote.sha !== head) throw new Error('Remote version tag does not match the current checkout')
  return head
}

function draftRelease(run, release, { allowMissing = false } = {}) {
  // The tag endpoint may omit drafts. Enumerate the authenticated release list
  // so a retry can find an unpublished release rather than try to recreate it.
  const pages = JSON.parse(run('gh', ['api', `repos/${release.repo}/releases?per_page=100`, '--paginate', '--slurp'], { capture: true }))
  if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) throw new Error('Release list is unavailable')
  const matches = pages.flat().filter(candidate => candidate.tag_name === release.tag)
  if (matches.length > 1) throw new Error(`Multiple releases for ${release.tag}; resolve the duplicate drafts first`)
  const [remote] = matches
  if (!remote) {
    if (allowMissing) return null
    throw new Error(`Draft release not found: ${release.tag}`)
  }
  if (remote.tag_name !== release.tag || remote.draft !== true) throw new Error('Only an unpublished draft may be staged or published; use a new version')
  if (remote.prerelease !== release.prerelease) throw new Error('Draft prerelease status does not match the version')
  if (!Array.isArray(remote.assets)) throw new Error('Release assets are unavailable')
  return remote
}

// Verification is synchronous. Reuse a bounded buffer across both platforms' large installers.
const hashBuffer = Buffer.allocUnsafe(1024 * 1024)
function fileHash(file, algorithm, encoding) {
  const hash = createHash(algorithm)
  const fd = openSync(file, 'r')
  try {
    let n
    while ((n = readSync(fd, hashBuffer)) > 0) hash.update(hashBuffer.subarray(0, n))
    return hash.digest(encoding)
  } finally { closeSync(fd) }
}

const sha256 = file => fileHash(file, 'sha256', 'hex')

function runtimeIdentity(root, release, head) {
  const checker = join(root, 'scripts/check-packaged-runtime.mjs')
  const unpacked = join(release.directory, 'win-unpacked')
  const files = []
  const visit = directory => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) visit(path)
      else if (entry.isFile()) files.push([path, sha256(path)])
      else throw new Error(`Unsupported runtime entry: ${path}`)
    }
  }
  if (existsSync(unpacked)) visit(unpacked)
  return { head, node: process.version, platform: process.platform, arch: process.arch,
    checker: existsSync(checker) ? sha256(checker) : null,
    artifacts: release.files.map(file => [file, sha256(file)]), unpacked: files }
}

function remoteAsset(remote, name) {
  const matches = remote?.assets.filter(asset => asset.name === name) ?? []
  if (matches.length > 1) throw new Error(`Duplicate remote artifact: ${name}`)
  const asset = matches[0]
  if (asset && (asset.state !== 'uploaded' || !Number.isSafeInteger(asset.size) || asset.size <= 0)) {
    throw new Error(`Remote artifact is not fully uploaded: ${name}`)
  }
  return asset
}

function assertRemoteFile(run, release, asset, file, { metadataOnly = false } = {}) {
  if (asset.size !== statSync(file).size) throw new Error(`Remote artifact differs: ${basename(file)}`)
  if (asset.digest) {
    if (asset.digest !== `sha256:${sha256(file)}`) throw new Error(`Remote artifact differs: ${basename(file)}`)
    return
  }
  if (metadataOnly) return
  // GitHub may omit digests for older assets. Compare downloaded bytes instead.
  withTemporaryDirectory(temporary => {
    run('gh', ['release', 'download', release.tag, '--repo', release.repo, '--pattern', basename(file), '--dir', temporary])
    if (sha256(join(temporary, basename(file))) !== sha256(file)) throw new Error(`Remote artifact differs: ${basename(file)}`)
  })
}

// Keep the public checksums reproducible without writing to the candidate directory.
function filesWithChecksums(release, temporary) {
  const sums = join(temporary, release.sums)
  writeFileSync(sums, release.files.map(file => `${sha256(file)}  ${basename(file)}\n`).join(''))
  return [...release.files, sums]
}

function verifyWindowsRuntime(root, run, release, head) {
  const identity = runtimeIdentity(root, release, head)
  const receiptPath = join(release.directory, 'staging-runtime.json')
  let verified = false
  try { verified = JSON.stringify(JSON.parse(readFileSync(receiptPath, 'utf8'))) === JSON.stringify(identity) } catch { /* No matching verification yet. */ }
  if (verified) console.log('Reusing runtime verification: source, checker and all packaged bytes match.')
  else run(process.execPath, [join(root, 'scripts/check-packaged-runtime.mjs'), '--portable', '--release-dir', release.directory])
  if (JSON.stringify(runtimeIdentity(root, release, head)) !== JSON.stringify(identity)) throw new Error('Artifacts changed during runtime verification')
  if (!verified) writeFileSync(receiptPath, JSON.stringify(identity))
}

function verifyMacArchive(root, run, release) {
  run(process.execPath, [join(root, 'scripts/check-mac-release.mjs'), join(release.directory, release.targets[0])])
}

function stage(root, run, outputDirectory, platform) {
  const release = releaseFiles(root, outputDirectory, platform)
  const head = assertSource(run, release)
  const existing = draftRelease(run, release, { allowMissing: true })
  for (const file of release.files) {
    const asset = remoteAsset(existing, basename(file))
    if (asset) assertRemoteFile(run, release, asset, file, { metadataOnly: true })
  }
  if (platform === 'mac') {
    const hashes = release.files.map(sha256)
    verifyMacArchive(root, run, release)
    if (release.files.some((file, index) => sha256(file) !== hashes[index])) throw new Error('Artifacts changed during Mac verification')
  } else {
    verifyWindowsRuntime(root, run, release, head)
  }
  if (assertSource(run, release) !== head) throw new Error('Source changed during verification')
  releaseFiles(root, outputDirectory, platform)
  // Refresh after native verification. Another machine may already have staged its platform.
  withTemporaryDirectory(temporary => {
    const files = filesWithChecksums(release, temporary)
    const remote = draftRelease(run, release, { allowMissing: true })
    const missing = []
    for (const file of files) {
      const asset = remoteAsset(remote, basename(file))
      if (asset) assertRemoteFile(run, release, asset, file)
      else missing.push(file)
    }
    if (!remote) {
      run('gh', ['release', 'create', release.tag, '--draft', '--verify-tag', '--title', release.tag, '--notes', '', ...(release.prerelease ? ['--prerelease'] : []), '--repo', release.repo])
    }
    if (missing.length) run('gh', ['release', 'upload', release.tag, ...missing, '--repo', release.repo])
  })
  console.log(`Staged ${platform} for ${release.tag}. After both platforms and notes are ready, use npm run publish:desktop. Nothing was published.`)
}

export function stageWin(root = process.cwd(), run = runner(root), { outputDirectory } = {}) {
  stage(root, run, outputDirectory, 'win')
}

export function stageMac(root = process.cwd(), run = runner(root), { outputDirectory } = {}) {
  stage(root, run, outputDirectory, 'mac')
}

function draftSnapshot(remote, names) {
  const files = names.map(name => {
    const asset = remoteAsset(remote, name)
    if (!asset) throw new Error(`Remote artifact missing: ${name}`)
    return [name, asset.id, asset.size, asset.digest, asset.updated_at]
  })
  return JSON.stringify([remote.id, files])
}

export function publishDesktop(root = process.cwd(), run = runner(root), { outputDirectory, macDirectory } = {}) {
  const win = releaseFiles(root, outputDirectory)
  const mac = releaseSpec(root, 'mac')
  const head = assertSource(run, win)
  const remote = draftRelease(run, win)
  const names = [...win.names, win.sums, ...mac.names, mac.sums]
  const snapshot = draftSnapshot(remote, names)
  withTemporaryDirectory(temporary => {
    const verify = release => {
      for (const file of filesWithChecksums(release, temporary)) {
        assertRemoteFile(run, release, remoteAsset(remote, basename(file)), file)
      }
    }
    verify(win)
    // Windows publishers need not copy Mac artifacts by hand. Validate the actual draft bytes.
    let directory = macDirectory ?? win.directory
    if (!macDirectory && !mac.names.some(name => existsSync(join(directory, name)))) {
      directory = temporary
      run('gh', ['release', 'download', win.tag, '--repo', win.repo, '--dir', temporary, ...mac.names.flatMap(name => ['--pattern', name])])
    }
    verify(releaseFiles(root, directory, 'mac'))
  })
  if (assertSource(run, win) !== head || draftSnapshot(draftRelease(run, win), names) !== snapshot) {
    throw new Error('Source or draft changed during publication checks')
  }
  run('gh', ['release', 'edit', win.tag, '--draft=false', `--prerelease=${win.prerelease}`, `--latest=${!win.prerelease}`, '--repo', win.repo])
}

// Existing callers and the old npm command must go through the same two-platform gate.
export const publishWin = publishDesktop

export function parsePublishArgs(args) {
  const options = { stage: false, check: false, mac: false, outputDirectory: undefined, macDirectory: undefined }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--stage') options.stage = true
    else if (arg === '--check') options.check = true
    else if (arg === '--mac') options.mac = true
    else if (['--release-dir', '--mac-dir'].includes(arg) && args[index + 1] && !args[index + 1].startsWith('--')) {
      options[arg === '--mac-dir' ? 'macDirectory' : 'outputDirectory'] = resolve(args[++index])
    } else throw new Error(`Unknown or incomplete argument: ${arg}. Use [--stage | --check] [--mac] [--release-dir directory] [--mac-dir directory].`)
  }
  if (options.stage && options.check) throw new Error('--stage and --check are mutually exclusive')
  if (options.mac && !options.stage && !options.check) throw new Error('--mac requires --stage or --check')
  if (options.macDirectory && (options.stage || options.check)) throw new Error('--mac-dir is only for publishing')
  return options
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parsePublishArgs(process.argv.slice(2))
    if (options.check) {
      const root = process.cwd()
      const release = releaseFiles(root, options.outputDirectory, options.mac ? 'mac' : 'win')
      if (options.mac) verifyMacArchive(root, runner(root), release)
    } else if (options.stage) {
      const action = options.mac ? stageMac : stageWin
      action(process.cwd(), undefined, options)
    } else publishDesktop(process.cwd(), undefined, options)
  } catch (error) { console.error(error.message); process.exitCode = 1 }
}
