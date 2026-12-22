import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import * as fileSystem from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { saveEditorText } from '../../src/main/lib/editor-save'
import { configurePluginFileSystem } from '../../src/main/plugins/files'
import { invalidateEditorFileCache, useEditorStore } from '../../src/renderer/src/stores/editor'
import { MAX_EDITOR_TEXT_BYTES } from '../../src/shared/editor'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); vi.unstubAllGlobals() })
async function disk() {
  const directory = await mkdtemp(join(tmpdir(), 'janusx-draft-'))
  cleanups.push(() => rm(directory, { recursive: true, force: true }))
  const path = join(directory, 'a.txt'); await writeFile(path, 'disk')
  const save = (content: string, version = hash('disk')) => saveEditorText(path, content, version, () => writeFile(path, content))
  return { path, save }
}
describe('host-reviewed document draft saves', () => {
  it('serializes competing editor saves against a baseline and advances the successful version', async () => {
    const f = await disk()
    const [first, second] = await Promise.all([f.save('first'), f.save('second')])
    expect(first).toEqual({ success: true, version: hash('first') })
    expect(second).toMatchObject({ conflict: true })
    expect(await readFile(f.path, 'utf8')).toBe('first')
    expect(await f.save('third', first.version)).toMatchObject({ success: true, version: hash('third') })
  })
  it('rejects externally changed and missing files without invoking the writer', async () => {
    const f = await disk(); const writer = vi.fn(async () => {})
    await writeFile(f.path, 'external')
    expect(await saveEditorText(f.path, 'draft', hash('disk'), writer)).toMatchObject({ conflict: true, current: { text: 'external', version: hash('external') } })
    await rm(f.path)
    expect(await saveEditorText(f.path, 'draft', hash('disk'), writer)).toMatchObject({ conflict: true })
    expect(writer).not.toHaveBeenCalled()
  })
  it('protects ordinary native file names and preserves the signature in a conflict snapshot', async () => {
    const f = await disk(), path = f.path + ' C# 100%.md'
    const before = '\uFEFFa\r\n', after = '\uFEFFb\r\n'
    await writeFile(path, before)
    const writer = vi.fn(() => writeFile(path, after))
    expect(await saveEditorText(path, after, hash(before), writer)).toEqual({ success: true, version: hash(after) })
    expect(await saveEditorText(path, 'stale', hash(before), writer)).toMatchObject({
      conflict: true, current: { text: after, version: hash(after) },
    })
    expect(writer).toHaveBeenCalledTimes(1)
  })
  it.runIf(process.platform === 'win32')('rechecks the baseline after a Windows rename lock', async () => {
    const f = await disk()
    const locked = Object.assign(new Error('rename locked'), { code: 'EPERM' })
    const transient = vi.fn(() => writeFile(f.path, 'saved')).mockRejectedValueOnce(locked)
    expect(await saveEditorText(f.path, 'saved', hash('disk'), transient)).toMatchObject({ success: true })
    const competing = vi.fn(async () => { await writeFile(f.path, 'external'); throw locked })
    expect(await saveEditorText(f.path, 'stale', hash('saved'), competing)).toMatchObject({ conflict: true })
    expect(competing).toHaveBeenCalledTimes(1)
    expect(await readFile(f.path, 'utf8')).toBe('external')
  })
  it('saves large versioned text and retains conflict protection above 1 MiB', async () => {
    const f = await disk(), original = '中文'.repeat(200_000), draft = original + '\n修改'
    await writeFile(f.path, original)
    expect(await saveEditorText(f.path, draft, hash(original), () => writeFile(f.path, draft))).toEqual({ success: true, version: hash(draft) })
    const changed = original + '\n外部修改', writer = vi.fn(async () => {})
    await writeFile(f.path, changed)
    expect(await saveEditorText(f.path, draft, hash(original), writer)).toMatchObject({ conflict: true, current: { text: changed, version: hash(changed) } })
    expect(writer).not.toHaveBeenCalled()
  })
  it('rejects a UTF-8 save above the editor ceiling without writing', async () => {
    const f = await disk(), writer = vi.fn(async () => {})
    const oversized = '汉'.repeat(Math.floor(MAX_EDITOR_TEXT_BYTES / 3) + 1)
    await expect(saveEditorText(f.path, oversized, undefined, writer)).rejects.toThrow(`File exceeds ${MAX_EDITOR_TEXT_BYTES} bytes`)
    expect(writer).not.toHaveBeenCalled()
    expect(await readFile(f.path, 'utf8')).toBe('disk')
  })
  it('checks a versioned HTML baseline larger than the ordinary text ceiling', async () => {
    const f = await disk(), path = f.path + '.htm', original = 'x'.repeat(MAX_EDITOR_TEXT_BYTES + 1)
    await writeFile(path, original)
    const draft = '<h1>Updated HTML</h1>'
    expect(await saveEditorText(path, draft, hash(original), () => writeFile(path, draft))).toEqual({ success: true, version: hash(draft) })
    expect(await readFile(path, 'utf8')).toBe(draft)
  })
  it('rejects symbolic-link metadata before writing, without requiring native link privileges', async () => {
    const f = await disk(), writer = vi.fn(async () => {})
    const lstat = vi.fn(fileSystem.lstat).mockImplementation(async (...args) => {
      const stat = await fileSystem.lstat(...args)
      if (args[0] === f.path) Object.defineProperty(stat, 'isSymbolicLink', { value: () => true })
      return stat
    })
    // Vitest collapses overloads; forwarding the options retains Node's
    // number/bigint return contract before changing only the link predicate.
    configurePluginFileSystem({ ...fileSystem, lstat: lstat as typeof fileSystem.lstat })
    try {
      expect(await saveEditorText(f.path, 'draft', hash('disk'), writer)).toMatchObject({ conflict: true })
      expect(lstat.mock.calls.some(([target]) => target === f.path)).toBe(true)
      expect(writer).not.toHaveBeenCalled()
      expect(await readFile(f.path, 'utf8')).toBe('disk')
    } finally { configurePluginFileSystem(fileSystem) }
  })
})

