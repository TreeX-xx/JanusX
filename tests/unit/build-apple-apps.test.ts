import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JsonValue } from '@janusx/plugin-sdk'
import { createService } from '../../plugins/build-apple-apps/src/service'
import { availablePhones, projectArgs, projectsIn, type ToolRunner } from '../../plugins/build-apple-apps/src/tools'

const roots: string[] = []
const phone = '12345678-1234-1234-1234-123456789abc'
const deviceList = JSON.stringify({ devices: { 'com.apple.CoreSimulator.SimRuntime.iOS-27-2': [
  { name: 'Test phone', deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-17', udid: phone, isAvailable: true, state: 'Shutdown' },
  { name: 'iPad Pro', deviceTypeIdentifier: 'com.apple.CoreSimulator.SimDeviceType.iPad-Pro', udid: phone, isAvailable: true },
] } })
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'janus-apple-'))
  roots.push(dir)
  const project = { id: 'fixture', name: 'Mobile', root: join(dir, 'checkout') }
  for (const name of ['ios/Demo.xcodeproj', 'ios/Demo.xcworkspace', 'node_modules/Skip.xcodeproj']) {
    await mkdir(join(project.root, name), { recursive: true })
  }
  return { dir, project }
}
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
it('finds app workspaces, skips dependency trees and rejects an escaped project path', async () => {
  const { dir, project } = await fixture()
  expect(await projectsIn(project.root)).toEqual(['ios/Demo.xcworkspace', 'ios/Demo.xcodeproj'].map(p => join(...p.split('/'))))
  const outside = join(dir, 'Other.xcodeproj')
  await mkdir(outside); await symlink(outside, join(project.root, 'Other.xcodeproj'), 'junction')
  await expect(projectArgs(project.root, 'Other.xcodeproj')).rejects.toThrow('invalid-project')
  expect(availablePhones(deviceList)).toEqual([{ id: phone, name: 'Test phone', runtime: '27.2', booted: false }])
})

describe.skipIf(process.platform !== 'darwin' || process.arch !== 'arm64')('Apple simulator command flow', () => {
  async function setup(pauseBuild = false) {
    const { dir, project } = await fixture()
    const run = vi.fn<ToolRunner>(async (file, args, opts) => {
      if (args[0] === '-version') return 'Xcode 27.2'
      if (args[1] === 'list') return deviceList
      if (args.includes('-list')) return JSON.stringify({ workspace: { schemes: ['Demo'] } })
      if (args.includes('build') && pauseBuild) {
        await new Promise<void>((_, reject) => opts.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }))
      }
      if (args.includes('-showBuildSettings')) {
        const folder = join(args[args.indexOf('-derivedDataPath') + 1], 'Build/Products/Debug-iphonesimulator')
        await mkdir(join(folder, 'Demo.app'), { recursive: true })
        return JSON.stringify([{ target: 'Demo', buildSettings: { PRODUCT_TYPE: 'com.apple.product-type.application',
          PLATFORM_NAME: 'iphonesimulator', TARGET_BUILD_DIR: folder, FULL_PRODUCT_NAME: 'Demo.app', PRODUCT_BUNDLE_IDENTIFIER: 'test.demo' } }])
      }
      if (file === '/usr/bin/sips') await writeFile(args.at(-1)!, Buffer.from([255, 216, 255]))
      return ''
    })
    const service = await createService({ directory: join(dir, 'private') }, run)
    const call = (method: string, input: JsonValue = {}, owner = 'page') => service.call(method,
      { instanceId: owner, project, input }, new AbortController().signal)
    const input = { project: 'ios/Demo.xcworkspace', scheme: 'Demo', device: phone }
    await call('environment.read')
    return { service, run, call, input }
  }
  it('builds, boots, installs, launches and captures only the selected simulator', async () => {
    const { service, run, call, input } = await setup()
    try {
      expect(await call('build.start', { ...input, device: 'other' })).toEqual({ error: 'invalid-device' })
      expect(await call('build.start', input)).toMatchObject({ phase: 'building' })
      await vi.waitFor(async () => expect(await call('build.status')).toMatchObject({ phase: 'running', device: phone }))
      const commands = run.mock.calls.map(([, args]) => args)
      expect(commands).toContainEqual(['simctl','bootstatus',phone,'-b'])
      expect(commands).toContainEqual(['simctl','install',phone,expect.stringMatching(/Demo\.app$/)])
      expect(commands).toContainEqual(['simctl','launch',phone,'test.demo'])
      expect(await call('simulator.frame', { device: phone })).toEqual({ image: 'data:image/jpeg;base64,/9j/' })
      expect(run.mock.calls.some(([, args]) => args.includes('screenshot') && args.includes(phone))).toBe(true)
    } finally { await service.stop() }
  })
  it('rejects overlapping work and cancels the compiler on view release', async () => {
    const { service, run, call, input } = await setup(true)
    try {
      await call('build.start', input)
      await vi.waitFor(() => expect(run.mock.calls.some(([, args]) => args.includes('build'))).toBe(true))
      await call('environment.read', {}, 'other')
      expect(await call('build.start', input, 'other')).toEqual({ error: 'build-busy' })
      await service.releaseContext!('page')
      expect(run.mock.calls.some(([, args]) => args.includes('install'))).toBe(false)
      expect(await call('simulator.start', { device: phone }, 'other')).toMatchObject({ phase: 'booting' })
      await vi.waitFor(async () => expect(await call('build.status', {}, 'other')).toMatchObject({ phase: 'running' }))
    } finally { await service.stop() }
  })
})
