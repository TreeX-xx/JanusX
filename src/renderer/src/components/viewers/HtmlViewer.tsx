import { saveFileViewState } from '@/lib/file-view-state'
import { useState, useCallback, useRef, useEffect } from 'react'
import { ViewerDivider } from './ViewerDivider'
import { PreviewModeToggle, type PreviewMode } from './PreviewModeToggle'
import { CodeEditor } from './CodeEditor'
import { ViewerToolbar } from './ViewerToolbar'
import type { PickedElement } from '../../../../shared/element-picker'
import { HtmlPreviewFrame } from './HtmlPreviewFrame'
import type { FindableEditor } from '@/lib/editor-find'
import { useI18n } from '@/i18n/useI18n'

interface HtmlViewerProps {
  content: string
  previewMode: PreviewMode
  useDocumentDirectory?: boolean
  originalContent?: string
  onChange: (value: string) => void
  onEditorMount?: (editor: FindableEditor | null) => void
  modelPath?: string
  workspacePath?: string
  documentPath?: string
}

export function HtmlViewer({ previewMode, useDocumentDirectory, content, originalContent, onChange, onEditorMount, modelPath, workspacePath, documentPath }: HtmlViewerProps) {
  const { t } = useI18n('editor')
  const [controlsTarget, setControlsTarget] = useState<HTMLSpanElement | null>(null)
  const [splitRatio, setSplitRatio] = useState(50)
  const [scriptsEnabled, setScriptsEnabled] = useState(true)
  const [previewContent, setPreviewContent] = useState(content)
  const [picked, setPicked] = useState<{ content: string; start: number; end: number }>()
  const markSource = async (element: PickedElement) => {
    try {
      const { htmlElementSource } = await import('@/lib/html-element-source')
      const range = htmlElementSource(previewContent, element)
      setPicked(range ? { content: previewContent, ...range } : undefined)
    } catch {
      // An unavailable source location does not invalidate the delivered DOM reference.
      setPicked(undefined)
    }
  }
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current)
    }
    debounceTimer.current = setTimeout(() => {
      setPreviewContent(content)
    }, 300)
    return () => {
      if (debounceTimer.current) {
        clearTimeout(debounceTimer.current)
      }
    }
  }, [content])

  const toggleScripts = useCallback(() => {
    setScriptsEnabled((v) => !v)
  }, [])

  const showEditor = previewMode !== 'preview'
  const showPreview = previewMode !== 'editor'
  const isSplit = previewMode === 'split'

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden" style={{ background: 'var(--shell-void)' }}>
      <ViewerToolbar>
        <PreviewModeToggle value={previewMode} onChange={mode => saveFileViewState(modelPath, { previewMode: mode })} />
        {showPreview && <span ref={setControlsTarget} className="viewer-preview-controls" />}
      </ViewerToolbar>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showEditor && <div aria-label={t('editor:previewMode.code')} className="min-w-0 overflow-hidden" style={{ width: isSplit ? splitRatio + '%' : '100%' }}>
          <CodeEditor content={content} language="html" originalContent={originalContent} modelPath={modelPath}
            onChange={onChange} onEditorMount={onEditorMount} sourceRange={picked?.content === content ? picked : undefined} />
        </div>}
        {isSplit && <ViewerDivider ratio={splitRatio} onResize={setSplitRatio} />}
        {showPreview && <div aria-label={t('editor:previewMode.preview')} className="min-w-0 overflow-hidden" style={{ width: isSplit ? (100 - splitRatio) + '%' : '100%' }}>
          <HtmlPreviewFrame useDocumentDirectory={useDocumentDirectory} content={previewContent} workspacePath={workspacePath} documentPath={documentPath ?? modelPath}
            onPicked={markSource} scriptsEnabled={scriptsEnabled} onToggleScripts={toggleScripts} controlsTarget={controlsTarget} />
        </div>}
      </div>
    </div>
  )
}
