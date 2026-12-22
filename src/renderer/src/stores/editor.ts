import type { EditorDelivery, EditorSession, FileViewState } from '../../../shared/editor'
import { isTextFileView } from '../../../shared/editor'
import { create } from 'zustand'
import type { OpenFile, FileViewType } from '@/types'
import type { PluginDraft } from '@janusx/plugin-sdk'
import { getFileViewType, getFileName } from '@/lib/file-utils'
import { parseRuntimeResource } from '../../../shared/workspace-runtime'
import { useThemeStore } from './theme'

type LoadedFileSnapshot = Pick<
  OpenFile,
  'viewType' | 'content' | 'base64' | 'mimeType' | 'size' | 'mtime' | 'saveVersion' | 'utf8Bom'
>

// Evicting a cached disk snapshot never removes an open/dirty tab from openFiles.
// Estimate strings conservatively as UTF-16; this is a payload budget, not heap size.
const MAX_CACHED_BYTES = 16 * 1024 * 1024
const MAX_CACHED_FILE_BYTES = 2 * 1024 * 1024
const MAX_CACHED_FILES = 128
const loadedFileCache = new Map<string, { snapshot: LoadedFileSnapshot; bytes: number }>()
let cachedBytes = 0
const pendingFileLoads = new Map<string, Promise<LoadedFileSnapshot>>()
// One identity per live tab. It survives immutable updates and workspace
// switches, but never crosses IPC or revives history for a reopened path.
export interface DocumentSession {
  captureEditor?: (source: string) => string | undefined
  reading?: Promise<LoadedFileSnapshot>
  watching?: Promise<void>
  watchAgain?: boolean
  saving?: Promise<boolean>
  cleanText?: string
}
const documents = new WeakMap<OpenFile, DocumentSession>()
export function editorDocument(file: OpenFile): DocumentSession {
  let session = documents.get(file)
  if (!session) {
    session = {}
    documents.set(file, session)
  }
  return session
}

function patchFile(file: OpenFile, patch: Partial<OpenFile>): OpenFile {
  const next = { ...file, ...patch }
  documents.set(next, editorDocument(file))
  return next
}

function decodeText(raw: string) {
  return raw.startsWith('\uFEFF') ? { content: raw.slice(1), utf8Bom: true } : { content: raw, utf8Bom: false }
}

// weave:workbench-long-session
useThemeStore.subscribe((state, previous) => {
  if (state.preferences.memorySaver && !previous.preferences.memorySaver) {
    loadedFileCache.clear()
    cachedBytes = 0
  }
})

function removeCachedFile(id: string): LoadedFileSnapshot | undefined {
  const cached = loadedFileCache.get(id)
  if (!cached) return undefined
  cachedBytes -= cached.bytes
  loadedFileCache.delete(id)
  return cached.snapshot
}

function getCachedFile(id: string): LoadedFileSnapshot | undefined {
  const cached = loadedFileCache.get(id)
  if (!cached) return undefined
  loadedFileCache.delete(id)
  loadedFileCache.set(id, cached)
  return cached.snapshot
}

function cacheFileSnapshot(id: string, snapshot: LoadedFileSnapshot): void {
  if (useThemeStore.getState().preferences.memorySaver) return
  removeCachedFile(id)
  const bytes = 2 * (snapshot.content.length + (snapshot.base64?.length ?? 0) + id.length) + 512
  if (bytes > MAX_CACHED_FILE_BYTES) return
  loadedFileCache.set(id, { snapshot, bytes })
  cachedBytes += bytes
  while (cachedBytes > MAX_CACHED_BYTES || loadedFileCache.size > MAX_CACHED_FILES) {
    removeCachedFile(loadedFileCache.keys().next().value!)
  }
}

export function getEditorFileId(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:(?:\/|$)/i.test(normalized) || normalized.startsWith('//')
    ? normalized.toLowerCase()
    : normalized
}

function isPathInWorkspace(filePath: string, workspacePath: string): boolean {
  const normalizedFile = getEditorFileId(filePath)
  const normalizedWorkspace = getEditorFileId(workspacePath)
  return normalizedFile === normalizedWorkspace || normalizedFile.startsWith(`${normalizedWorkspace}/`)
}

