import { Suspense, type Ref } from 'react'
import { fileWindow } from '@/lib/editor-loader'
import { useEditorStore } from '@/stores/editor'
import { useI18n } from '@/i18n/useI18n'

import { FileLoading } from './viewers/FileLoading'

function OpeningFile() {
  const file = useEditorStore(state => state.openFiles.find(item => item.id === state.activeFileId))
  return <FileLoading name={file?.name} text={file?.viewType === 'code' ? file.content : undefined} />
}

// weave:workbench-files-windows
export function FileEditor({ active, focused, closeRef }: { active: boolean; focused: boolean; closeRef: Ref<() => void> }) {
  const { t } = useI18n('editor')
  const FileWindow = fileWindow.useView()
  const scope = useEditorStore(state => state.workspacePath)
  const hasFiles = useEditorStore(state => state.openFiles.length > 0)
  return hasFiles ? <Suspense fallback={<OpeningFile />}><FileWindow key={scope} embedded active={active} focused={focused} closeRef={closeRef} /></Suspense>
    : <div className="grid h-full place-items-center p-4 text-center text-sm text-[var(--shell-muted)]">{t('editor:fileEditor.emptyPreview')}</div>
}
