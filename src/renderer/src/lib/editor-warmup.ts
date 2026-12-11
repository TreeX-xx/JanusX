import { useThemeStore } from '@/stores/theme'

let editorWarmupPromise: Promise<unknown> | null = null

// Selecting a file can warm Monaco. Opening the actual editor also loads its runtime independently.
export function warmupEditorRuntime(): Promise<unknown> {
  if (useThemeStore.getState().preferences.memorySaver) return Promise.resolve()
  if (editorWarmupPromise) return editorWarmupPromise

  editorWarmupPromise = import('@/lib/monaco-runtime')
    .then(({ initializeMonacoRuntime }) => initializeMonacoRuntime())
    .catch((error) => {
      editorWarmupPromise = null
      console.debug('Editor warmup failed:', error)
    })

  return editorWarmupPromise
}