// Git and plugin viewer paths use forward slashes. Never strip a matching
// substring from a sibling directory or a file outside the current worktree.
function editorPath(absolutePath: string, workspacePath: string): string {
  if (!workspacePath) return absolutePath
  const file = parseRuntimeResource(absolutePath)
  const root = parseRuntimeResource(workspacePath)
  const path = (file?.path ?? absolutePath).replaceAll('\\', '/')
  const base = (root?.path ?? workspacePath).replaceAll('\\', '/').replace(/\/+$/, '')
  if (file?.workspaceId !== root?.workspaceId || !isPathInWorkspace(path, base)) return path
  return path.slice(base.length).replace(/^\/+/, '')
}

/** 把 base 之下的绝对路径迁移到 newBase 下,保留后缀原始分隔符 */
function remapAbsolutePath(target: string, base: string, newBase: string): string {
  if (target.length === base.length) return newBase
  return `${newBase}${target.slice(base.length)}`
}

export function invalidateEditorFileCache(workspacePath?: string): void {
  if (!workspacePath) {
    loadedFileCache.clear()
    cachedBytes = 0
    pendingFileLoads.clear()
    return
  }

  for (const filePath of loadedFileCache.keys()) {
    if (isPathInWorkspace(filePath, workspacePath)) {
      removeCachedFile(filePath)
    }
  }
  for (const filePath of pendingFileLoads.keys()) {
    if (isPathInWorkspace(filePath, workspacePath)) pendingFileLoads.delete(filePath)
  }
}

function readResultError(result: unknown): string | null {
  if (result && typeof result === 'object' && 'error' in result) {
    const error = (result as { error?: unknown }).error
    return typeof error === 'string' ? error : 'Failed to load file'
  }
  return null
}

async function loadFileSnapshot(absolutePath: string, viewType: FileViewType): Promise<LoadedFileSnapshot> {
  const id = getEditorFileId(absolutePath)
  const pending = pendingFileLoads.get(id)
  if (pending) return pending

  const request = (async () => {
    if (viewType === 'image' || viewType === 'pdf') {
      // Keep PDF IPC payloads within the existing local binary reader's 16 MiB limit.
      if (viewType === 'pdf') {
        const info = await window.electron.file.stat(absolutePath)
        const error = readResultError(info)
        if (error) throw new Error(error)
        if ((info.size ?? 0) > 16 * 1024 * 1024) throw new Error('PDF preview limit: 16 MiB')
      }
      const result = await window.electron.file.readBinary(absolutePath)
      const error = readResultError(result)
      if (error) throw new Error(error)
      return {
        viewType,
        content: '',
        base64: result.base64 ?? '',
        mimeType: result.mimeType ?? 'application/octet-stream',
        size: result.size,
        mtime: result.mtime,
      }
    }

    if (viewType === 'binary' || viewType === 'stl' || viewType === 'video') {
      const result = await window.electron.file.stat(absolutePath)
      const error = readResultError(result)
      if (error) throw new Error(error)
      return {
        viewType,
        content: '',
        size: result.size,
        mtime: result.mtime,
      }
    }

    const result = await window.electron.file.read(absolutePath)
    const error = readResultError(result)
    if (error) throw new Error(error)
    return {
      viewType,
      ...decodeText(result.content ?? ''),
      saveVersion: result.version,
      size: result.size,
      mtime: result.mtime,
    }
  })()

  pendingFileLoads.set(id, request)
  try {
    const snapshot = await request
    if (pendingFileLoads.get(id) === request) cacheFileSnapshot(id, snapshot)
    return snapshot
  } finally {
    if (pendingFileLoads.get(id) === request) pendingFileLoads.delete(id)
  }
}

