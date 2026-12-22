import { EditorView } from '@codemirror/view'
import { EditorMenu, type EditorMenuTarget } from './EditorMenu'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { mountEditor } from '@/lib/editor/runtime'
import { editorColors } from '@/lib/editor/theme'
import { editorDocument, getEditorFileId, useEditorStore } from '@/stores/editor'
import { useThemeDefinition, useThemeStore } from '@/stores/theme'
import { ViewerAction } from './ViewerToolbar'
import type { CodeEditorProps } from './CodeEditor'
import './editor.css'

type Layout = 'inline' | 'split'

function preferredLayout(): Layout | null {
  try {
    const saved = localStorage.getItem('janusx:diff-layout')
    if (saved === 'inline' || saved === 'split') return saved
  } catch { /* Storage may be unavailable. */ }
  return null
}

export default function EditorSurface(props: CodeEditorProps) {
  const { content, originalContent, modelPath, language, sourceRange, onEditorMount, readOnly, configEditor } = props
  const { t, currentLanguage, i18n } = useI18n('editor')
  const theme = useThemeDefinition()
  const memorySaver = useThemeStore(state => state.preferences.memorySaver)
  const id = modelPath && getEditorFileId(modelPath)
  const file = useEditorStore(state => id ? state.openFiles.find(item => item.id === id) : undefined)
  const jump = file?.viewState?.revealPosition
  const version = file?.saveVersion
  const lastVersion = useRef(version)
  const parent = useRef<HTMLDivElement>(null)
  const runtime = useRef<ReturnType<typeof mountEditor> | null>(null)
  const localDocument = useRef({})
  const focusedDocument = useRef<{ path?: string } | null>(null)
  const isDiff = originalContent !== undefined
  const [layout, setLayout] = useState(preferredLayout)
  const [wide, setWide] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const [menu, setMenu] = useState<EditorMenuTarget | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  const [revision, setRevision] = useState(0)
  const split = isDiff && (layout ? layout === 'split' : wide)
  const latest = useRef({ content, memorySaver, scheme: theme.base, onChange: props.onChange })
  latest.current = { content, memorySaver, scheme: theme.base, onChange: props.onChange }

  useLayoutEffect(() => {
    if (!isDiff || layout) return
    const host = parent.current!
    const measure = () => setWide(host.clientWidth >= 800)
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    measure()
    return () => observer.disconnect()
  }, [isDiff, layout])

  useLayoutEffect(() => {
    const store = useEditorStore.getState()
    const file = modelPath && store.openFiles.find(item => item.id === getEditorFileId(modelPath))
    const { workspacePath, updateViewState } = store
    const initial = latest.current
    const editor = mountEditor(parent.current!, {
      content: initial.content, language, modelPath, originalContent, split, readOnly, configEditor,
      document: file ? editorDocument(file) : localDocument.current,
      position: file ? file.viewState ?? {} : {},
      phrases: i18n.getResourceBundle(currentLanguage, 'editor')?.codeEditor ?? {},
      memorySaver: initial.memorySaver, scheme: initial.scheme,
      onChange: value => latest.current.onChange(value),
      onDiffChange: setHasChanges,
      savePosition(position) {
        if (file) updateViewState(file.id, position, workspacePath ?? undefined)
      },
    })
    runtime.current = editor
    if (focusedDocument.current && focusedDocument.current.path === modelPath) editor.focus()
    focusedDocument.current = null
    onEditorMount?.(editor.handle)
    return () => {
      // An idle file may be reloaded while the caret is in it. Keep typing
      // in that file without taking focus from the terminal or another tab.
      focusedDocument.current = editor.hasFocus ? { path: modelPath } : null
      runtime.current = null
      setMenu(null)
      editor.destroy()
      onEditorMount?.(null)
    }
  }, [language, modelPath, originalContent, split, readOnly, configEditor, currentLanguage, i18n, onEditorMount, revision])

  useLayoutEffect(() => {
    // External reload, plugin draft or a form reset. A fresh document also
    // discards undo entries referring to an obsolete disk snapshot.
    if (runtime.current && runtime.current.content !== content) setRevision(n => n + 1)
  }, [content])
  useLayoutEffect(() => { runtime.current?.setMemorySaver(memorySaver) }, [memorySaver])
  useLayoutEffect(() => { runtime.current?.setScheme(theme.base) }, [theme.base])
  useLayoutEffect(() => {
    if (sourceRange) runtime.current?.reveal(sourceRange)
  }, [sourceRange, split, revision])

  useLayoutEffect(() => {
    if (!id || !jump || !runtime.current) return
    runtime.current.goTo(jump)
    useEditorStore.getState().updateViewState(id, { revealPosition: undefined })
  }, [id, jump])

  useLayoutEffect(() => {
    if (lastVersion.current !== version) runtime.current?.breakUndoGroup()
    lastVersion.current = version
  }, [version])

  function chooseLayout(value: Layout) {
    setLayout(value)
    try { localStorage.setItem('janusx:diff-layout', value) } catch { /* Optional preference. */ }
  }

  return <div className="code-editor relative flex h-full min-w-0 flex-col overflow-hidden"
    data-layout={isDiff ? (split ? 'split' : 'inline') : 'editor'} style={editorColors(theme)}>
    {isDiff && <>
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1 text-[11px] text-[var(--shell-muted)] bg-[var(--shell-pane-chrome)]">
        <div role="group" aria-label={t('editor:fileEditor.diffLayout')} className="flex gap-1">
          {(['inline', 'split'] as const).map(value => (
            <Button key={value} variant="tab" size="small" aria-pressed={(value === 'split') === split} onClick={() => chooseLayout(value)}>
              {t(value === 'inline' ? 'editor:fileEditor.diffInline' : 'editor:fileEditor.diffSplit')}
            </Button>
          ))}
        </div>
        <div className="flex gap-1">
          {(['previous', 'next'] as const).map(direction => (
            <ViewerAction key={direction} disabled={!hasChanges}
              label={t(direction === 'previous' ? 'editor:fileEditor.previousChange' : 'editor:fileEditor.nextChange')}
              onClick={() => runtime.current?.navigate?.(direction)}>
              {direction === 'previous' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </ViewerAction>
          ))}
        </div>
      </div>
      {split && <div className="grid shrink-0 grid-cols-2 px-3 py-1 text-[10px] text-[var(--shell-dim)]">
        <span>{t(props.diskComparison ? 'editor:fileEditor.diskVersion' : 'editor:fileEditor.diffOriginal')}</span>
        <span>{t('editor:fileEditor.diffModified')}</span>
      </div>}
    </>}
    <div ref={parent} className="min-h-0 flex-1 overflow-hidden" onContextMenu={event => {
      const target = event.target as HTMLElement
      if (!target.closest('.cm-content')) return
      const view = EditorView.findFromDOM(target)
      if (!view) return
      event.preventDefault()
      setMenu({ view, x: event.clientX, y: event.clientY })
    }} />
    {menu && <EditorMenu target={menu} json={language === 'json'} close={closeMenu} />}
  </div>
}
