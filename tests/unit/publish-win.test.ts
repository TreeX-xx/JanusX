import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { parse, stringify } from 'yaml'
import { parsePublishArgs, publishDesktop, publishWin, releaseFiles, stageMac, stageWin } from '../../scripts/publish-win.mjs'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })
function asset(name: string, bytes: Buffer) {
  return { name, state: 'uploaded', size: bytes.length, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` }
}
function fixture(version = '1.0.0') {
  const root = mkdtempSync(join(tmpdir(), 'janusx-publish-test-')); roots.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ version }))
  writeFileSync(join(root, 'electron-builder.yml'), stringify({ productName: 'JanusX', publish: { provider: 'github', owner: 'owner', repo: 'repo' } }))
  const directory = join(root, 'release', version); mkdirSync(directory, { recursive: true })
  const setup = `JanusX-${version}-x64-setup.exe`, bytes = Buffer.from('setup')
  writeFileSync(join(directory, setup), bytes)
  writeFileSync(join(directory, `${setup}.blockmap`), 'blockmap')
  writeFileSync(join(directory, `JanusX-${version}-x64-portable.exe`), 'portable')
  const sha512 = createHash('sha512').update(bytes).digest('base64')
  writeFileSync(join(directory, version.includes('-') ? 'beta.yml' : 'latest.yml'), stringify({ version, path: setup, sha512, files: [{ url: setup, sha512, size: bytes.length }] }))
  const release = releaseFiles(root)
  const zip = `JanusX-${version}-arm64-mac.zip`, dmg = `JanusX-${version}-arm64.dmg`
  const files = [zip, dmg].map(url => {
    const bytes = Buffer.from(url)
    writeFileSync(join(directory, url), bytes)
    writeFileSync(join(directory, url + '.blockmap'), 'map')
    return { url, size: bytes.length, sha512: createHash('sha512').update(bytes).digest('base64') }
  })
  const macManifest = version.includes('-') ? 'beta-mac.yml' : 'latest-mac.yml'
  writeFileSync(join(directory, macManifest), stringify({ version, path: zip, sha512: files[0].sha512, files }))
  const macNames = [dmg, zip, zip + '.blockmap', dmg + '.blockmap', macManifest]
  const content = new Map<string, Buffer>()
  for (const [platform, names] of [['win', release.names], ['mac', macNames]] as const) {
    const lines = names.map((name: string) => {
      const bytes = readFileSync(join(directory, name))
      content.set(name, bytes)
      return createHash('sha256').update(bytes).digest('hex') + '  ' + name + '\n'
    })
    content.set(`SHA256SUMS-${platform}.txt`, Buffer.from(lines.join('')))
  }
  const assets = [...content].map(([name, bytes]) => asset(name, bytes))
  const state = {
    remote: { tag_name: release.tag, draft: true, prerelease: version.includes('-'), assets: [...assets] } as { tag_name: string; draft: boolean; prerelease: boolean; assets: typeof assets } | null,
    dirty: '', tagSha: 'commit', runtimeFailure: false, uploadFailure: false, authFailure: false,
  }
  const calls: { command: string; args: string[] }[] = []
  const run = (command: string, args: string[]) => {
    calls.push({ command, args })
    if (command === 'git') return args[0] === 'status' ? state.dirty : 'commit'
    if (command === process.execPath) { if (state.runtimeFailure) throw new Error('smoke failed'); return '' }
    if (command !== 'gh') throw new Error(`Unexpected command: ${command}`)
    if (args[0] === 'api') {
      if (state.authFailure) throw new Error('HTTP 403 forbidden')
      if (args[1].includes('/commits/')) return JSON.stringify({ sha: state.tagSha })
      return JSON.stringify([state.remote ? [state.remote] : []])
    }
    if (args[1] === 'create') state.remote = { tag_name: release.tag, draft: true, prerelease: version.includes('-'), assets: [] }
    if (args[1] === 'upload') {
      for (const file of args.slice(3, args.indexOf('--repo'))) {
        const bytes = readFileSync(file)
        content.set(basename(file), bytes)
        state.remote!.assets.push(asset(basename(file), bytes))
        if (state.uploadFailure) throw new Error('upload failed')
      }
    }
    if (args[1] === 'download') {
      args.forEach((value, index) => {
        if (value !== '--pattern') return
        const name = args[index + 1]
        writeFileSync(join(args[args.indexOf('--dir') + 1], name), content.get(name)!)
      })
    }
    if (args[1] === 'edit') state.remote!.draft = false
    return ''
  }
  return { root, directory, setup, release, assets, run, calls, state, zip, dmg, macManifest, macNames, content,
    actions: () => calls.filter(call => call.command === 'gh' && call.args[0] === 'release').map(call => call.args[1]) }
}

describe('Windows draft staging and explicit publication', () => {
  it('reuses staging verification on upload retry but rechecks changed portable bytes', () => {
    const f = fixture()
    stageWin(f.root, f.run)
    stageWin(f.root, f.run)
    expect(f.calls.filter(call => call.command === process.execPath)).toHaveLength(1)
    writeFileSync(f.release.files[1], 'new portable')
    f.state.remote!.assets = []
    stageWin(f.root, f.run)
    expect(f.calls.filter(call => call.command === process.execPath)).toHaveLength(2)
  })
  it.each(['1.0.0', '1.0.0-beta.1'])('stages %s without publishing', version => {
    const f = fixture(version); f.state.remote = null
    stageWin(f.root, f.run)
    expect(f.actions()).toEqual(['create', 'upload'])
    expect(f.state.remote!.draft).toBe(true)
    expect(f.state.remote!.prerelease).toBe(version.includes('-'))
    expect(f.calls.find(call => call.command === process.execPath)!.args).toContain('--portable')
  })
  it('does not mutate GitHub if runtime verification fails', () => {
    const f = fixture(); f.state.remote = null; f.state.runtimeFailure = true
    expect(() => stageWin(f.root, f.run)).toThrow('smoke failed')
    expect(f.actions()).toEqual([])
  })
  it('rejects an altered setup before any external command', () => {
    const f = fixture(); writeFileSync(join(f.directory, f.setup), 'different')
    expect(() => stageWin(f.root, f.run)).toThrow('hash and size')
    expect(f.calls).toEqual([])
  })
  it('rejects artifacts modified during the runtime check', () => {
    const f = fixture()
    expect(() => stageWin(f.root, (command: string, args: string[]) => {
      const result = f.run(command, args)
      if (command === process.execPath) writeFileSync(f.release.files[1], 'changed portable')
      return result
    })).toThrow('Artifacts changed')
    expect(f.actions()).toEqual([])
  })
  it('resumes partial uploads, skipping identical files without a rebuild', () => {
    const f = fixture(); f.state.remote = null; f.state.uploadFailure = true
    expect(() => stageWin(f.root, f.run)).toThrow('upload failed')
    expect(f.state.remote!.draft).toBe(true)
    expect(f.state.remote!.assets).toHaveLength(1)
    f.state.uploadFailure = false
    stageWin(f.root, f.run)
    expect(f.state.remote!.assets).toHaveLength(5)
    expect(f.actions()).toEqual(['create', 'upload', 'upload'])
    expect(f.calls.filter(call => call.args[1] === 'upload')[1].args).not.toContain(f.release.files[0])
    expect(f.calls.every(call => !call.args.includes('--clobber'))).toBe(true)
  })
  it('leaves an identical staged release alone', () => {
    const f = fixture(); stageWin(f.root, f.run)
    expect(f.actions()).toEqual([])
  })
  it.each([stageWin, publishWin])('rejects remote byte changes', action => {
    const f = fixture(); f.state.remote!.assets[0].digest = `sha256:${'0'.repeat(64)}`
    expect(() => action(f.root, f.run)).toThrow('Remote artifact differs')
    expect(f.actions()).toEqual([])
  })
  it.each([stageWin, publishWin])('refuses an already public release', action => {
    const f = fixture(); f.state.remote!.draft = false
    expect(() => action(f.root, f.run)).toThrow('unpublished draft')
    expect(f.actions()).toEqual([])
  })
  it.each(['public', 'conflict', 'prerelease'])('rejects remote %s before running the package', reason => {
    const f = fixture()
    if (reason === 'public') f.state.remote!.draft = false
    else if (reason === 'conflict') f.state.remote!.assets[0].digest = `sha256:${'0'.repeat(64)}`
    else f.state.remote!.prerelease = true
    expect(() => stageWin(f.root, f.run)).toThrow()
    expect(f.calls.some(call => call.command === process.execPath)).toBe(false)
    expect(f.actions()).toEqual([])
  })
  it('rechecks the draft after runtime verification before uploading', () => {
    const f = fixture(); f.state.remote!.assets = []
    expect(() => stageWin(f.root, (command: string, args: string[]) => {
      const result = f.run(command, args)
      if (command === process.execPath) f.state.remote!.draft = false
      return result
    })).toThrow('unpublished draft')
    expect(f.actions()).toEqual([])
  })
  it('rechecks conflicting remote bytes introduced during runtime verification', () => {
    const f = fixture()
    expect(() => stageWin(f.root, (command: string, args: string[]) => {
      const result = f.run(command, args)
      if (command === process.execPath) f.state.remote!.assets[0].digest = `sha256:${'0'.repeat(64)}`
      return result
    })).toThrow('Remote artifact differs')
    expect(f.actions()).toEqual([])
  })
  it('downloads a digestless staged asset only once after runtime verification', () => {
    const f = fixture(); f.state.remote!.assets[0].digest = ''
    stageWin(f.root, f.run)
    expect(f.actions()).toEqual(['download'])
    const runtime = f.calls.findIndex(call => call.command === process.execPath)
    const download = f.calls.findIndex(call => call.command === 'gh' && call.args[1] === 'download')
    expect(download).toBeGreaterThan(runtime)
  })
  it.each(['dirty', 'tag'])('rejects source mismatch: %s', reason => {
    const f = fixture()
    if (reason === 'tag') f.state.tagSha = 'another-commit'
    else f.state.dirty = ' M src/main/index.ts'
    expect(() => stageWin(f.root, f.run)).toThrow(reason === 'tag' ? 'Remote version tag' : 'clean checkout')
    expect(f.actions()).toEqual([])
  })
  it('never treats authentication failure as an absent release', () => {
    const f = fixture(); f.state.authFailure = true
    expect(() => stageWin(f.root, f.run)).toThrow('403')
    expect(f.actions()).toEqual([])
  })
  it('refuses an incomplete draft without building', () => {
    const f = fixture(); f.state.remote!.assets.pop()
    expect(() => publishWin(f.root, f.run)).toThrow('Remote artifact missing')
    expect(f.actions()).toEqual([])
    expect(f.calls.every(call => call.command !== process.execPath)).toBe(true)
  })
  it.each(['1.0.0', '1.0.0-beta.1'])('publishes %s with no build or runtime launch', version => {
    const f = fixture(version); publishWin(f.root, f.run)
    expect(f.actions()).toEqual(['edit'])
    expect(f.calls.every(call => ['gh', 'git'].includes(call.command))).toBe(true)
    expect(f.calls.at(-1)!.args).toContain(`--latest=${!version.includes('-')}`)
    expect(f.calls.at(-1)!.args).toContain(`--prerelease=${version.includes('-')}`)
  })
  it('compares downloaded bytes when GitHub omits digests', () => {
    const f = fixture(); f.state.remote!.assets[0].digest = ''
    publishWin(f.root, f.run)
    expect(f.actions()).toEqual(['download', 'edit'])
  })
  it('rejects mismatched downloaded bytes instead of exposing the draft', () => {
    const f = fixture(); f.state.remote!.assets[0].digest = ''
    expect(() => publishWin(f.root, (command: string, args: string[]) => {
      const result = f.run(command, args)
      if (command === 'gh' && args[1] === 'download') {
        writeFileSync(join(args[args.indexOf('--dir') + 1], basename(f.release.files[0])), 'wrong')
      }
      return result
    })).toThrow('Remote artifact differs')
    expect(f.actions()).toEqual(['download'])
    expect(f.state.remote!.draft).toBe(true)
  })
  it('rejects a mismatched prerelease flag', () => {
    const f = fixture(); f.state.remote!.prerelease = true
    expect(() => publishWin(f.root, f.run)).toThrow('prerelease status')
    expect(f.actions()).toEqual([])
  })
  it('validates the specified output directory', () => {
    const f = fixture()
    expect(() => stageWin(f.root, f.run, { outputDirectory: join(f.root, 'missing') })).toThrow('Release artifact missing')
    expect(f.calls).toEqual([])
  })
  it.each([['--replace-existing'], ['--release-dir'], ['--stage', '--check'], ['--unknown'], ['--mac'], ['--mac-dir'], ['--check', '--mac-dir', 'other']])('rejects invalid CLI options %j', (...args) => {
    expect(() => parsePublishArgs(args)).toThrow()
  })
})

describe('Desktop release completeness', () => {
  it.each(['1.0.0', '1.0.0-beta.1'])('stages both platforms in either order and publishes %s once', version => {
    for (const [first, second] of [[stageWin, stageMac], [stageMac, stageWin]]) {
      const f = fixture(version)
      f.state.remote = null
      first(f.root, f.run)
      expect(() => publishWin(f.root, f.run)).toThrow('Remote artifact missing')
      expect(f.state.remote!.draft).toBe(true)
      second(f.root, f.run)
      expect(f.state.remote!.assets).toHaveLength(11)
      expect(f.state.remote!.assets).toEqual(expect.arrayContaining(f.assets))
      expect(f.actions()).toEqual(['create', 'upload', 'upload'])
      publishDesktop(f.root, f.run)
      expect(f.actions()).toEqual(['create', 'upload', 'upload', 'edit'])
      expect(f.state.remote!.draft).toBe(false)
      expect(() => publishDesktop(f.root, f.run)).toThrow('unpublished draft')
    }
  })
  it('rejects every partial combination, including each missing manifest, before any publish action', () => {
    const f = fixture()
    for (const missing of f.assets) {
      f.state.remote!.assets = f.assets.filter(item => item !== missing)
      expect(() => publishDesktop(f.root, f.run)).toThrow(`Remote artifact missing: ${missing.name}`)
    }
    expect(f.actions()).toEqual([])
  })
  it('refuses an unfinished upload, duplicate or altered remote asset', () => {
    const f = fixture()
    const zip = f.assets.find(a => a.name === f.zip)!
    zip.state = 'starter'
    expect(() => publishWin(f.root, f.run)).toThrow('not fully uploaded')
    zip.state = 'uploaded'
    f.state.remote!.assets.push(zip)
    expect(() => publishWin(f.root, f.run)).toThrow('Duplicate')
    f.state.remote!.assets.pop()
    zip.digest = `sha256:${'f'.repeat(64)}`
    expect(() => publishWin(f.root, f.run)).toThrow('Remote artifact differs')
    expect(f.actions()).toEqual([])
  })
  it.each(['version', 'path', 'architecture', 'extra', 'size', 'digest', 'zip', 'dmg'])('rejects wrong Mac %s before staging', problem => {
    const f = fixture(), file = join(f.directory, f.macManifest)
    const manifest = parse(readFileSync(file, 'utf8'))
    if (problem === 'version') manifest.version = '0.9.0'
    if (problem === 'path') manifest.path = f.dmg
    if (problem === 'architecture') manifest.files[0].url = f.zip.replace('arm64', 'x64')
    if (problem === 'extra') manifest.files.push(manifest.files[0])
    if (problem === 'size') manifest.files[1].size++
    if (problem === 'digest') manifest.sha512 = 'wrong'
    if (problem === 'zip' || problem === 'dmg') writeFileSync(join(f.directory, f[problem]), 'changed')
    writeFileSync(file, stringify(manifest))
    expect(() => stageMac(f.root, f.run)).toThrow(/does not match/)
    expect(f.calls).toEqual([])
  })
  it('does not stage an invalid signed Mac archive and resumes an interrupted Mac upload', () => {
    const f = fixture()
    f.state.remote = null
    f.state.runtimeFailure = true
    expect(() => stageMac(f.root, f.run)).toThrow('smoke failed')
    expect(f.actions()).toEqual([])
    expect(f.calls.find(call => call.command === process.execPath)!.args[0]).toContain('check-mac-release.mjs')
    f.state.runtimeFailure = false
    f.state.uploadFailure = true
    expect(() => stageMac(f.root, f.run)).toThrow('upload failed')
    f.state.uploadFailure = false
    stageMac(f.root, f.run)
    expect(f.state.remote!.assets).toHaveLength(6)
    expect(f.state.remote!.draft).toBe(true)
    expect(f.actions()).toEqual(['create', 'upload', 'upload'])
  })
  it('checks the staged Mac artifacts when the publisher has only the Windows files', () => {
    const f = fixture()
    for (const name of f.macNames) rmSync(join(f.directory, name))
    publishDesktop(f.root, f.run)
    expect(f.actions()).toEqual(['download', 'edit'])
    const args = f.calls.find(call => call.args[1] === 'download')!.args
    expect(existsSync(args[args.indexOf('--dir') + 1])).toBe(false)
    expect(f.macNames.every(name => args.includes(name))).toBe(true)
  })
  it('will not publish a damaged Mac ZIP downloaded from a draft', () => {
    const f = fixture()
    for (const name of f.macNames) rmSync(join(f.directory, name))
    f.content.set(f.zip, Buffer.from('invalid'))
    expect(() => publishDesktop(f.root, f.run)).toThrow('hash and size')
    expect(f.actions()).toEqual(['download'])
    expect(f.state.remote!.draft).toBe(true)
  })
  it('checks a separate local Mac candidate and refuses to silently replace missing files', () => {
    const f = fixture()
    const macDirectory = join(f.root, 'separate')
    mkdirSync(macDirectory)
    expect(() => publishDesktop(f.root, f.run, { macDirectory })).toThrow('Release artifact missing')
    for (const name of f.macNames) renameSync(join(f.directory, name), join(macDirectory, name))
    publishDesktop(f.root, f.run, { macDirectory })
    expect(f.actions()).toEqual(['edit'])
  })
  it('rechecks the draft immediately before publication', () => {
    const f = fixture()
    let reads = 0
    expect(() => publishDesktop(f.root, (command: string, args: string[]) => {
      if (args[0] === 'api' && args[1].includes('/releases?') && ++reads === 2) {
        f.state.remote!.assets[0].digest = 'changed'
      }
      return f.run(command, args)
    })).toThrow('draft changed')
    expect(f.actions()).toEqual([])
  })
  it('stops if two machines created drafts for the same tag', () => {
    const f = fixture()
    const run = (command: string, args: string[]) => args[0] === 'api' && args[1].includes('/releases?')
      ? JSON.stringify([[f.state.remote], [f.state.remote]]) : f.run(command, args)
    expect(() => stageMac(f.root, run)).toThrow('Multiple releases')
    expect(() => publishWin(f.root, run)).toThrow('Multiple releases')
    expect(f.actions()).toEqual([])
  })
})

describe('Release trigger boundaries', () => {
  it('keeps package commands private and both public entry points on the same gate', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    const { publish } = parse(readFileSync(new URL('../../electron-builder.yml', import.meta.url), 'utf8'))
    expect(publish.releaseType).toBe('draft')
    expect(publish.channel).toBe('${channel}')
    for (const cmd of ['package:win:build', 'package:mac', 'package:linux']) expect(scripts[cmd]).toContain('--publish never')
    expect(scripts['stage:mac']).toContain('--stage --mac')
    expect(scripts['publish:win']).toBe(scripts['publish:desktop'])
  })
  const workflow = (name: string) => parse(readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), 'utf8'))
  it('only permits manual read-only artifact builds', () => {
    const release = workflow('release-win')
    expect(Object.keys(release.on)).toEqual(['workflow_dispatch'])
    expect(release.permissions).toEqual({ contents: 'read' })
    const steps = release.jobs['build-win'].steps
    expect(steps.some((step: { uses?: string }) => step.uses?.startsWith('actions/upload-artifact@'))).toBe(true)
    expect(steps.some((step: { env?: object }) => step.env && 'GH_TOKEN' in step.env)).toBe(false)
  })
  it('keeps verification manual without automatic PR or branch-push runs', () => {
    const verify = workflow('verify')
    expect(verify.on.workflow_dispatch).toBeDefined()
    expect(verify.on.pull_request).toBeUndefined()
    expect(verify.on.push).toBeUndefined()
    expect(verify.jobs.verify).toBeDefined()
  })
})
