import { classifyFile } from './file-classification'
import type { FileViewType } from './file-classification'

export type { FileViewType } from './file-classification'
export { getExtension, getFileName } from './file-classification'

export function getFileViewType(filePath: string): FileViewType {
  return classifyFile(filePath).viewerType ?? 'binary'
}

export function getMonacoLanguage(filePath: string): string {
  return classifyFile(filePath).monacoLanguage ?? 'plaintext'
}

/** Reading an HTML artifact opens the native browser. Explicit editor commands keep their target. */
export function openFileForReading(filePath: string, workspacePath?: string) {
  return window.electron.window.openEditor(getFileViewType(filePath) === 'html'
    ? { filePath, workspacePath, intent: 'read' } : { filePath, workspacePath })
}
