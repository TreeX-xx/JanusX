import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, completeAnyWord } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyField, historyKeymap, indentWithTab, isolateHistory, redo } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, foldState, indentOnInput } from '@codemirror/language'
import { lintKeymap } from '@codemirror/lint'
import { openSearchPanel, highlightSelectionMatches } from '@codemirror/search'
import { Compartment, EditorSelection, EditorState, type EditorStateConfig, type Extension, type Text } from '@codemirror/state'
import {
  drawSelection, dropCursor, EditorView, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars,
  keymap, lineNumbers, rectangularSelection,
} from '@codemirror/view'
import type { FileViewState } from '../../../../shared/editor'
import type { ThemeBase } from '../../../../shared/theme/definition'
import type { FindableEditor } from '../editor-find'
import { applyEdits, editorText, hasLongLine, lineEndings, longLinesAfterEdit, sourcePosition } from './document'
import { createDiff, diffLineNumbers } from './diff'
import { editorDiagnostics, jsonFormatting, loadLanguage } from './language'
import { comparisonFolds, historyTransferSize, parkDocument, resumeDocument, serializeEditor, type EditorHandoff } from './history'
import { editorSearch } from './search'
import { editorHighlighting, editorScheme } from './theme'

interface RuntimeOptions {
  content: string
  language: string
  modelPath?: string
  originalContent?: string
  split: boolean
  readOnly?: boolean
  configEditor?: boolean
  document: EditorHandoff
  position: FileViewState
  phrases: Record<string, string>
  scheme: ThemeBase
  memorySaver: boolean
  onChange: (value: string) => void
  onDiffChange: (value: boolean) => void
  savePosition: (position: FileViewState) => void
}

function initialCursor(doc: Text, cursor: FileViewState['cursor']) {
  if (!cursor || !Number.isSafeInteger(cursor.lineNumber) || !Number.isSafeInteger(cursor.column)) return undefined
  const line = doc.line(Math.max(1, Math.min(doc.lines, cursor.lineNumber)))
  return EditorSelection.cursor(Math.min(line.to, line.from + Math.max(0, cursor.column - 1)))
}

const locked = [EditorState.readOnly.of(true), EditorView.editable.of(false)]
const ordinaryKeys = keymap.of([...closeBracketsKeymap, ...completionKeymap, ...defaultKeymap, ...historyKeymap, { win: 'Ctrl-Shift-z', run: redo }, ...foldKeymap, ...lintKeymap, indentWithTab])

