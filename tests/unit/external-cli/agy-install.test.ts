import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { agyRelease, installAgy } from '../../../src/main/external-cli/agy-install'

const fixture = vi.hoisted(() => ({ download: vi.fn(), run: vi.fn(), home: '' }))
vi.mock('../../../src/main/lib/download', () => ({ downloadHostAsset: fixture.download }))
vi.mock('../../../src/main/platform/process-host', () => ({ runChecked: fixture.run }))
vi.mock('../../../src/main/platform/runtime-context', () => ({
  localSystem: () => ({ platform: 'win32', architecture: 'x64', home: fixture.home }),
}))
const payload = Buffer.from('native binary fixture')
const release = { version: '1.5.18', url: 'https://storage.googleapis.com/antigravity-public/antigravity-cli/test/agy.exe',
  sha512: createHash('sha512').update(payload).digest('hex') }
afterEach(async () => {
  vi.unstubAllEnvs(); fixture.download.mockReset(); fixture.run.mockReset()
  if (fixture.home) await rm(fixture.home, { recursive: true, force: true })
  fixture.home = ''
})
it('selects the canonical platform manifest and rejects an untrusted binary location', async () => {
  fixture.download.mockResolvedValueOnce(Buffer.from(JSON.stringify(release)))
  await expect(agyRelease('darwin', 'arm64')).resolves.toEqual(release)
  expect(fixture.download.mock.calls[0][0]).toMatch(/\/manifests\/darwin_arm64\.json$/)
  fixture.download.mockResolvedValueOnce(Buffer.from(JSON.stringify({ ...release, url: 'https://elsewhere.invalid/agy.exe' })))
  await expect(agyRelease('win32', 'x64')).rejects.toThrow('manifest')
  await expect(agyRelease('linux', 'ia32')).rejects.toThrow('Unsupported')
})
it('checks the payload before installation, preserves competing installations, and updates the detected program', async () => {
  fixture.home = await mkdtemp(join(tmpdir(), 'JanusX agy 安装-'))
  vi.stubEnv('LOCALAPPDATA', fixture.home)
  const dir = join(fixture.home, 'agy', 'bin'), path = join(dir, 'agy.exe')
  const manifest = Buffer.from(JSON.stringify(release))
  fixture.download.mockResolvedValueOnce(manifest).mockResolvedValueOnce(Buffer.from('bad download'))
  expect(await installAgy()).toMatchObject({ success: false, error: expect.stringContaining('checksum') })
  expect(await readdir(dir)).toEqual([])
  fixture.download.mockResolvedValueOnce(manifest).mockResolvedValueOnce(payload)
  expect(await installAgy()).toMatchObject({ success: true, target: { path, version: release.version } })
  fixture.download.mockResolvedValueOnce(manifest).mockResolvedValueOnce(payload)
  expect((await installAgy()).success).toBe(false)
  expect(await readFile(path)).toEqual(payload)
  expect(await readdir(dir)).toEqual(['agy.exe'])
  fixture.download.mockResolvedValueOnce(manifest)
  expect((await installAgy(path)).success).toBe(true)
  expect(fixture.run).toHaveBeenCalledWith(path, ['update'], expect.anything())
})

it('cancels a download without leaving an executable or a staged archive', async () => {
  fixture.home = await mkdtemp(join(tmpdir(), 'janusx-agy-cancel-'))
  vi.stubEnv('LOCALAPPDATA', fixture.home)
  const controller = new AbortController()
  const report = vi.fn()
  fixture.download.mockResolvedValueOnce(Buffer.from(JSON.stringify(release)))
    .mockImplementationOnce(async (_url, _limit, signal, _percent, options) => {
      expect(signal).toBe(controller.signal)
      options.onBytes({ receivedBytes: 8 })
      controller.abort()
      signal.throwIfAborted()
    })
  expect(await installAgy(undefined, {signal: controller.signal, report}))
    .toEqual({ success: false, error: 'AGY_INSTALL_CANCELLED' })
  expect(report.mock.calls.map(([value]) => value.phase)).toEqual(['checking', 'connecting', 'downloading'])
  expect(await readdir(join(fixture.home, 'agy', 'bin'))).toEqual([])
})