describe('host-owned plugin drafts', () => {
  const root = 'C:/drafts'; const id = 'c:/drafts/a.txt'
  beforeEach(async () => {
    invalidateEditorFileCache()
    useEditorStore.setState({ workspacePath: null, sessions: {}, openFiles: [], activeFileId: null, isVisible: false })
    vi.stubGlobal('window', { electron: { file: {
      read: vi.fn(async () => ({ content: 'disk' })), save: vi.fn(async () => ({ success: true, version: hash('draft') })),
    } } })
    await useEditorStore.getState().openFile('C:/drafts/a.txt', root)
  })
  const state = () => useEditorStore.getState()
  it('keeps continuous drafts with revision checks, native edits and disk-change signals', async () => {
    const first = state().accessPluginDraft(id, 'plugin/view', 'disk', hash('disk'))!
    expect(first).toMatchObject({ text: 'disk', revision: 0, dirty: false })
    const next = state().accessPluginDraft(id, 'plugin/view', 'disk', hash('disk'), { text: 'draft one', expectedRevision: 0 })!
    expect(next).toMatchObject({ text: 'draft one', revision: 1, dirty: true })
    expect(state().accessPluginDraft(id, 'plugin/view', 'disk', hash('disk'), { text: 'stale', expectedRevision: 0 })).toBeNull()
    expect(state().accessPluginDraft(id, 'other/view', 'disk', hash('disk'))).toBeNull()
    expect(state().accessPluginDraft(id, 'plugin/view', 'external', hash('external'))).toMatchObject({ text: 'draft one', externalChanged: true, version: hash('disk') })
    state().updateContent(id, 'native edit')
    expect(state().accessPluginDraft(id, 'plugin/view', 'disk', hash('disk'), { text: 'stale again', expectedRevision: 1 })).toBeNull()
    state().switchScope('C:/other'); state().switchScope(root)
    expect(state().accessPluginDraft(id, 'plugin/view', 'disk', hash('disk'))).toMatchObject({ text: 'native edit', revision: 2 })
    expect(await state().saveFile(id)).toBe(true)
    expect(state().openFiles[0]).toMatchObject({ pluginDraftSession: true, pluginDraftViewer: 'plugin/view', draftRevision: 3 })
  })
  it('rejects stale and competing buffers; transfers accepted draft and baseline across scopes and detach', async () => {
    expect(state().applyPluginDraft(id, 'stale', 'draft', hash('disk'), 'plugin/view')).toBe(false)
    expect(state().applyPluginDraft(id, 'disk', 'draft', hash('disk'), 'plugin/view')).toBe(true)
    expect(state().applyPluginDraft(id, 'disk', 'second', hash('disk'), 'plugin/view')).toBe(false)
    state().switchScope('C:/other'); state().switchScope(root)
    const session = structuredClone(state().exportSession())
    state().releaseScope(root)
    await state().acceptDelivery({ filePath: 'C:/drafts/a.txt', workspacePath: root, session })
    expect(state().openFiles[0]).toMatchObject({ content: 'draft', isDirty: true, saveVersion: hash('disk'), pluginDraftViewer: 'plugin/view' })
    expect(window.electron.file.save).not.toHaveBeenCalled()
    expect(await state().saveFile(id)).toBe(true)
    expect(window.electron.file.save).toHaveBeenCalledWith('C:/drafts/a.txt', 'draft', hash('disk'))
    expect(state().openFiles[0]).toMatchObject({ isDirty: false, saveVersion: hash('draft') })
  })
  it('keeps conflicts visible without hiding the draft behind a load error', async () => {
    state().applyPluginDraft(id, 'disk', 'draft', hash('disk'), 'plugin/view')
    vi.mocked(window.electron.file.save).mockResolvedValueOnce({ conflict: true, error: 'DOCUMENT_CONFLICT' })
    expect(await state().saveFile(id)).toBe(false)
    expect(state().openFiles[0]).toMatchObject({ content: 'draft', isDirty: true, saveConflict: true, externalChanged: true, saveVersion: hash('disk') })
    expect(state().openFiles[0].error).toBeUndefined()
  })
  it('retains edits made during save, advances their baseline and updates a background scope', async () => {
    state().applyPluginDraft(id, 'disk', 'draft', hash('disk'), 'plugin/view')
    let finish!: (value: { success: boolean; version: string }) => void
    vi.mocked(window.electron.file.save).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const saving = state().saveFile(id)
    state().updateContent(id, 'newer draft'); state().switchScope('C:/other')
    finish({ success: true, version: hash('draft') }); expect(await saving).toBe(true)
    state().switchScope(root)
    expect(state().openFiles[0]).toMatchObject({ content: 'newer draft', isDirty: true, saveVersion: hash('draft') })
  })
  it('saves only against the reviewed disk snapshot and preserves a second conflict', async () => {
    state().applyPluginDraft(id, 'disk', 'draft', hash('disk'), 'plugin/view')
    vi.mocked(window.electron.file.save).mockResolvedValueOnce({ conflict: true, current: { text: 'external', version: hash('external') } })
    await state().saveFile(id)
    expect(await state().saveReviewedConflict(id, hash('wrong'))).toBe(false)
    state().updateContent(id, 'manually merged')
    vi.mocked(window.electron.file.save).mockResolvedValueOnce({ conflict: true, current: { text: 'external again', version: hash('external again') } })
    expect(await state().saveReviewedConflict(id, hash('external'))).toBe(false)
    expect(window.electron.file.save).toHaveBeenLastCalledWith('C:/drafts/a.txt', 'manually merged', hash('external'))
    expect(state().openFiles[0]).toMatchObject({ content: 'manually merged', isDirty: true, saveConflict: true, conflictDisk: { text: 'external again' } })
    expect(await state().saveReviewedConflict(id, hash('external again'))).toBe(true)
    expect(state().openFiles[0]).toMatchObject({ isDirty: false, saveConflict: false, conflictDisk: undefined })
  })
})