export function mountEditor(parent: HTMLElement, options: RuntimeOptions) {
  const { language, modelPath, configEditor, originalContent, position } = options
  const saved = options.readOnly ? undefined : resumeDocument(options.document, options.content)
  let source = options.content
  const doc = saved?.doc ?? editorText(source)
  const isDiff = originalContent !== undefined
  const grammar = new Compartment()
  const diagnostics = new Compartment()
  const scheme = new Compartment()
  const support = loadLanguage(language, modelPath)
  let normal: Extension = [support instanceof Promise ? [] : support, EditorView.lineWrapping, bracketMatching()]
  // Never run the synchronous JSON tokenizer over a multi-megabyte string
  // on each key. Keep editing, search, history and background diagnostics.
  // Plain bracket matching checks its distance budget between text chunks.
  // One line can be a single chunk, so even a small limit cannot bound it.
  const large: Extension = []
  const syntax = (wide: boolean) => wide ? large : normal
  const wide = hasLongLine(doc)
  const diagnose = (long: boolean) => editorDiagnostics(language, modelPath, options.memorySaver, long)
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach(callback => callback())
  const common = [
    EditorState.tabSize.of(2), EditorState.allowMultipleSelections.of(true), EditorState.phrases.of(options.phrases),
    scheme.of(editorScheme(options.scheme)), editorHighlighting,
    isDiff ? diffLineNumbers(options.split) : lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), highlightSpecialChars(),
    rectangularSelection(), editorSearch, ordinaryKeys,
  ]
  const draft: EditorStateConfig = {
    doc,
    selection: saved?.selection ?? initialCursor(doc, position.cursor),
    extensions: [
      common,
      grammar.of(syntax(wide)),
      EditorState.transactionExtender.of(tr => {
        if (!tr.docChanged) return null
        const wasWide = grammar.get(tr.startState) === large
        const next = longLinesAfterEdit(tr, wasWide)
        return next === wasWide ? null : { effects: [grammar.reconfigure(syntax(next)), diagnostics.reconfigure(diagnose(next))] }
      }),
      EditorView.contentAttributes.of({ 'aria-label': options.phrases['File contents'] ?? 'File contents' }),
      options.readOnly ? locked : [
        history(), saved ? historyField.init(() => saved.history) : [],
        saved ? historyTransferSize.init(() => saved.transferSize) : historyTransferSize,
        closeBrackets(), indentOnInput(), dropCursor(), autocompletion(),
        EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
        language === 'json' ? jsonFormatting(Boolean(configEditor)) : [],
      ],
      lineEndings(source, saved?.endings), highlightSelectionMatches(),
      isDiff ? [] : foldGutter(),
      saved?.folds?.size ? (isDiff ? comparisonFolds : foldState).init(() => saved.folds!) : [],
      diagnostics.of(diagnose(wide)),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          for (const tr of update.transactions) source = applyEdits(source, tr)
          options.onChange(source)
        }
        if (update.geometryChanged || update.viewportChanged || update.docChanged) notify()
      }),
    ],
  }
  const before = isDiff ? editorText(originalContent) : undefined
  const diff = before ? createDiff(parent, before, {
    extensions: [common, grammar.of(syntax(hasLongLine(before))), locked, EditorView.contentAttributes.of({ 'aria-label': options.phrases.Original ?? 'Original' })],
  }, draft, options.split, options.onDiffChange) : null
  const view = diff?.view ?? new EditorView({ parent, ...draft })
  if (!options.readOnly) {
    options.document.captureEditor = text => text === source ? serializeEditor(view.state) : undefined
  }
  const scroll = diff?.scroll ?? view.scrollDOM
  const views = diff?.left ? [diff.left, view] : [view]
  let alive = true
  if (support instanceof Promise) {
    void support.then(extension => {
      if (!alive) return
      normal = [extension, EditorView.lineWrapping, bracketMatching()]
      for (const pane of views) if (grammar.get(pane.state) !== large) {
        pane.dispatch({ effects: grammar.reconfigure(normal) })
      }
    }).catch(error => console.warn('Editor language unavailable', language, error))
  }
  let positioned = false
  if (position.scrollTop || position.scrollLeft) view.requestMeasure({
    read: () => undefined,
    write: () => {
      if (positioned) return
      scroll.scrollTop = position.scrollTop ?? 0
      view.scrollDOM.scrollLeft = position.scrollLeft ?? 0
    },
  })
  const handle: FindableEditor = {
    scroll,
    openFind: () => openSearchPanel(view),
    lineTop(line) {
      const { doc } = view.state
      return view.lineBlockAt(doc.line(Math.max(1, Math.min(line, doc.lines))).from).top + view.documentPadding.top
    },
    onLayoutChange(callback) {
      listeners.add(callback)
      scroll.addEventListener('scroll', callback, { passive: true })
      return () => {
        listeners.delete(callback)
        scroll.removeEventListener('scroll', callback)
      }
    },
    savePosition() {
      const { head } = view.state.selection.main
      const line = view.state.doc.lineAt(head)
      options.savePosition({
        scrollTop: scroll.scrollTop, scrollLeft: view.scrollDOM.scrollLeft,
        cursor: { lineNumber: line.number, column: head - line.from + 1 },
      })
    },
  }
  return {
    handle,
    get content() { return source },
    get hasFocus() { return view.contentDOM === parent.ownerDocument.activeElement },
    focus() { view.focus() },
    breakUndoGroup() {
      if (!options.readOnly) view.dispatch({ annotations: isolateHistory.of('after') })
    },
    navigate: diff?.navigate,
    goTo(position: FileViewState['cursor']) {
      const selection = initialCursor(view.state.doc, position)
      if (!selection) return
      positioned = true
      view.dispatch({ selection, effects: EditorView.scrollIntoView(selection.head, { y: 'center' }) })
    },
    reveal(range: { start: number; end: number }) {
      positioned = true
      const anchor = sourcePosition(source, range.start)
      const head = sourcePosition(source, range.end)
      view.dispatch({ selection: { anchor, head }, effects: EditorView.scrollIntoView(head, { y: 'center' }) })
    },
    setScheme(base: ThemeBase) {
      if (options.scheme === base) return
      options.scheme = base
      for (const pane of views) pane.dispatch({ effects: scheme.reconfigure(editorScheme(base)) })
    },
    setMemorySaver(memorySaver: boolean) {
      if (memorySaver === options.memorySaver) return
      options.memorySaver = memorySaver
      if (language !== 'json') view.dispatch({ effects: diagnostics.reconfigure(diagnose(grammar.get(view.state) === large)) })
    },
    destroy() {
      alive = false
      listeners.clear()
      if (!options.readOnly) parkDocument(options.document, source, view.state)
      handle.savePosition()
      if (diff) diff.destroy()
      else view.destroy()
    },
  }
}
