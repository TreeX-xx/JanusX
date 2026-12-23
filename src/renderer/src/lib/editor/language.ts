import { json } from '@codemirror/lang-json'
import { LanguageDescription, syntaxTree } from '@codemirror/language'
import { linter, type Diagnostic } from '@codemirror/lint'
import { EditorState, StateEffect, StateField, type Extension, type EditorSelection } from '@codemirror/state'
import { Decoration, EditorView, keymap, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { getFileName } from '../file-classification'
import { jsonErrors, jsonFormatEdits, type JsonToken } from './json'
import { currentEndings } from './document'
import type { TextEdit } from './edit-batch'

const scripts = new Set(['javascript', 'javascriptreact', 'typescript', 'typescriptreact'])

export function loadLanguage(id: string, path = ''): Extension | Promise<Extension> {
  if (id === 'json') return json()
  if (scripts.has(id)) {
    return import('@codemirror/lang-javascript').then(({ javascript }) =>
      javascript({ jsx: id.endsWith('react'), typescript: id.startsWith('typescript') }))
  }
  if (id === 'html') return import('@codemirror/lang-html').then(({ html }) => html())
  if (id === 'markdown') return import('@codemirror/lang-markdown').then(({ markdown }) => markdown())
  if (id === 'bat') return import('@exercism/codemirror-lang-batch').then(({ batch }) => batch())
  if (id === 'prisma') return import('@fazelstudio/codemirror-lang-prisma').then(({ prisma }) => prisma())
  if (id === 'graphql') return import('cm6-graphql').then(({ graphqlLanguageSupport }) => graphqlLanguageSupport())
  const name = getFileName(path)
  if (!name || (!/^CMakeLists\.txt$/i.test(name) && /\.(?:txt|log|tsv|csv)$/i.test(name))) return []
  return import('@codemirror/language-data').then(async ({ languages }) => {
    // The registry's fuzzy match would select LaTeX for "plaintext",
    // and its .cfg filename match is TTCN instead of the requested INI.
    const explicit = /^Dockerfile\b/i.test(name) ? 'Dockerfile' : /^CMakeLists\.txt$/i.test(name) ? 'CMake' : id
    const mode = LanguageDescription.matchLanguageName(languages, explicit, false)
      ?? LanguageDescription.matchFilename(languages, name)
    return mode ? mode.load() : []
  })
}

export const allowsComments = (path = '') => /\.jsonc$|^(?:ts|js)config(?:[.-].*)?\.json$/i.test(getFileName(path))

const inlineJsonLimit = 128 * 1024
const tokenUpdate = StateEffect.define<JsonToken[]>()
const workerHighlighting = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(tokenUpdate)) {
      return Decoration.set(effect.value.map(({ from, to, style }) => Decoration.mark({ class: 'tok-' + style }).range(from, to)))
    }
    return value.map(tr.changes)
  },
  provide: field => EditorView.decorations.from(field),
})

function jsonDiagnostics(comments: boolean, longLines: boolean): Extension {
  let cancel: (() => void) | undefined
  return [
    longLines ? workerHighlighting : [],
    ViewPlugin.define(() => ({
      update(update) { if (update.docChanged) cancel?.() },
      destroy() { cancel?.() },
    })),
    linter(view => {
      cancel?.()
      const doc = view.state.doc
      const source = doc.toString()
      if (!longLines && source.length <= inlineJsonLimit) return jsonErrors(source, comments)
      // One job per settled edit. Switching tabs or typing again cancels
      // obsolete work, including the worker's copy of a large document.
      return new Promise<Diagnostic[]>(resolve => {
        const worker = new Worker(new URL('./json.worker.ts', import.meta.url), { type: 'module' })
        const finish = (errors: Diagnostic[], tokens?: JsonToken[]) => {
          if (cancel !== abort) return
          cancel = undefined
          worker.terminate()
          if (tokens && longLines && view.state.doc === doc) view.dispatch({ effects: tokenUpdate.of(tokens) })
          resolve(errors)
        }
        const abort = () => finish([])
        cancel = abort
        worker.onmessage = event => finish(event.data.errors, event.data.tokens)
        worker.onerror = abort
        worker.postMessage({ source, comments, visible: longLines ? view.visibleRanges : undefined })
      })
    }, { needsRefresh: update => longLines && update.viewportChanged }),
  ]
}

