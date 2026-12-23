import { useThemeStore } from '@/stores/theme'
import { classifyFile } from './file-classification'
import { editorSurface, fileWindow } from './editor-loader'

/** Shell preloading is cheap. Parsers, diff and editing are for code opens only. */
export function warmupFileWindow() {
  if (useThemeStore.getState().preferences.memorySaver) return
  return fileWindow.preload().catch(error => console.debug('File window warmup failed', error))
}

export function warmupEditorRuntime(path: string) {
  if (useThemeStore.getState().preferences.memorySaver) return
  const type = classifyFile(path).viewerType
  if (type === 'html') return
  void warmupFileWindow()
  if (type === 'code') return editorSurface.preload().catch(error => console.debug('Editor warmup failed', error))
}
