import type { EditorOpenRequest } from '../../../shared/editor'
import { classifyFile } from './file-classification'
import type { FileViewType } from './file-classification'

export type { FileViewType } from './file-classification'
export { getExtension, getFileName } from './file-classification'

export function getFileViewType(filePath: string): FileViewType {
  return classifyFile(filePath).viewerType ?? 'binary'
}

export function getEditorLanguage(filePath: string): string {
  return classifyFile(filePath).editorLanguage ?? 'plaintext'
}

/** Reading an HTML artifact opens the native browser. Explicit editor commands keep their target. */
export function openFileForReading(filePath: string, workspacePath?: string, location?: EditorOpenRequest['location']) {
  if (location) return window.electron.window.openEditor({ filePath, workspacePath, location })
  return window.electron.window.openEditor(getFileViewType(filePath) === 'html'
    ? { filePath, workspacePath, intent: 'read' } : { filePath, workspacePath })
}