/** 文件树重命名后同步编辑器:迁移打开的 tab 路径并失效旧缓存 */
export function remapEditorPaths(oldAbsolutePath: string, newAbsolutePath: string, workspacePath: string): void {
  invalidateEditorFileCache(oldAbsolutePath)

  useEditorStore.setState((s) => {
    let changed = false
    const activeFile = s.openFiles.find((file) => file.id === s.activeFileId)
    const openFiles = s.openFiles.map((file) => {
      if (!isPathInWorkspace(file.absolutePath, oldAbsolutePath)) return file
      changed = true
      const absolutePath = remapAbsolutePath(file.absolutePath, oldAbsolutePath, newAbsolutePath)
      return patchFile(file, {
        id: getEditorFileId(absolutePath),
        absolutePath,
        name: getFileName(absolutePath),
        path: editorPath(absolutePath, workspacePath),
      })
    })
    if (!changed) return {}
    const activeFileId =
      activeFile && isPathInWorkspace(activeFile.absolutePath, oldAbsolutePath)
        ? getEditorFileId(remapAbsolutePath(activeFile.absolutePath, oldAbsolutePath, newAbsolutePath))
        : s.activeFileId
    return { openFiles, activeFileId }
  })
}

/** 文件树删除后同步编辑器:关闭指向已删除路径的 tab、清理缓存 */
export function closeEditorFilesUnderPath(absolutePath: string): void {
  const store = useEditorStore.getState()
  for (const file of store.openFiles) {
    if (isPathInWorkspace(file.absolutePath, absolutePath)) store.closeFile(file.id)
  }
  invalidateEditorFileCache(absolutePath)
}

interface EditorStore {
  workspacePath: string | null
  sessions: Record<string, EditorSession & { visible: boolean }>
  switchScope: (workspacePath: string | null) => void
  acceptDelivery: (payload: EditorDelivery) => Promise<void>
  releaseScope: (workspacePath: string) => void
  exportSession: () => EditorSession
  updateViewState: (id: string, state: Partial<FileViewState>, workspacePath?: string) => void

  openFiles: OpenFile[]
  activeFileId: string | null
  isVisible: boolean
  isEmbedded: boolean
  openSequence: number

  openFile: (absolutePath: string, workspacePath: string) => Promise<void>
  closeFile: (id: string) => void
  setActiveFile: (id: string) => void
  markDirty: (id: string) => void
  updateContent: (id: string, content: string) => void
  applyPluginDraft: (id: string, baseText: string, text: string, version: string, viewer: string) => boolean
  accessPluginDraft: (id: string, viewer: string, baseText: string, version: string, update?: { text: string; expectedRevision: number }) => PluginDraft | null
  saveFile: (id: string) => Promise<boolean>
  saveReviewedConflict: (id: string, version: string) => Promise<boolean>
  reviewDisk: (id: string, discard?: boolean) => Promise<void>
  reloadOpenFile: (absolutePath: string) => Promise<void>
  reloadOpenFiles: (workspacePath: string, changedFilePath?: string | null) => Promise<void>
  hasDirtyFiles: () => boolean
  closePanel: () => void
  hidePanel: () => void
  showPanel: () => void
  togglePanel: () => void
  setEmbedded: (embedded: boolean) => void
}

function allFiles(state: EditorStore) {
  return [...state.openFiles, ...Object.values(state.sessions).flatMap(session => session.files)]
}

function updateDocument(target: OpenFile, update: (file: OpenFile) => Partial<OpenFile> | undefined) {
  const document = editorDocument(target)
  useEditorStore.setState(state => {
    const matches = (file: OpenFile) => documents.get(file) === document
    const current = state.openFiles.find(matches)
    const entry = current ? undefined : Object.entries(state.sessions).find(([, session]) => session.files.some(matches))
    const file = current ?? entry?.[1].files.find(matches)
    if (!file) return state
    const patch = update(file)
    if (!patch) return state
    const replace = (item: OpenFile) => item === file ? patchFile(file, patch) : item
    if (!entry) return { openFiles: state.openFiles.map(replace) }
    const [key, session] = entry
    return { sessions: { ...state.sessions, [key]: { ...session, files: session.files.map(replace) } } }
  })
}