export function syntaxErrors(state: EditorState): Diagnostic[] {
  const errors: Diagnostic[] = []
  // Use the incremental parser already maintained for highlighting. A file
  // preview has no project graph, so unresolved imports are not errors here.
  syntaxTree(state).iterate({
    enter({ type, from, to }) {
      if (errors.length >= 100) return false
      if (!type.isError) return
      const start = Math.min(from, Math.max(0, state.doc.length - 1))
      errors.push({ from: start, to: Math.min(state.doc.length, Math.max(to, start + 1)),
        severity: 'error', message: state.phrase('Syntax error') })
    },
  })
  return errors
}

export function editorDiagnostics(id: string, path: string | undefined, memorySaver: boolean, longLines: boolean): Extension {
  if (id === 'json') return jsonDiagnostics(allowsComments(path), longLines)
  if (memorySaver || !(scripts.has(id) || ['css', 'scss', 'less'].includes(id))) return []
  return linter(view => syntaxErrors(view.state), {
    needsRefresh: update => syntaxTree(update.startState) !== syntaxTree(update.state),
  })
}

function batchOptions(selection: EditorSelection, state: EditorState) {
  return { positions: selection.ranges.flatMap(range => [range.from, range.to]), mixed: Array.isArray(currentEndings(state)) }
}

const formatting = ViewPlugin.define(view => {
  let worker: Worker | undefined
  const cancel = () => { worker?.terminate(); worker = undefined }
  return {
    start() {
      cancel()
      const { state } = view
      const { from, to, empty } = state.selection.main
      const source = state.doc.toString()
      const options = batchOptions(state.selection, state)
      const range = empty ? undefined : { offset: from, length: to - from }
      const apply = (changes: TextEdit[]) => {
        if (changes.length) view.dispatch({ changes, userEvent: 'input.format' })
      }
      if (source.length <= inlineJsonLimit) return apply(jsonFormatEdits(source, range, options))
      const job = new Worker(new URL('./json.worker.ts', import.meta.url), { type: 'module' })
      worker = job
      job.onmessage = ({ data }: MessageEvent<TextEdit[]>) => {
        if (job !== worker) return
        cancel()
        apply(data)
      }
      job.onerror = () => { if (job === worker) cancel() }
      job.postMessage({ source, format: { range, options } })
    },
    update(update: ViewUpdate) {
      // Never apply a stale asynchronous result over typing or a new selection.
      if (update.docChanged || update.selectionSet) cancel()
    },
    destroy: cancel,
  }
})

export function formatJson(view: EditorView): boolean {
  if (view.state.readOnly) return false
  view.plugin(formatting)?.start()
  return true
}

export function jsonFormatting(configEditor: boolean): Extension {
  return [
    formatting, keymap.of([{ key: 'Alt-Shift-f', run: formatJson }]),
    configEditor ? EditorState.transactionFilter.of(tr => {
      if (!tr.docChanged || tr.isUserEvent('input.type.compose') || tr.changes.newLength > inlineJsonLimit) return tr
      if (!tr.isUserEvent('input.paste') && !(tr.isUserEvent('input.type')
        && /[}\]]/.test(tr.newDoc.sliceString(Math.max(0, tr.newSelection.main.head - 1), tr.newSelection.main.head)))) return tr
      const source = tr.newDoc.toString()
      if (jsonErrors(source, false).length) return tr
      return [tr, { changes: jsonFormatEdits(source, undefined, batchOptions(tr.newSelection, tr.startState)), sequential: true }]
    }) : [],
  ]
}
