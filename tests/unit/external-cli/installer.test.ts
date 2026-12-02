import { dirname, resolve } from 'path'
import { describe, expect, it, vi } from 'vitest'
import { CliInstaller } from '../../../src/main/external-cli/installer'
import { EXTERNAL_CLI_TOOLS } from '../../../src/main/external-cli/tool-registry'

function createHarness(options: {
  npmPath?: string
  platform?: NodeJS.Platform
  exitCode?: number
  stderr?: string
} = {}) {
  const run = vi.fn(async () => ({ exitCode: options.exitCode ?? 0, stdout: '', stderr: options.stderr ?? '' }))
  const installer = new CliInstaller({
    platform: options.platform ?? 'win32',
    env: { PATH: options.npmPath ? dirname(options.npmPath) : '', APPDATA: 'C:\\Users\\test\\AppData\\Roaming' },
    homeDir: 'C:\\Users\\test',
    isRegularFile: async candidate => resolve(candidate) === resolve(options.npmPath ?? ''),
    run,
  })
  return { installer, run }
}

describe('CliInstaller', () => {
  it('prepares missing npm under the install lock and explicitly pins the private prefix', async () => {
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const run = vi.fn(async () => ({ exitCode: 0, stdout: '', stderr: '' }))
    const prepareNpm = vi.fn(async () => { await gate; return { path: 'C:\\private\\npm.cmd', pathDirs: ['C:\\private'] } })
    const installer = new CliInstaller({ platform: 'win32', env: {}, homeDir: 'C:\\fixture',
      isRegularFile: async () => false, run, prepareNpm, installPrefix: () => "C:\\user's data\\tools" })
    const first = installer.install(EXTERNAL_CLI_TOOLS.claude)
    await expect(installer.install(EXTERNAL_CLI_TOOLS.codex)).resolves.toMatchObject({ success: false, error: 'Another install is already running.' })
    release()
    await expect(first).resolves.toMatchObject({ success: true })
    expect(prepareNpm).toHaveBeenCalledWith(undefined)
    expect(run.mock.calls[0][1].join(' ')).toContain("--prefix 'C:\\user''s data\\tools'")
    expect(installer.buildUninstallCommand('C:\\private\\npm.cmd', EXTERNAL_CLI_TOOLS.claude).args.join(' ')).toContain('--prefix')
  })

  it('refuses to run when npm cannot be located and hands out the manual command', async () => {
    const { installer, run } = createHarness()

    await expect(installer.install(EXTERNAL_CLI_TOOLS.claude)).resolves.toEqual({
      success: false,
      command: 'npm i -g @anthropic-ai/claude-code@latest',
      error: expect.stringContaining('npm was not found'),
    })
    expect(run).not.toHaveBeenCalled()
  })

  it('runs npm through PowerShell on Windows and reports success', async () => {
    const npmPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\npm.cmd'
    const { installer, run } = createHarness({ npmPath })

    await expect(installer.install(EXTERNAL_CLI_TOOLS.claude)).resolves.toEqual({
      success: true,
      command: `& "${npmPath}" i -g @anthropic-ai/claude-code@latest`,
    })
    expect(run.mock.calls[0][0]).toBe('powershell.exe')
  })

  it('surfaces only the tail of a failed install', async () => {
    const npmPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\npm.cmd'
    const { installer } = createHarness({ npmPath, exitCode: 1, stderr: 'line1\nline2\nnpm ERR! boom' })

    const result = await installer.install(EXTERNAL_CLI_TOOLS.claude)
    expect(result.success).toBe(false)
    expect(result.error).toContain('npm ERR! boom')
  })

  it('keeps the lock and verifies Claude after an npm download lasting over five minutes', async () => {
    const npmPath = '/tools/bin/npm'
    const downloadMs = 6 * 60_000
    const target = { path: '/tools/bin/claude', version: '2.1.332' }
    const verifyInstall = vi.fn(async () => target)
    const installer = new CliInstaller({
      platform: 'darwin',
      env: { PATH: dirname(npmPath) },
      homeDir: '/Users/test',
      isRegularFile: async candidate => candidate === npmPath,
      run: async (_file, _args, { timeout }) => {
        const duration = Math.min(timeout ?? downloadMs, downloadMs)
        await new Promise(resolve => setTimeout(resolve, duration))
        return { exitCode: duration === downloadMs ? 0 : 1, stdout: '', stderr: '' }
      },
      verifyInstall,
    })

    vi.useFakeTimers()
    try {
      const first = installer.install(EXTERNAL_CLI_TOOLS.claude)
      await vi.advanceTimersByTimeAsync(5 * 60_000 + 1)
      expect(installer.isBusy()).toBe(true)
      await expect(installer.install(EXTERNAL_CLI_TOOLS.claude)).resolves.toMatchObject({ success: false })
      expect(verifyInstall).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(60_000)
      await expect(first).resolves.toMatchObject({ success: true, target })
      expect(installer.isBusy()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('removes the npm package on uninstall through the same silent shell', async () => {
    const npmPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\npm.cmd'
    const { installer, run } = createHarness({ npmPath })

    await expect(installer.uninstall(EXTERNAL_CLI_TOOLS.codex)).resolves.toEqual({
      success: true,
      command: `& "${npmPath}" rm -g @openai/codex`,
    })
    expect(run.mock.calls[0][0]).toBe('powershell.exe')
    expect(run.mock.calls[0][1].join(' ')).toContain('rm -g @openai/codex')
  })

  it('reports uninstall failures and refuses non-npm tools', async () => {
    const npmPath = 'C:\\Users\\test\\AppData\\Roaming\\npm\\npm.cmd'
    const { installer } = createHarness({ npmPath, exitCode: 1, stderr: 'npm ERR! not found' })

    const failed = await installer.uninstall(EXTERNAL_CLI_TOOLS.codex)
    expect(failed.success).toBe(false)
    expect(failed.error).toContain('npm ERR! not found')
  })


})