async function refreshDocument(file: OpenFile, mode: 'automatic' | 'review' | 'discard' = 'automatic') {
  const document = editorDocument(file)
  if (file.isDirty && mode === 'automatic' && (file.externalChanged || !file.saveVersion)) {
    if (!file.externalChanged) updateDocument(file, () => ({ externalChanged: true }))
    return
  }
  const request = loadFileSnapshot(file.absolutePath, file.viewType)
  document.reading = request
  try {
    const snapshot = await request
    if (document.reading !== request || (mode === 'automatic' && document.watchAgain)) return
    updateDocument(file, current => {
      if (current.saveVersion !== file.saveVersion) return
      // Saving may emit several watch events. A timestamp-only notification
      // must not remount an active plugin, reset its revision or replace the buffer.
      if (mode === 'automatic' && !current.error && !current.isLoading && snapshot.saveVersion
        && current.saveVersion === snapshot.saveVersion) return
      const changed = current.draftRevision !== file.draftRevision
      if (current.isDirty && (mode !== 'discard' || changed)) {
        // A batched watch event can cover unrelated files, or arrive after
        // saving and typing again. Only flag a changed baseline, and keep
        // the editor mounted until the user explicitly requests a review.
        if (mode === 'automatic') return { externalChanged: true }
        if (snapshot.saveVersion && snapshot.saveVersion !== current.saveVersion) {
          return { externalChanged: true, saveConflict: true, saveError: undefined,
            conflictDisk: { text: snapshot.content, version: snapshot.saveVersion, utf8Bom: snapshot.utf8Bom } }
        }
        return { externalChanged: false, saveConflict: false, conflictDisk: undefined }
      }
      document.cleanText = undefined
      return { ...snapshot, error: undefined, saveError: undefined, externalChanged: false, isLoading: false, isDirty: false,
        pluginDraftViewer: undefined, pluginDraftSession: undefined, saveConflict: false, conflictDisk: undefined }
    })
  } catch (error) {
    if (document.reading !== request || (mode === 'automatic' && document.watchAgain)) return
    const message = error instanceof Error ? error.message : String(error)
    updateDocument(file, current => current.isDirty
      ? { externalChanged: true, ...(mode === 'automatic' ? {} : { saveError: message }) }
      : { error: message, isLoading: false })
  } finally {
    if (document.reading === request) document.reading = undefined
  }
}

// One read plus one pending refresh per tab. Closing or switching worktrees
// while a slow disk read is in progress must not target a reopened path.
function refreshWatchedDocument(file: OpenFile): Promise<void> {
  const document = editorDocument(file)
  if (document.watching) {
    document.watchAgain = true
    return document.watching
  }
  const drain = async () => {
    try {
      let target: OpenFile | undefined = file
      while (target) {
        document.watchAgain = false
        await refreshDocument(target)
        if (!document.watchAgain) break
        target = allFiles(useEditorStore.getState()).find(item => documents.get(item) === document)
      }
    } finally {
      document.watching = undefined
    }
  }
  return document.watching = drain()
}

async function saveDocument(file?: OpenFile, reviewedVersion?: string): Promise<boolean> {
  if (!file || file.isLoading || file.error || !isTextFileView(file.viewType)) return false
  const document = editorDocument(file)
  if (document.saving) {
    if (!await document.saving) return false
    const current = allFiles(useEditorStore.getState()).find(item => documents.get(item) === document)
    return saveDocument(current, reviewedVersion)
  }
  if (reviewedVersion !== undefined && (!file.saveConflict || file.conflictDisk?.version !== reviewedVersion)) return false
  if (!file.isDirty) return true
  if (file.saveConflict && file.conflictDisk && !reviewedVersion) return false
  document.saving = writeDocument(file, reviewedVersion)
  try { return await document.saving }
  finally { document.saving = undefined }
}

