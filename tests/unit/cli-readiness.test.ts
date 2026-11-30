import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { closeLocalCliSetup, ensureLocalCli, installLocalCli, prepareLocalCli, probeCli, useCliReadiness, useLocalCliInstall, useLocalCliSetup } from '../../src/renderer/src/stores/cli-readiness'

beforeEach(() => { closeLocalCliSetup(); useCliReadiness.setState({ probes: {} }); useLocalCliInstall.setState({ activeTool: null, errors: {}, completed: null }) })
afterEach(() => { closeLocalCliSetup(); vi.unstubAllGlobals() })

it('forced post-install detection waits for an older probe and then actually checks again', async () => {
  let release!: (value: unknown) => void
  const detect = vi.fn().mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    .mockResolvedValue({ toolId: 'codex', installed: true, runnable: true })
  vi.stubGlobal('window', { electron: { externalCli: { detect } } })
  const previous = probeCli('codex')
  const refreshed = probeCli('codex', undefined, true)
  release({ toolId: 'codex', installed: false, runnable: false })
  await expect(previous).resolves.toMatchObject({ runnable: false })
  await expect(refreshed).resolves.toMatchObject({ runnable: true })
  expect(detect).toHaveBeenCalledTimes(2)
})

it('starting installation closes setup and releases the launch before installation completes', async () => {
  let installed = false
  let release!: () => void
  const install = vi.fn(async () => { await new Promise<void>(resolve => { release = resolve }); installed = true; return { toolId: 'codex', success: true } })
  vi.stubGlobal('window', { electron: { externalCli: {
    detect: async () => ({ toolId: 'codex', installed, runnable: installed }), install,
  } } })
  const launch = ensureLocalCli('codex')
  await vi.waitFor(() => expect(useLocalCliSetup.getState().request?.checking).toBe(false))
  const preparing = prepareLocalCli(true)
  await expect(launch).resolves.toBe(false)
  expect(useLocalCliSetup.getState().request).toBeNull()
  await expect(installLocalCli('codex')).resolves.toMatchObject({ success: false })
  expect(install).toHaveBeenCalledTimes(1)
  release()
  await preparing
  expect(useLocalCliSetup.getState().request).toBeNull()
  expect(useLocalCliInstall.getState().completed?.result).toMatchObject({ toolId: 'codex', success: true })
  expect(useCliReadiness.getState().probes['local:codex'].runnable).toBe(true)
})
