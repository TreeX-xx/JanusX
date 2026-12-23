// weave:plugins-sdk — optional read-only plugin viewers in the embedded editor.
import { productKindForPath } from '../../../shared/product'
import { isTextFileView } from '../../../shared/editor'
import { useEditorStore } from '@/stores/editor'
import { CodeEditor } from './viewers/CodeEditor'
import { ImageViewer } from './viewers/ImageViewer'
import { BinaryInfo } from './viewers/BinaryInfo'
import { getEditorLanguage } from '@/lib/file-utils'
import type { FindableEditor } from '@/lib/editor-find'
import type { OpenFile } from '@/types'
import { DocumentViewerHost } from '@/extensions/DocumentViewerHost'
import { lazy, Suspense } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { FileLoading } from './viewers/FileLoading'
const OfficeFileViewer = lazy(() => import('./office/OfficeFileViewer').then(module => ({ default: module.OfficeFileViewer })))
const VideoViewer = lazy(() => import('./viewers/VideoViewer').then(module => ({ default: module.VideoViewer })))
const MarkdownViewer = lazy(() => import('./viewers/MarkdownViewer').then(module => ({ default: module.MarkdownViewer })))
const HtmlViewer = lazy(() => import('./viewers/HtmlViewer').then(module => ({ default: module.HtmlViewer })))
const PdfViewer = lazy(() => import('./viewers/PdfViewer'))
const StlViewer = lazy(() => import('./viewers/StlViewer'))

interface FileViewerContentProps {
  pluginViewers?: boolean
  onReadOnlyChange?: (value: boolean) => void
  file: OpenFile
  onContentChange: (content: string) => void
  onEditorMount?: (editor: FindableEditor | null) => void
  diffOriginalContent?: string
  workspacePath?: string
}

export function FileViewerContent(props: FileViewerContentProps) {
  const builtin = <Suspense fallback={<FileLoading name={props.file.name} />}><BuiltinFileViewerContent {...props} /></Suspense>
  if (!props.pluginViewers || props.file.isLoading || props.file.error || !isTextFileView(props.file.viewType)
    || productKindForPath(props.file.absolutePath) === 'office') return builtin
  return <DocumentViewerHost file={props.file} workspacePath={props.workspacePath}
    onReadOnlyChange={props.onReadOnlyChange}
    forceBuiltin={props.diffOriginalContent !== undefined}>{builtin}</DocumentViewerHost>
}

function BuiltinFileViewerContent({ file, onContentChange, onEditorMount, diffOriginalContent, workspacePath }: FileViewerContentProps) {
  const { t } = useTranslation('editor')
  if (file.isLoading) return <FileLoading name={file.name} />

  if (file.error) {
    return (
      <div role="alert" className="flex h-full min-h-0 flex-col items-center justify-center gap-2 break-all px-4 text-sm text-[var(--shell-muted)]">
        <span className="text-[var(--shell-diff-del)]">{t('fileEditor.readFailed', { name: file.name })}</span>
        <span className="text-xs">{file.error}</span>
        <Button size="small" onClick={() => void useEditorStore.getState().reviewDisk(file.id)}>{t('fileEditor.retry')}</Button>
      </div>
    )
  }

  if (productKindForPath(file.absolutePath) === 'office') return <OfficeFileViewer absolutePath={file.absolutePath} onClose={() => useEditorStore.getState().closeFile(file.id)} />

  if (file.saveConflict && file.conflictDisk) return <CodeEditor diskComparison content={file.content} originalContent={file.conflictDisk.text}
    language={getEditorLanguage(file.path)} modelPath={file.absolutePath} onChange={onContentChange} onEditorMount={onEditorMount} />

  switch (file.viewType) {
    case 'video':
      return <VideoViewer key={`${file.id}:${file.mtime}:${file.size}`} file={file} />
    case 'pdf':
      return <Suspense fallback={<div role="status">Loading PDF…</div>}><PdfViewer key={file.id} file={file} /></Suspense>
    case 'stl':
      return <Suspense fallback={<div className="grid h-full place-items-center text-xs" role="status">{t('stl.loading')}</div>}>
        <StlViewer key={file.id} file={file} />
      </Suspense>
    case 'code':
      return (
        <CodeEditor
          content={file.content}
          language={getEditorLanguage(file.path)}
          originalContent={diffOriginalContent}
          modelPath={file.absolutePath}
          onChange={onContentChange}
          onEditorMount={onEditorMount}
        />
      )
    case 'markdown':
      return (
        <MarkdownViewer
          requestedMode={file.viewState?.previewMode}
          content={file.content}
          originalContent={diffOriginalContent}
          modelPath={file.absolutePath}
          workspacePath={workspacePath}
          documentPath={file.absolutePath}
          onChange={onContentChange}
          onEditorMount={onEditorMount}
        />
      )
    case 'html':
      return (
        <HtmlViewer
          previewMode={file.viewState?.previewMode ?? 'preview'}
          useDocumentDirectory={file.viewState?.useDocumentDirectory}
          content={file.content}
          originalContent={diffOriginalContent}
          modelPath={file.absolutePath}
          workspacePath={workspacePath}
          documentPath={file.absolutePath}
          onChange={onContentChange}
          onEditorMount={onEditorMount}
        />
      )
    case 'image':
      return (
        <ImageViewer
          base64={file.base64!}
          mimeType={file.mimeType!}
          fileName={file.name}
        />
      )
    case 'binary':
      return (
        <BinaryInfo
          fileName={file.name}
          size={file.size}
        />
      )
    default:
      return null
  }
}