async function writeDocument(file: OpenFile, reviewedVersion?: string) {
  const version = reviewedVersion ?? file.saveVersion
  const utf8Bom = reviewedVersion ? file.conflictDisk?.utf8Bom : file.utf8Bom
  const raw = utf8Bom ? '\uFEFF' + file.content : file.content
  try {
    const result = version
      ? await window.electron.file.save(file.absolutePath, raw, version)
      : await window.electron.file.save(file.absolutePath, raw)
    if (result.conflict) {
      invalidateEditorFileCache(file.absolutePath)
      const disk = result.current && decodeText(result.current.text)
      const conflictDisk = result.current && disk ? {
        text: disk.content, version: result.current.version, ...(disk.utf8Bom ? { utf8Bom: true } : {}),
      } : undefined
      updateDocument(file, () => ({ externalChanged: true, saveConflict: true, conflictDisk, saveError: undefined }))
      return false
    }
    if (!result.success) throw new Error(result.error || 'Failed to save file')
    const mtime = Date.now()
    const saveVersion = result.version ?? version
    const size = result.size
    pendingFileLoads.delete(file.id)
    editorDocument(file).reading = undefined
    cacheFileSnapshot(file.id, { viewType: file.viewType, content: file.content, size, mtime, saveVersion, utf8Bom })
    updateDocument(file, current => {
      const isDirty = current.content !== file.content
      editorDocument(current).cleanText = isDirty ? file.content : undefined
      return {
        isDirty, mtime, size, saveVersion, utf8Bom,
        pluginDraftViewer: current.pluginDraftSession ? current.pluginDraftViewer : undefined,
        draftRevision: (current.draftRevision ?? 0) + 1,
        externalChanged: false, saveConflict: false, conflictDisk: undefined, saveError: undefined,
      }
    })
    return true
  } catch (error) {
    updateDocument(file, () => ({ saveError: error instanceof Error ? error.message : String(error) }))
    return false
  }
}

