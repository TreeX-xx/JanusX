import { Suspense } from 'react'
import { editorSurface } from '@/lib/editor-loader'
import type { FindableEditor } from '@/lib/editor-find'
import { FileLoading } from './FileLoading'

export interface CodeEditorProps {
  content: string
  language: string
  onChange: (value: string) => void
  readOnly?: boolean
  configEditor?: boolean
  onEditorMount?: (editor: FindableEditor | null) => void
  originalContent?: string
  diskComparison?: boolean
  modelPath?: string
  sourceRange?: { start: number; end: number }
}

export function CodeEditor(props: CodeEditorProps) {
  const EditorSurface = editorSurface.useView()
  return <Suspense fallback={<FileLoading text={props.content} />}>
    <EditorSurface {...props} />
  </Suspense>
}
