// weave:workbench-files-windows
/** Full-file ceilings, measured in UTF-8 bytes rather than JavaScript characters. */
export const MAX_EDITOR_TEXT_BYTES = 32 * 1024 * 1024
export const MAX_HTML_PREVIEW_BYTES = 64 * 1024 * 1024

export function editorTextByteLimit(filePath: string): number {
  return /\.html?$/i.test(filePath) ? MAX_HTML_PREVIEW_BYTES : MAX_EDITOR_TEXT_BYTES
}

export type FileViewType = 'code' | 'markdown' | 'html' | 'image' | 'pdf' | 'stl' | 'video' | 'binary'

export function isTextFileView(viewType: FileViewType): boolean {
  return viewType === 'code' || viewType === 'markdown' || viewType === 'html'
}
export interface FileViewState {
  videoTime?: number
  pdfPage?: number
  pdfScale?: string
  /** Qualified plugin viewer ID, or builtin; independent of the default preference. */
  viewerId?: string
  previewMode?: 'editor' | 'split' | 'preview'
  useDocumentDirectory?: boolean
  viewport?: string
  zoom?: string
  previewScrollTop?: number
  scrollTop?: number
  scrollLeft?: number
  cursor?: { lineNumber: number; column: number }
  /** One-shot jump from an output link, independent of the saved cursor. */
  revealPosition?: FileViewState['cursor']
}
export interface OpenFile {
  id: string
  name: string
  path: string
  absolutePath: string
  viewType: FileViewType
  content: string
  base64?: string
  mimeType?: string
  size?: number
  mtime?: number
  isDirty: boolean
  isLoading: boolean
  error?: string
  externalChanged?: boolean
  /** Hash of the exact disk bytes, including an optional UTF-8 signature. */
  saveVersion?: string
  utf8Bom?: boolean
  saveError?: string
  saveConflict?: boolean
  conflictDisk?: { text: string; version: string; utf8Bom?: boolean }
  pluginDraftViewer?: string
  pluginDraftSession?: boolean
  draftRevision?: number
  viewState?: FileViewState
}
export interface EditorSession {
  files: OpenFile[]
  activeFileId: string | null
  /** Optional transient handoff data. Never store this in preferences or recent files. */
  editing?: Record<string, { state: string; cleanText?: string }>
}
export interface EditorOpenRequest {
  location?: FileViewState['cursor']
  intent?: 'read' | 'edit-preview'
  useDocumentDirectory?: boolean
  filePath?: string
  workspacePath?: string
  /** Explicit whole-session detach. Ordinary opens follow the existing host. */
  floating?: boolean
  session?: EditorSession
  content?: string
  isDirty?: boolean
}
export interface EditorDelivery extends EditorOpenRequest { requestId?: string }
export interface EditorOpenResult { success?: boolean; error?: string }