export const useEditorStore = create<EditorStore>((set, get) => ({
  workspacePath: null,
  sessions: {},
  switchScope: (workspacePath) => {
    const current = get()
    if (getEditorFileId(current.workspacePath ?? '') === getEditorFileId(workspacePath ?? '')) return
    const sessions = { ...current.sessions }
    if (current.workspacePath) sessions[getEditorFileId(current.workspacePath)] = {
      files: current.openFiles, activeFileId: current.activeFileId, visible: current.isVisible,
    }
    const session = workspacePath ? sessions[getEditorFileId(workspacePath)] : undefined
    if (workspacePath) delete sessions[getEditorFileId(workspacePath)]
    set({ workspacePath, sessions, openFiles: session?.files ?? [], activeFileId: session?.activeFileId ?? null,
      isVisible: session?.visible ?? false, isEmbedded: true })
  },
  releaseScope: (workspacePath) => {
    const key = getEditorFileId(workspacePath)
    set(s => {
      const { [key]: released, ...sessions } = s.sessions
      void released
      return getEditorFileId(s.workspacePath ?? '') === key
        ? { sessions, openFiles: [], activeFileId: null, isVisible: false }
        : { sessions }
    })
  },
  exportSession: () => {
    const { openFiles: files, activeFileId } = get()
    const session: EditorSession = { files, activeFileId }
    // Transfer the active tab first. The cap applies to optional history and
    // clean snapshots only, never to the user's documents or drafts.
    let remaining = 1024 * 1024
    for (const file of [...files].sort((a, b) => Number(b.id === activeFileId) - Number(a.id === activeFileId))) {
      if (remaining <= 0) break
      const document = editorDocument(file)
      const state = document.captureEditor?.(file.content)
      if (!state || state.length > remaining) continue
      remaining -= state.length
      const cleanText = document.cleanText
      const includeClean = cleanText !== undefined && cleanText.length <= remaining
      if (includeClean) remaining -= cleanText.length
      session.editing ??= {}
      session.editing[file.id] = { state, ...(includeClean ? { cleanText } : {}) }
    }
    return session
  },
  acceptDelivery: async (payload) => {
    if (!payload.filePath || !payload.workspacePath) throw new Error('Missing editor scope')
    if (payload.session && (!payload.session.files.length || payload.session.files.some(file => file.isLoading))) throw new Error('Editor session is still loading')
    get().switchScope(payload.workspacePath)
    if (payload.session) {
      const files = payload.session.files
      for (const file of files) {
        const saved = payload.session.editing?.[file.id]
        if (!saved || typeof saved.state !== 'string') continue
        const document = editorDocument(file)
        const { content } = file
        document.captureEditor = source => source === content ? saved.state : undefined
        document.cleanText = saved.cleanText
      }
      set({ openSequence: get().openSequence + 1, openFiles: files, activeFileId: payload.session.activeFileId ?? files[0].id, isVisible: true, isEmbedded: true })
    } else {
      const id = getEditorFileId(payload.filePath)
      const opening = get().openFile(payload.filePath, payload.workspacePath)
      const target = get().openFiles.find(file => file.id === id)
      if (target) editorDocument(target)
      if (payload.location || payload.intent === 'edit-preview') get().updateViewState(id, {
        previewMode: payload.location ? 'editor' : 'split',
        ...(payload.location ? { revealPosition: payload.location } : {}),
        ...(payload.useDocumentDirectory ? { useDocumentDirectory: true } : {}),
      }, payload.workspacePath)
      await opening
      if (target && payload.isDirty && payload.content !== undefined) {
        const content = payload.content
        updateDocument(target, file => file.isDirty ? undefined : { content, isDirty: true })
      }
      set({ isEmbedded: true })
    }
  },
  updateViewState: (id, state, workspacePath) => set(s => {
    const update = (files: OpenFile[]) => files.map(file =>
      file.id === id ? patchFile(file, { viewState: { ...file.viewState, ...state } }) : file)
    // A viewer can unmount after switchScope has already parked its files in sessions.
    const key = workspacePath && getEditorFileId(workspacePath)
    if (!key || key === getEditorFileId(s.workspacePath ?? '')) {
      return s.openFiles.some(file => file.id === id) ? { openFiles: update(s.openFiles) } : s
    }
    const session = s.sessions[key]
    if (!session?.files.some(file => file.id === id)) return s
    return { sessions: { ...s.sessions, [key]: { ...session, files: update(session.files) } } }
  }),
  openFiles: [],
  activeFileId: null,
  isVisible: false,
  isEmbedded: true,
  openSequence: 0,

  openFile: async (absolutePath, workspacePath) => {
    get().switchScope(workspacePath)
    const id = getEditorFileId(absolutePath)
    const existing = get().openFiles.find(f => f.id === id)
    if (existing) {
      set({ activeFileId: id, isVisible: true, openSequence: get().openSequence + 1 })
      return
    }

    const viewType = getFileViewType(absolutePath)
    const name = getFileName(absolutePath)
    const relativePath = editorPath(absolutePath, workspacePath)
    const cached = getCachedFile(id)

    const newFile: OpenFile = {
      id, name, path: relativePath, absolutePath, viewType,
      content: cached?.content ?? '', isDirty: false, isLoading: !cached,
      base64: cached?.base64, mimeType: cached?.mimeType,
      size: cached?.size, mtime: cached?.mtime,
      saveVersion: cached?.saveVersion, utf8Bom: cached?.utf8Bom,
    }

    set(s => ({
      openSequence: s.openSequence + 1,
      openFiles: [...s.openFiles, newFile],
      activeFileId: id,
      isVisible: true,
    }))

    if (cached) return

    await refreshDocument(newFile)
  },

  closeFile: (id) => {
    pendingFileLoads.delete(id)
    set(s => {
      const filtered = s.openFiles.filter(f => f.id !== id)
      let newActive = s.activeFileId
      if (s.activeFileId === id) {
        const idx = s.openFiles.findIndex(f => f.id === id)
        newActive = filtered[Math.min(idx, filtered.length - 1)]?.id ?? null
      }
      return {
        openFiles: filtered,
        activeFileId: newActive,
        isVisible: filtered.length > 0 ? s.isVisible : false,
        isEmbedded: true,
      }
    })
  },

  setActiveFile: (id) => set({ activeFileId: id }),

  markDirty: (id) => {
    set(s => ({
      openFiles: s.openFiles.map(f => f.id === id ? patchFile(f, { isDirty: true }) : f),
    }))
  },

  updateContent: (id, content) => {
    set(s => ({
      openFiles: s.openFiles.map(file => {
        if (file.id !== id || !isTextFileView(file.viewType) || file.content === content) return file
        const document = editorDocument(file)
        if (!file.isDirty) document.cleanText = file.content
        // An older disk snapshot is no longer a safe clean state after a conflict.
        const isDirty = Boolean(file.externalChanged || file.saveConflict || document.cleanText !== content)
        if (!isDirty) document.cleanText = undefined
        return patchFile(file, { content, isDirty, draftRevision: (file.draftRevision ?? 0) + 1,
          saveError: isDirty ? file.saveError : undefined })
      }),
    }))
  },

  accessPluginDraft: (id, viewer, baseText, version, update) => {
    const file = get().openFiles.find(f => f.id === id)
    if (!file || file.isLoading || file.error || file.saveConflict) return null
    const owns = file.pluginDraftViewer === viewer && file.pluginDraftSession
    if (!owns && (file.isDirty || file.content !== baseText)) return null
    const revision = file.draftRevision ?? 0
    if (update && update.expectedRevision !== revision) return null
    const changed = update !== undefined && update.text !== file.content
    const next = { ...file, pluginDraftViewer: viewer, pluginDraftSession: true,
      saveVersion: owns ? file.saveVersion! : version, draftRevision: revision + (changed ? 1 : 0),
      content: update?.text ?? file.content, isDirty: file.isDirty || changed,
      externalChanged: owns ? file.saveVersion !== version : false }
    if (next.content.length > 1024 * 1024 || new TextEncoder().encode(next.content).byteLength > 1024 * 1024 || next.content.includes('\0')) return null
    set(s => ({ openFiles: s.openFiles.map(f => f === file ? patchFile(file, next) : f) }))
    return { text: next.content, revision: next.draftRevision, version: next.saveVersion, dirty: next.isDirty, externalChanged: next.externalChanged }
  },

  applyPluginDraft: (id, baseText, text, version, viewer) => {
    const file = get().openFiles.find(f => f.id === id)
    if (!file || file.isDirty || file.isLoading || file.error || file.content !== baseText) return false
    set(s => ({ openFiles: s.openFiles.map(f => f === file ? patchFile(f, { content: text, isDirty: true,
      saveVersion: version, pluginDraftViewer: viewer }) : f) }))
    return true
  },

  saveFile: id => saveDocument(get().openFiles.find(file => file.id === id)),
  saveReviewedConflict: (id, version) => saveDocument(get().openFiles.find(file => file.id === id), version),

  reviewDisk: async (id, discard) => {
    const file = get().openFiles.find(item => item.id === id)
    if (!file || editorDocument(file).saving) return
    invalidateEditorFileCache(file.absolutePath)
    await refreshDocument(file, discard ? 'discard' : 'review')
  },

  reloadOpenFile: async absolutePath => {
    const id = getEditorFileId(absolutePath)
    removeCachedFile(id)
    await Promise.all(allFiles(get()).filter(file => file.id === id).map(file => refreshDocument(file)))
  },

  reloadOpenFiles: async (workspacePath, changedFilePath) => {
    const changedId = changedFilePath && getEditorFileId(changedFilePath)
    const files = allFiles(get()).filter(file =>
      changedId ? file.id === changedId : isPathInWorkspace(file.absolutePath, workspacePath))
    for (const file of files) {
      // A previous read may have yielded across edits, a save or tab closure.
      const session = editorDocument(file)
      const current = allFiles(get()).find(item => documents.get(item) === session)
      if (!current) continue
      removeCachedFile(current.id)
      await refreshWatchedDocument(current)
    }
  },

  hasDirtyFiles: () => get().openFiles.some(f => f.isDirty),

  closePanel: () => {
    pendingFileLoads.clear()
    if (get().workspacePath) get().releaseScope(get().workspacePath!)
    else set({ openFiles: [], activeFileId: null, isVisible: false, isEmbedded: true })
  },
  hidePanel: () => set({ isVisible: false }),
  showPanel: () => {
    set(s => ({ isVisible: s.openFiles.length > 0, openSequence: s.openSequence + 1 }))
  },
  togglePanel: () => get().isVisible ? get().hidePanel() : get().showPanel(),
  setEmbedded: (isEmbedded) => set({ isEmbedded }),
}))
