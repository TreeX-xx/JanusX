import { lazy, Suspense, type Ref } from 'react'
import { useEditorStore } from '@/stores/editor'
import { useI18n } from '@/i18n/useI18n'

const FileWindow = lazy(() => import('./StandaloneFileEditor').then(module => ({ default: module.StandaloneFileEditor })))
// Note: .agents/notes/workbench/files/unified-file-window.md
export function FileEditor({ active, focused, closeRef }: { active: boolean; focused: boolean; closeRef: Ref<() => void> }) {
  const { t } = useI18n('editor')
  const scope = useEditorStore(state => state.workspacePath)
  const hasFiles = useEditorStore(state => state.openFiles.length > 0)
  return hasFiles ? <Suspense fallback={null}><FileWindow key={scope} embedded active={active} focused={focused} closeRef={closeRef} /></Suspense>
    : <div className="grid h-full place-items-center p-4 text-center text-sm text-[var(--shell-muted)]">{t('editor:fileEditor.emptyPreview')}</div>
}
