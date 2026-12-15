import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HARNESS_COMMAND_CHANNELS } from '../../src/shared/ipc/harness'

const mocks = vi.hoisted(() => ({
  resolveRoot: vi.fn(),
  previewUndo: vi.fn(),
  applyUndo: vi.fn(),
  previewShareImport: vi.fn(),
  applyShareImport: vi.fn(),
  getTaskRunState: vi.fn(),
  readTaskTranscript: vi.fn(),
  readTaskThread: vi.fn(),
  readTaskHandoff: vi.fn(),
}))

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()

vi.mock('electron', () => ({
  app: { getPath: () => `${process.env.TEMP ?? process.cwd()}\\janusx-harness-run-${process.pid}` },
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) => {
      handlers.set(channel, fn)
    },
  },
}))

vi.mock('../../src/main/harness/service', () => ({
  harnessNoteService: {
    resolveRoot: mocks.resolveRoot,
    onChange: vi.fn(),
    previewShareImport: mocks.previewShareImport,
    applyShareImport: mocks.applyShareImport,
  },
}))


vi.mock('../../src/main/harness/execution-adapter', () => ({
  getTaskRunState: mocks.getTaskRunState, readTaskThread: mocks.readTaskThread, readTaskHandoff: mocks.readTaskHandoff,
}))
vi.mock('../../src/main/harness/task-transcript', () => ({ readTaskTranscript: mocks.readTaskTranscript }))
vi.mock('../../src/main/harness/undo', () => ({
  previewUndo: mocks.previewUndo,
  applyUndo: mocks.applyUndo,
}))

async function handler(channel: string): Promise<(...args: unknown[]) => Promise<unknown>> {
  if (handlers.size === 0) {
    const { registerHarnessHandlers } = await import('../../src/main/ipc/harness-handlers')
    registerHarnessHandlers(() => null)
  }
  const fn = handlers.get(channel)
  if (!fn) throw new Error(`missing handler ${channel}`)
  return fn
}

const ROOT = 'C:\\checkout'
describe('document and task history IPC', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.resolveRoot.mockResolvedValue({ ok: true, root: ROOT, diagnostics: [] })
  })

  it('resolves the checkout before reading run history', async () => {
    mocks.resolveRoot.mockResolvedValueOnce({ ok: false, diagnostics: [{ code: 'NOT_FOUND', message: 'missing root' }] })
    const status = await handler(HARNESS_COMMAND_CHANNELS.runStatus)
    await expect(status({}, 'elsewhere', 'old-run')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(mocks.getTaskRunState).not.toHaveBeenCalled()
  })

  it('reads stored transcripts and propagates recovery errors', async () => {
    const read = await handler(HARNESS_COMMAND_CHANNELS.runTranscript)
    const transcript = { runId: 'old-run', active: false, turns: [] }
    mocks.readTaskTranscript.mockResolvedValueOnce(transcript)
    await expect(read({}, ROOT, 'old-run')).resolves.toEqual(transcript)
    mocks.readTaskTranscript.mockRejectedValueOnce({ code: 'RECOVERY_REQUIRED', message: 'invalid history' })
    await expect(read({}, ROOT, 'old-run')).rejects.toThrow('RECOVERY_REQUIRED: invalid history')
  })

  it('previews share imports without prose and applies them through', async () => {
    mocks.resolveRoot.mockResolvedValue({ ok: true, root: ROOT, diagnostics: [] })
    const preview = await handler(HARNESS_COMMAND_CHANNELS.shareImportPreview)
    mocks.previewShareImport.mockResolvedValueOnce({
      notes: [
        { kind: 'create', id: 'n1', uri: 'note://r/n1', relPath: '.agents/notes/a.md', afterMarkdown: '# T' },
        { kind: 'invalid', id: 'n2', reason: 'bad prose' },
      ],
      receipts: [{ id: 'rc1', action: 'write' }],
    })
    await expect(preview({}, ROOT, { snapshot: true })).resolves.toEqual({
      notes: [{ id: 'n1', action: 'create' }, { id: 'n2', action: 'invalid', reason: 'bad prose' }],
      receipts: [{ id: 'rc1', action: 'write' }],
    })
    const apply = await handler(HARNESS_COMMAND_CHANNELS.shareImportApply)
    mocks.applyShareImport.mockResolvedValueOnce({
      notes: [{ id: 'n1', action: 'applied' }],
      receipts: [{ id: 'rc1', action: 'applied' }],
    })
    await expect(apply({}, ROOT, { snapshot: true })).resolves.toEqual({
      notes: [{ id: 'n1', action: 'applied' }],
      receipts: [{ id: 'rc1', action: 'applied' }],
    })
  })

  it('redirects legacy conversion to the installed plugin before reading data', async () => {
    for (const channel of [HARNESS_COMMAND_CHANNELS.migratePreview, HARNESS_COMMAND_CHANNELS.migrateApply]) {
      const call = await handler(channel)
      await expect(call({}, ROOT, 'bp-1')).rejects.toThrow('BLUEPRINT_PLUGIN_REQUIRED')
    }
  })

  it('previews managed writes and applies undo as a new write', async () => {
    const preview = await handler(HARNESS_COMMAND_CHANNELS.undoPreview)
    mocks.previewUndo.mockResolvedValueOnce({ preview: { txId: 'tx-1', reversible: true, files: [] }, errors: [] })
    await expect(preview({}, ROOT)).resolves.toMatchObject({ txId: 'tx-1', reversible: true })
    mocks.previewUndo.mockResolvedValueOnce({ preview: null, errors: [{ code: 'NOT_FOUND', message: 'empty' }] })
    await expect(preview({}, ROOT)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const apply = await handler(HARNESS_COMMAND_CHANNELS.undoApply)
    mocks.applyUndo.mockResolvedValueOnce({ txId: 'tx-2', reverted: ['a.md'], errors: [] })
    await expect(apply({}, ROOT)).resolves.toEqual({ txId: 'tx-2', reverted: ['a.md'] })
    mocks.applyUndo.mockResolvedValueOnce({ txId: '', reverted: [], errors: [{ code: 'CONFLICT', message: 'moved' }] })
    await expect(apply({}, ROOT, 'tx-1')).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})
