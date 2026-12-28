import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  closeEditorFilesUnderPath, getEditorFileId, invalidateEditorFileCache,
  remapEditorPaths, useEditorStore,
} from '../../src/renderer/src/stores/editor'
import { useThemeStore } from '../../src/renderer/src/stores/theme'

const workspace = 'C:/workspace'
const editor = () => useEditorStore.getState()
const file = () => editor().openFiles[0]
const path = (id: string) => `${workspace}/${id}.ts`
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(complete => { resolve = complete })
  return { promise, resolve }
}

describe('bounded editor disk snapshot cache', () => {
  beforeEach(() => {
    invalidateEditorFileCache()
    useEditorStore.setState({ workspacePath: null, sessions: {}, openFiles: [], activeFileId: null, isVisible: false })
    vi.stubGlobal('window', { electron: { file: {
      stat: vi.fn(async () => ({ size: 96 * 1024 * 1024, mtime: 1 })),
      read: vi.fn(async (path: string) => ({ content: `disk:${path}`, mtime: 1 })),
      readBinary: vi.fn(async () => ({ base64: 'image', mimeType: 'image/png', mtime: 1 })),
      save: vi.fn(async () => ({ success: true })),
    } } })
  })
  const setMemorySaver = (memorySaver: boolean) => useThemeStore.setState(s => ({ preferences: { ...s.preferences, memorySaver } }))
  afterEach(() => { setMemorySaver(false); vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('clears dirty state on undo to the last persisted contents and tracks edits during save', async () => {
    await editor().openFile(path('undo'), workspace)
    const { content, id } = file()
    editor().updateContent(id, 'draft')
    editor().updateContent(id, content)
    expect(file().isDirty).toBe(false)
    editor().updateContent(id, 'saved')
    const write = deferred<{ success: true; version: string }>()
    vi.mocked(window.electron.file.save).mockReturnValueOnce(write.promise)
    const saving = editor().saveFile(id)
    editor().updateContent(id, 'saved + changes')
    write.resolve({ success: true, version: 'new' })
    expect(await saving).toBe(true)
    expect(file().isDirty).toBe(true)
    editor().updateContent(id, 'saved')
    expect(file().isDirty).toBe(false)
  })

  it('does not discard plugin ownership on duplicate watch events after a save', async () => {
    const name = path('plugin-host')
    vi.mocked(window.electron.file.read).mockResolvedValueOnce({ content: 'base', version: 'old', mtime: 1 })
      .mockResolvedValueOnce({ content: 'saved', version: 'next', mtime: 123 })
    vi.mocked(window.electron.file.save).mockResolvedValueOnce({ success: true, version: 'next' })
    await editor().openFile(name, workspace)
    const draft = editor().accessPluginDraft(file().id, 'viewer', 'base', 'old', { text: 'saved', expectedRevision: 0 })
    expect(draft?.dirty).toBe(true)
    expect(await editor().saveFile(file().id)).toBe(true)
    const saved = file()
    await editor().reloadOpenFile(name)
    expect(file()).toBe(saved)
    expect(file()).toMatchObject({ pluginDraftSession: true, pluginDraftViewer: 'viewer', isDirty: false })
  })

  it('keeps nested Windows Git paths relative across terminal, tree and rename spellings', async () => {
    const root = 'F:\\Tree Workspace\\Project\\'
    const source = 'f:/tree workspace/project/src/Worker.ts'
    await editor().openFile(source, root)
    expect(file()).toMatchObject({ path: 'src/Worker.ts', absolutePath: source })
    await editor().openFile(root + 'src\\Worker.ts', root)
    expect(editor().openFiles).toHaveLength(1)
    remapEditorPaths(root + 'src', root + 'lib', root)
    expect(file().path).toBe('lib/Worker.ts')
    await editor().openFile('F:/Tree Workspace/Project2/src/Worker.ts', root)
    expect(editor().openFiles.at(-1)?.path).toBe('F:/Tree Workspace/Project2/src/Worker.ts')
    await editor().openFile('F:/Root/example.txt', 'F:\\')
    expect(file().path).toBe('Root/example.txt')
  })

  it('keeps a version-matched draft clean of warnings during an unrelated batched refresh', async () => {
    const name = path('draft')
    const read = vi.mocked(window.electron.file.read)
    read.mockResolvedValue({ content: 'base', version: 'one' })
    await editor().openFile(name, workspace)
    const id = file().id
    editor().updateContent(id, 'draft')
    const draft = file()
    await editor().reloadOpenFiles(workspace, null)
    expect(file()).toBe(draft)
    expect(file().externalChanged).toBeFalsy()
    editor().updateContent(id, 'base')
    expect(file().isDirty).toBe(false)

    editor().updateContent(id, 'second draft')
    read.mockResolvedValue({ content: 'new disk', version: 'two' })
    await editor().reloadOpenFiles(workspace, null)
    expect(file()).toMatchObject({ content: 'second draft', externalChanged: true, isDirty: true, saveConflict: false })
    await editor().reviewDisk(id)
    expect(file()).toMatchObject({ saveConflict: true, conflictDisk: { text: 'new disk', version: 'two' } })
  })

  it('coalesces a watch burst without applying an intermediate read or losing a parked worktree', async () => {
    const name = path('slow-disk')
    const pending = deferred<{ content: string; version: string }>()
    const read = vi.mocked(window.electron.file.read)
    read.mockResolvedValueOnce({ content: 'base', version: 'one' })
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ content: 'latest', version: 'three' })
    await editor().openFile(name, workspace)
    const observe = () => {
      invalidateEditorFileCache(name)
      return editor().reloadOpenFiles(workspace, name)
    }
    const seen: string[] = []
    const unsubscribe = useEditorStore.subscribe(state => {
      const shown = state.openFiles[0] ?? state.sessions[getEditorFileId(workspace)]?.files[0]
      if (shown) seen.push(shown.content)
    })
    try {
      const all = Array.from({ length: 100 }, observe)
      expect(read).toHaveBeenCalledTimes(2)
      editor().switchScope('C:/another')
      pending.resolve({ content: 'stale', version: 'two' })
      await Promise.all(all)
      expect(read).toHaveBeenCalledTimes(3)
      expect(editor().openFiles).toHaveLength(0)
      editor().switchScope(workspace)
      expect(file()).toMatchObject({ content: 'latest', saveVersion: 'three' })
      expect(seen).not.toContain('stale')
    } finally {
      unsubscribe()
    }
  })

  it('drops a queued watch read for a closed tab without targeting its replacement', async () => {
    const name = path('reopen')
    const pending = deferred<{ content: string }>()
    const read = vi.mocked(window.electron.file.read)
    read.mockResolvedValueOnce({ content: 'base' }).mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({ content: 'reopened' })
    await editor().openFile(name, workspace)
    const reading = editor().reloadOpenFiles(workspace, name)
    const queued = editor().reloadOpenFiles(workspace, name)
    editor().closeFile(file().id)
    await editor().openFile(name, workspace)
    pending.resolve({ content: 'stale' })
    await Promise.all([reading, queued])
    expect(read).toHaveBeenCalledTimes(3)
    expect(file().content).toBe('reopened')
  })

  it('routes a line jump to the original tab without switching back after a slow read', async () => {
    const read = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(read.promise)
    const location = { lineNumber: 12, column: 3 }
    const pending = editor().acceptDelivery({ workspacePath: workspace, filePath: path('jump'), location })
    expect(file().viewState?.revealPosition).toEqual(location)
    editor().switchScope('C:/elsewhere')
    read.resolve({ content: 'read later' })
    await pending
    expect(editor().openFiles).toEqual([])
    editor().switchScope(workspace)
    expect(file()).toMatchObject({ content: 'read later', isLoading: false, viewState: { revealPosition: location } })
  })

  it.each(['WEBM', 'MP4', 'MOV', 'MKV', 'AVI', 'M4V'])('opens %s using metadata only and keeps the player read-only', async extension => {
    const clip = `${workspace}/clip.${extension}`
    await editor().openFile(clip, workspace)
    expect(file()).toMatchObject({ viewType: 'video', size: 96 * 1024 * 1024, content: '', isDirty: false })
    expect(window.electron.file.stat).toHaveBeenCalledWith(clip)
    expect(window.electron.file.read).not.toHaveBeenCalled()
    expect(window.electron.file.readBinary).not.toHaveBeenCalled()
    expect(await editor().saveFile(file().id)).toBe(false)
    expect(window.electron.file.save).not.toHaveBeenCalled()
  })

  it('drops only disk snapshots when enabled, including late reads, and resumes caching when disabled', async () => {
    const cached = path('cached'), draft = path('draft'), pending = path('pending')
    await editor().openFile(cached, workspace)
    editor().closeFile(getEditorFileId(cached))
    await editor().openFile(draft, workspace)
    editor().updateContent(getEditorFileId(draft), 'unsaved')
    const read = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(read.promise)
    const opening = editor().openFile(pending, workspace)
    setMemorySaver(true)
    read.resolve({ content: 'in flight' })
    await opening
    expect(editor().openFiles).toEqual(expect.arrayContaining([
      expect.objectContaining({ content: 'unsaved', isDirty: true }),
      expect.objectContaining({ content: 'in flight', isLoading: false }),
    ]))
    editor().closeFile(getEditorFileId(pending))
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'updated on disk' })
    await editor().openFile(cached, workspace)
    expect(editor().openFiles.at(-1)?.content).toBe('updated on disk')
    editor().closeFile(getEditorFileId(cached))
    setMemorySaver(false)
    await editor().openFile(pending, workspace)
    expect(editor().openFiles.at(-1)?.content).toBe('updated on disk')
    editor().closeFile(getEditorFileId(pending))
    await editor().openFile(pending, workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(5)
  })

  it('keeps a remote read version through close/reopen and sends it on save', async () => {
    const root = 'janusx-workspace://remote/project'
    const remote = root + '/%E4%BD%A0%E5%A5%BD.ts'
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'before', version: 'a'.repeat(64) })
    await editor().openFile(remote, root)
    expect(file()).toMatchObject({ name: '你好.ts', path: '你好.ts' })
    editor().closeFile(file().id)
    await editor().openFile(remote, root)
    editor().updateContent(file().id, 'after')
    await editor().saveFile(file().id)
    expect(window.electron.file.save).toHaveBeenCalledWith(remote, 'after', 'a'.repeat(64))
  })

  it('keeps a local BOM and the latest baseline through reload, save, close and reopen', async () => {
    const name = path('bom')
    vi.mocked(window.electron.file.read).mockResolvedValueOnce({ content: 'first', version: 'a' })
      .mockResolvedValueOnce({ content: '\uFEFFsecond\r\n', version: 'b' })
    await editor().openFile(name, workspace)
    const id = file().id
    await editor().reloadOpenFile(name)
    expect(file()).toMatchObject({ content: 'second\r\n', saveVersion: 'b', utf8Bom: true })
    vi.mocked(window.electron.file.save).mockResolvedValueOnce({ success: true, version: 'c', size: 10 })
    editor().updateContent(id, 'third\r\n')
    await editor().saveFile(id)
    expect(window.electron.file.save).toHaveBeenCalledWith(name, '\uFEFFthird\r\n', 'b')
    editor().closeFile(id)
    await editor().openFile(name, workspace)
    expect(file()).toMatchObject({ content: 'third\r\n', utf8Bom: true, size: 10, saveVersion: 'c' })
    editor().updateContent(id, 'fourth')
    await editor().saveFile(id)
    expect(window.electron.file.save).toHaveBeenLastCalledWith(name, '\uFEFFfourth', 'c')
  })

  it('does not replace a draft before review, even if the reviewed save fails and Ctrl+S is retried', async () => {
    const name = path('conflict')
    vi.mocked(window.electron.file.read).mockResolvedValueOnce({ content: 'one', version: 'v1' })
    await editor().openFile(name, workspace)
    const id = file().id
    editor().updateContent(id, 'mine')
    await editor().reloadOpenFile(name)
    const save = vi.mocked(window.electron.file.save)
    save.mockResolvedValueOnce({ conflict: true, current: { text: '\uFEFFtwo', version: 'v2' } })
    expect(await editor().saveFile(id)).toBe(false)
    expect(file()).toMatchObject({ content: 'mine', saveVersion: 'v1', conflictDisk: { text: 'two', version: 'v2' } })
    save.mockResolvedValueOnce({ error: 'Full' })
    expect(await editor().saveReviewedConflict(id, 'v2')).toBe(false)
    expect(save).toHaveBeenLastCalledWith(name, '\uFEFFmine', 'v2')
    expect(file()).toMatchObject({ saveError: 'Full', saveVersion: 'v1', isDirty: true })
    expect(await editor().saveFile(id)).toBe(false)
    expect(save).toHaveBeenCalledTimes(2)
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'three', version: 'v3' })
    await editor().reviewDisk(id)
    expect(file()).toMatchObject({ content: 'mine', conflictDisk: { text: 'three', version: 'v3' } })
    await editor().reviewDisk(id, true)
    expect(file()).toMatchObject({ isDirty: false, content: 'three', saveVersion: 'v3', saveConflict: false })
  })

  it('allows cursor updates during reads and never applies a stale response to another tab for the same path', async () => {
    const name = path('reopened')
    const read = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(read.promise)
    const opening = editor().openFile(name, workspace)
    const id = file().id
    editor().updateViewState(id, { scrollTop: 40 })
    expect(await editor().saveFile(id)).toBe(false)
    expect(window.electron.file.save).not.toHaveBeenCalled()
    read.resolve({ content: 'original' })
    await opening
    expect(file()).toMatchObject({ isLoading: false, content: 'original', viewState: { scrollTop: 40 } })
    editor().updateContent(id, 'first')
    const save = deferred<{ success: boolean; version: string }>()
    vi.mocked(window.electron.file.save).mockReturnValueOnce(save.promise)
    const saving = editor().saveFile(id)
    editor().closeFile(id)
    await editor().openFile(name, workspace)
    editor().updateContent(id, 'second')
    save.resolve({ success: true, version: 'v1' })
    await saving
    expect(file()).toMatchObject({ content: 'second', isDirty: true, saveVersion: undefined })
  })

  it('reuses a small clean closed file and the newly saved content', async () => {
    await editor().openFile(path('small'), workspace)
    const id = file().id
    editor().closeFile(id)
    await editor().openFile(path('small'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(1)
    editor().updateContent(id, 'saved edit')
    expect(await editor().saveFile(id)).toBe(true)
    editor().closePanel()
    await editor().openFile(path('small'), workspace)
    expect(file()).toMatchObject({ content: 'saved edit', isDirty: false })
    expect(window.electron.file.read).toHaveBeenCalledTimes(1)
  })

  it('evicts least recently used payloads under the total budget and retains recent files', async () => {
    vi.mocked(window.electron.file.read).mockImplementation(async p => ({ content: p + 'x'.repeat(600_000) }))
    for (let index = 0; index < 20; index++) {
      await editor().openFile(path(String(index)), workspace)
      editor().closeFile(file().id)
    }
    await editor().openFile(path('19'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(20)
    editor().closeFile(file().id)
    await editor().openFile(path('0'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(21)
    expect(file().content).toBe(path('0') + 'x'.repeat(600_000))
  })

  it('bounds metadata for many tiny closed files', async () => {
    for (let index = 0; index < 140; index++) {
      await editor().openFile(path(String(index)), workspace)
      editor().closeFile(file().id)
    }
    await editor().openFile(path('139'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(140)
    await editor().openFile(path('0'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(141)
  })

  it('refreshes recency on cache hits so a frequently reopened file survives eviction', async () => {
    vi.mocked(window.electron.file.read).mockImplementation(async p => ({ content: p + 'x'.repeat(600_000) }))
    for (let index = 0; index < 20; index++) {
      await editor().openFile(path(String(index)), workspace)
      editor().closePanel()
      await editor().openFile(path('0'), workspace)
      editor().closePanel()
    }
    expect(window.electron.file.read).toHaveBeenCalledTimes(20)
  })

  it.each(['large.ts', 'large.png'])('does not retain oversized closed payloads: %s', async name => {
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'x'.repeat(1_100_000) })
    vi.mocked(window.electron.file.readBinary).mockResolvedValue({ base64: 'a'.repeat(1_100_000), mimeType: 'image/png' })
    await editor().openFile(`${workspace}/${name}`, workspace)
    expect((file().content || file().base64)!.length).toBe(1_100_000)
    editor().closeFile(file().id)
    await editor().openFile(`${workspace}/${name}`, workspace)
    expect(name.endsWith('png') ? window.electron.file.readBinary : window.electron.file.read).toHaveBeenCalledTimes(2)
  })

  it('keeps open unsaved content intact under eviction pressure and never caches discarded drafts', async () => {
    await editor().openFile(path('draft'), workspace)
    const id = file().id
    editor().updateContent(id, 'unsaved draft')
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'x'.repeat(600_000) })
    for (let index = 0; index < 20; index++) {
      await editor().openFile(path(String(index)), workspace)
      editor().closeFile(getEditorFileId(path(String(index))))
    }
    expect(file()).toMatchObject({ id, content: 'unsaved draft', isDirty: true })
    // UI confirmation owns the user's discard choice; closeFile must not cache it.
    editor().closeFile(id)
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'disk version' })
    await editor().openFile(path('draft'), workspace)
    expect(file()).toMatchObject({ content: 'disk version', isDirty: false })
  })

  it('respects workspace invalidation without evicting unrelated workspaces', async () => {
    await editor().openFile(path('a'), workspace)
    editor().closePanel()
    await editor().openFile('D:/other/b.ts', 'D:/other')
    editor().closePanel()
    invalidateEditorFileCache(workspace)
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'changed on disk' })
    await editor().openFile('D:/other/b.ts', 'D:/other')
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
    await editor().openFile(path('a'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(3)
    expect(editor().openFiles[0].content).toBe('changed on disk')
  })

  it('invalidates deleted and renamed paths, including clean tabs cached by close', async () => {
    await editor().openFile(path('deleted'), workspace)
    closeEditorFilesUnderPath(path('deleted'))
    await editor().openFile(path('deleted'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
    editor().closePanel()
    remapEditorPaths(path('deleted'), path('renamed'), workspace)
    await editor().openFile(path('renamed'), workspace)
    expect(file().content).toBe(`disk:${path('renamed')}`)
    expect(window.electron.file.read).toHaveBeenCalledTimes(3)
    editor().closePanel()
    await editor().openFile(path('deleted'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(4)
  })

  it('does not cache an in-flight load after its tab is closed', async () => {
    const read = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(read.promise)
    const opening = editor().openFile(path('loading'), workspace)
    editor().closePanel()
    read.resolve({ content: 'old read' })
    await opening
    expect(editor().openFiles).toHaveLength(0)
    await editor().openFile(path('loading'), workspace)
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
    expect(file().content).toBe(`disk:${path('loading')}`)
  })

  it('does not let an invalidated request remove or overwrite a newer load', async () => {
    const first = deferred<{ content: string }>()
    const second = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const opening = editor().openFile(path('race'), workspace)
    invalidateEditorFileCache(workspace)
    const reloading = editor().reloadOpenFile(path('race'))
    first.resolve({ content: 'stale' })
    await opening
    expect(file().isLoading).toBe(true)
    const anotherReload = editor().reloadOpenFile(path('race'))
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
    second.resolve({ content: 'latest' })
    await Promise.all([reloading, anotherReload])
    expect(file()).toMatchObject({ content: 'latest', isLoading: false })
  })

  it('preserves edits made during a reload and keeps the saved disk version after closing during save', async () => {
    await editor().openFile(path('editing'), workspace)
    const id = file().id
    const read = deferred<{ content: string }>()
    vi.mocked(window.electron.file.read).mockReturnValueOnce(read.promise)
    const reloading = editor().reloadOpenFile(path('editing'))
    editor().updateContent(id, 'draft during reload')
    read.resolve({ content: 'external disk' })
    await reloading
    expect(file()).toMatchObject({ content: 'draft during reload', isDirty: true })
    const save = deferred<{ success: boolean }>()
    vi.mocked(window.electron.file.save).mockReturnValueOnce(save.promise)
    const saving = editor().saveFile(id)
    editor().closePanel()
    save.resolve({ success: true })
    expect(await saving).toBe(true)
    await editor().openFile(path('editing'), workspace)
    expect(file()).toMatchObject({ content: 'draft during reload', isDirty: false })
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
  })

  it('does not repopulate an invalidated cache merely by closing the tab', async () => {
    await editor().openFile(path('external'), workspace)
    invalidateEditorFileCache(workspace)
    editor().closePanel()
    vi.mocked(window.electron.file.read).mockResolvedValue({ content: 'new disk content' })
    await editor().openFile(path('external'), workspace)
    expect(file().content).toBe('new disk content')
    expect(window.electron.file.read).toHaveBeenCalledTimes(2)
  })

  it('does not cache read failures or let an old read failure replace a successful reload', async () => {
    let reject!: (error: Error) => void
    vi.mocked(window.electron.file.read).mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail }))
    const opening = editor().openFile(path('failure'), workspace)
    invalidateEditorFileCache(workspace)
    await editor().reloadOpenFile(path('failure'))
    reject(new Error('old read failed'))
    await opening
    expect(file()).toMatchObject({ content: `disk:${path('failure')}`, isLoading: false })
    expect(file().error).toBeUndefined()
  })
})
