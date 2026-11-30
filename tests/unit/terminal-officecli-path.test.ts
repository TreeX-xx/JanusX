import { delimiter } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as host from '../../src/main/platform/local-platform'
import { stopProcessTree } from '../../src/main/shutdown/process-tree'

const spawn = vi.fn((_file: string, _args: string[], _options: { env: NodeJS.ProcessEnv }) => ({
  pid: 12345,
  write: vi.fn(),
  resize: vi.fn(),
  kill: vi.fn(),
  onData: vi.fn(),
  onExit: vi.fn(),
}))

vi.mock('node-pty', () => ({ spawn }))
vi.mock('../../src/main/shutdown/process-tree', () => ({ stopProcessTree: vi.fn(async () => {}) }))

describe('TerminalManager local PTYs', () => {
  beforeEach(() => { spawn.mockClear(); vi.mocked(stopProcessTree).mockClear() })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('waits for owned runtime cleanup on shutdown and invokes it once', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    const instance = manager.create({ id: 'owned', workspaceId: 'workspace', cwd: process.cwd(), shell: 'powershell.exe' })
    let release!: () => void
    instance.disposeRuntime = vi.fn(() => new Promise<void>(resolve => { release = resolve }))
    const dispose = instance.disposeRuntime
    let finished = false
    const stopped = manager.killAll().then(() => { finished = true })
    await Promise.resolve()
    expect(finished).toBe(false)
    manager.kill('owned')
    expect(dispose).toHaveBeenCalledTimes(1)
    expect(stopProcessTree).toHaveBeenCalledOnce()
    expect(stopProcessTree).toHaveBeenCalledWith(instance.pty, { processGroup: true })
    release(); await stopped
    expect(finished).toBe(true)
    expect(manager.getInstance('owned')).toBeUndefined()
  })

  it('prepends only new PTY environments without mutating the process or existing PTYs', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    const originalProcessPath = process.env.PATH
    const config = {
      workspaceId: 'workspace',
      cwd: process.cwd(),
      shell: 'powershell.exe',
      env: { PATH: 'C:\\user-bin' },
    }

    manager.create({ ...config, id: 'existing' })
    manager.create({ ...config, id: 'new' }, 'C:\\verified-officecli')
    manager.create({ ...config, id: 'after-invalidated' })

    const firstEnv = spawn.mock.calls[0][2].env as Record<string, string>
    const secondEnv = spawn.mock.calls[1][2].env as Record<string, string>
    const thirdEnv = spawn.mock.calls[2][2].env as Record<string, string>
    expect(firstEnv.PATH).toBe('C:\\user-bin')
    expect(secondEnv.PATH).toBe(`C:\\verified-officecli${delimiter}C:\\user-bin`)
    expect(thirdEnv.PATH).toBe('C:\\user-bin')
    expect(firstEnv.PATH).toBe('C:\\user-bin')
    expect(process.env.PATH).toBe(originalProcessPath)
  })

  it('keeps an explicit private PATH ahead of an inherited Windows Path without duplicate keys', async () => {
    vi.spyOn(host, 'localPlatform').mockReturnValue('win32')
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    manager.create({ id: 'private-env', workspaceId: 'workspace', cwd: process.cwd(), shell: 'powershell.exe',
      env: { Path: 'system-node', PATH: 'private-node' } }, 'verified-office')
    const env = spawn.mock.calls[0][2].env
    expect(env.PATH).toBe('verified-office;private-node')
    expect(Object.keys(env).filter(key => key.toLowerCase() === 'path')).toEqual(['PATH'])
  })

  it('spawns agent CLI program directly without shell auto-command typing', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()

    manager.create({
      id: 'codex-1',
      workspaceId: 'workspace',
      cwd: process.cwd(),
      shell: 'powershell.exe',
      program: 'codex',
      programArgs: [],
      cols: 120,
      rows: 40,
    })

    expect(spawn).toHaveBeenCalledWith(
      'codex',
      [],
      expect.objectContaining({
        cols: 120,
        rows: 40,
      }),
    )
    const instance = manager.getInstance('codex-1')
    expect(instance?.pty.write).not.toHaveBeenCalled()
  })

  it('declares the PTY capabilities in the child without changing inherited process variables', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    const inherited = process.env.TERM
    manager.create({ id: 'term-env', workspaceId: 'workspace', cwd: process.cwd(), shell: 'powershell.exe',
      env: { TERM: 'dumb', CLAUDE_CODE_NO_FLICKER: '0' } })
    expect(spawn.mock.calls[0][2].env).toMatchObject({ TERM: 'xterm-256color', TERM_PROGRAM: 'JanusX', CLAUDE_CODE_NO_FLICKER: '0' })
    expect(process.env.TERM).toBe(inherited)
  })

  it('restores colors for shell and resolved Codex PTYs launched from a monochrome host', async () => {
    vi.stubEnv('TERM', 'dumb')
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('COLORTERM', '')
    const { localRuntimeContext } = await import('../../src/main/platform/runtime-context')
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    const context = localRuntimeContext()
    const config = { workspaceId: 'workspace', cwd: process.cwd(), shell: context.shell }
    manager.create({ ...config, id: 'shell', env: { TERM: 'dumb', NO_COLOR: '1', COLORTERM: '' } })
    manager.create({ ...config, id: 'codex', launch: {
      identity: context.identity, program: 'codex', args: [], env: context.env, source: 'codex',
    } })

    for (const [, , { env }] of spawn.mock.calls) {
      expect(env).not.toHaveProperty('NO_COLOR')
      expect(env).toMatchObject({ TERM: 'xterm-256color', TERM_PROGRAM: 'JanusX', COLORTERM: 'truecolor' })
      expect(env.FORCE_COLOR).toBe(context.env.FORCE_COLOR)
    }
    expect(context.env.NO_COLOR).toBe('1')
    expect(process.env.NO_COLOR).toBe('1')
    expect(process.env.COLORTERM).toBe('')
  })

  it('honors a color opt-out from an interactive host and preserves captured login output', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    const config = { workspaceId: 'workspace', cwd: process.cwd(), shell: 'shell' }
    vi.stubEnv('TERM', 'xterm-256color')
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('COLORTERM', '')
    manager.create({ ...config, id: 'monochrome' })
    expect(spawn.mock.calls[0][2].env).toMatchObject({ NO_COLOR: '1', COLORTERM: 'truecolor' })

    vi.stubEnv('TERM', 'dumb')
    manager.create({ ...config, id: 'login', headless: true })
    expect(spawn.mock.calls[1][2].env).toMatchObject({ NO_COLOR: '1', COLORTERM: '' })

    vi.stubEnv('NO_COLOR', undefined)
    manager.create({ ...config, id: 'explicit', env: { NO_COLOR: '1' } })
    expect(spawn.mock.calls[2][2].env.NO_COLOR).toBe('1')
  })

  it('rejects invalid geometry, clamps extreme resize, and isolates native resize failures', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    manager.create({
      id: 'safe-resize', workspaceId: 'workspace', cwd: process.cwd(), shell: 'powershell.exe',
    })
    const resize = manager.getInstance('safe-resize')!.pty.resize as ReturnType<typeof vi.fn>

    manager.resize('safe-resize', Number.NaN, 40)
    expect(resize).not.toHaveBeenCalled()
    manager.resize('safe-resize', 100_000, 100_000)
    expect(resize).toHaveBeenLastCalledWith(1_000, 1_000)
    resize.mockImplementationOnce(() => { throw new Error('native resize failed') })
    expect(() => manager.resize('safe-resize', 120, 40)).not.toThrow()
  })

  it('isolates native PTY write failures', async () => {
    const { TerminalManager } = await import('../../src/main/terminal/manager')
    const manager = new TerminalManager()
    manager.create({
      id: 'safe-write', workspaceId: 'workspace', cwd: process.cwd(), shell: 'powershell.exe',
    })
    const write = manager.getInstance('safe-write')!.pty.write as ReturnType<typeof vi.fn>
    write.mockImplementationOnce(() => { throw new Error('native write failed') })
    expect(() => manager.write('safe-write', 'input')).not.toThrow()
  })
})
