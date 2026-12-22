import { historyField, isolateHistory } from '@codemirror/commands'
import { foldState } from '@codemirror/language'
import { EditorState, StateField, type EditorSelection, type Text } from '@codemirror/state'
import { Decoration, type DecorationSet } from '@codemirror/view'
import type { DocumentSession } from '../../stores/editor'
import { currentEndings } from './document'

export type EditorHandoff = Pick<DocumentSession, 'captureEditor'>
interface ParkedDocument {
  source: string
  doc: Text
  selection: EditorSelection
  history: unknown
  transferSize: number
  folds?: DecorationSet
  endings: ReturnType<typeof currentEndings>
}

// Keep only persistent state. A tab switch never retains views, DOM nodes,
// listeners or old React props, and closing the tab releases the key.
const parked = new WeakMap<EditorHandoff, ParkedDocument>()
const transferFields = { history: historyField, folds: foldState }
const maxTransfer = 256 * 1024

// During a comparison all changed lines must be visible. Keep the source
// folds mapped to the draft without displaying them over the merge view.
export const comparisonFolds = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(folds, tr) {
    if (!folds.size || (!tr.docChanged && !tr.selection)) return folds
    const { head } = tr.newSelection.main
    return folds.map(tr.changes).update({
      filterFrom: head, filterTo: head,
      filter: (from, to) => head <= from || head >= to,
    })
  },
})

// Size the initial text plus edits conservatively. A select-all deletion
// leaves a tiny document, but serializing its undo data could still copy
// many megabytes onto the main thread. Stop counting once it cannot fit.
export const historyTransferSize = StateField.define<number>({
  create: state => state.doc.length,
  update(value, tr) {
    if (tr.docChanged && value <= maxTransfer) {
      tr.changes.iterChangedRanges((_from, _to, from, to) => { value += to - from })
    }
    return value
  },
})

export function resumeDocument(session: EditorHandoff, source: string): ParkedDocument | undefined {
  const previous = parked.get(session)
  parked.delete(session)
  if (previous) return previous.source === source ? previous : undefined
  const raw = session.captureEditor?.(source)
  if (!raw || raw.length > maxTransfer) return
  try {
    const { selection, history, folds, endings } = JSON.parse(raw)
    if (!['\r\n', '\r', '\n'].includes(endings)) return
    const state = EditorState.fromJSON({ doc: source, selection, history, ...(folds ? { folds } : {}) },
      { extensions: EditorState.allowMultipleSelections.of(true) }, transferFields)
    return { source, doc: state.doc, selection: state.selection, history: state.field(historyField),
      transferSize: source.length + raw.length, folds: state.field(foldState, false), endings }
  } catch {
    // Undo data is optional. Keep the document and the separately saved cursor.
    return
  }
}

function storedFolds(state: EditorState) {
  return state.field(foldState, false) ?? state.field(comparisonFolds, false)
}

export function parkDocument(session: EditorHandoff, source: string, state: EditorState) {
  const snapshot = {
    source, doc: state.doc, selection: state.selection, endings: currentEndings(state),
    transferSize: state.field(historyTransferSize, false) ?? source.length,
    // Separate adjacent keystrokes across a rapid tab switch.
    history: state.update({ annotations: isolateHistory.of('after') }).state.field(historyField),
    folds: storedFolds(state),
  }
  parked.set(session, snapshot)
  session.captureEditor = text => {
    if (text !== snapshot.source || snapshot.transferSize > maxTransfer || text.length > maxTransfer || typeof snapshot.endings !== 'string') return
    return encodeEditor(snapshot, snapshot.endings)
  }
}

// CodeMirror serializes history and fold state for us, but not custom
// inverted effects. Mixed line endings therefore use in-process history only.
export function serializeEditor(state: EditorState) {
  const endings = currentEndings(state)
  if ((state.field(historyTransferSize, false) ?? state.doc.length) > maxTransfer) return
  if (typeof endings !== 'string' || !state.field(historyField, false)) return
  return encodeEditor({
    doc: state.doc, selection: state.selection, history: state.field(historyField), folds: storedFolds(state),
  }, endings)
}

// Use the native serializer for both visible folds and those temporarily
// hidden by a comparison. The immutable document is shared, without a view.
function encodeEditor(snapshot: Pick<ParkedDocument, 'doc' | 'selection' | 'history' | 'folds'>, endings: string) {
  const state = EditorState.create({
    doc: snapshot.doc, selection: snapshot.selection,
    extensions: [
      EditorState.allowMultipleSelections.of(true), historyField.init(() => snapshot.history),
      snapshot.folds ? foldState.init(() => snapshot.folds!) : [],
    ],
  })
  const { selection, history, folds } = state.toJSON(transferFields)
  const json = JSON.stringify({ selection, history, folds, endings })
  return json.length <= maxTransfer ? json : undefined
}
