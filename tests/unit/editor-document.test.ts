import { history, historyField, redo, undo, undoDepth } from '@codemirror/commands'
import { foldEffect, foldState } from '@codemirror/language'
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { batchReplacements } from '../../src/renderer/src/lib/editor/search'
import { batchEdits } from '../../src/renderer/src/lib/editor/edit-batch'
import { comparisonFolds, historyTransferSize, parkDocument, resumeDocument, serializeEditor, type EditorHandoff } from '../../src/renderer/src/lib/editor/history'
import { applyEdits, editorText, hasLongLine, lineEndings, longLinesAfterEdit, sourcePosition } from '../../src/renderer/src/lib/editor/document'
import { jsonErrors, jsonFormatEdits } from '../../src/renderer/src/lib/editor/json'

function document(source: string) {
  let state = EditorState.create({ doc: editorText(source), extensions: [lineEndings(source), history()] })
  const dispatch = (tr: Transaction) => {
    state = tr.state
    source = applyEdits(source, tr)
    expect(editorText(source).eq(state.doc)).toBe(true)
    return source
  }
  return {
    change: (spec: TransactionSpec) => dispatch(state.update(spec)),
    undo() { expect(undo({ state, dispatch })).toBe(true); return source },
    redo() { expect(redo({ state, dispatch })).toBe(true); return source },
  }
}

describe('raw document fidelity', () => {
  for (const eol of ['\r\n', '\n', '\r']) it('preserves ' + JSON.stringify(eol) + ' through multi-range editing and undo', () => {
    const raw = ['🙂', '中文', 'xyz', ''].join(eol)
    const doc = document(raw)
    const changed = doc.change({ changes: [{ from: 0, to: 2, insert: 'a\nb' }, { from: 6, to: 9, insert: 'λ' }] })
    expect(changed).toBe(['a', 'b', '中文', 'λ', ''].join(eol))
    expect(doc.undo()).toBe(raw)
    expect(doc.redo()).toBe(changed)
  })

  it('preserves mixed separators even through removal and reinsertion of entire lines', () => {
    const raw = 'a\r\nb\nc\rd\r\ne'
    const doc = document(raw)
    const changed = doc.change({ changes: [{ from: 0, to: 2 }, { from: 4, to: 5, insert: 'hi\nthere' }] })
    expect(changed).toBe('b\nhi\rthere\rd\r\ne')
    expect(doc.undo()).toBe(raw)
    expect(doc.redo()).toBe(changed)
    expect(doc.change({ changes: { from: 0, insert: 'k' } })).toBe('k' + changed)
  })

  it('uses the pre-group separators when several forward deletions are undone together', () => {
    const raw = 'a\r\n\n\rb'
    const doc = document(raw)
    const edit = { changes: { from: 1, to: 2 }, userEvent: 'delete.forward' }
    expect(doc.change(edit)).toBe('a\n\rb')
    expect(doc.change(edit)).toBe('a\rb')
    expect(doc.undo()).toBe(raw)
    expect(doc.redo()).toBe('a\rb')
  })

  it('retains an empty line between a standalone CR and LF when saved and reopened', () => {
    const raw = 'start\rmiddle\nend'
    const doc = document(raw)
    const blank = doc.change({ changes: { from: 6, to: 12 } })
    expect(blank).toBe('start\r\r\nend')
    expect(editorText(blank).lines).toBe(3)
    expect(doc.undo()).toBe(raw)
    expect(doc.redo()).toBe(blank)
    expect(doc.change({ changes: { from: 6, insert: 'middle' } })).toBe(raw)
  })

  it('maps HTML source ranges containing CRLF and astral code points', () => {
    const raw = '🙂\r\n你好\r\n<section>真实</section>\r\n'
    const start = sourcePosition(raw, raw.indexOf('<section>'))
    const end = sourcePosition(raw, raw.indexOf('</section>'))
    expect(editorText(raw).sliceString(start, end)).toBe('<section>真实')
    expect(sourcePosition(raw, raw.length + 1)).toBe(editorText(raw).length)
  })

  it('switches the oversized-line mode on paste, split, join and undo-sized replacement', () => {
    let state = EditorState.create({ doc: 'prefix\n' + 'x\n'.repeat(40000) })
    let wide = hasLongLine(state.doc)
    expect(wide).toBe(false)
    const change = (from: number, to: number, insert: string) => {
      const tr = state.update({ changes: { from, to, insert } })
      wide = longLinesAfterEdit(tr, wide)
      state = tr.state
      expect(wide).toBe(hasLongLine(state.doc))
      return wide
    }
    expect(change(7, 7, 'y'.repeat(90000))).toBe(true)
    expect(change(30000, 30000, '\n')).toBe(false)
    expect(change(30000, 30001, '')).toBe(true)
    expect(change(0, state.doc.length, 'x'.repeat(80000) + '\ny')).toBe(true)
    expect(change(0, state.doc.length, 'x'.repeat(40000) + '\n' + 'y'.repeat(40001))).toBe(false)
    expect(change(0, state.doc.length, 'small')).toBe(false)
  })

  it('copies large unchanged spans without changing the last newline', () => {
    const raw = 'a'.repeat(2 ** 20) + '\r\n' + 'b'.repeat(2 ** 20)
    const doc = document(raw)
    expect(doc.change({ changes: { from: 2 ** 20, insert: '!' } })).toBe(raw.replace('\r\n', '!\r\n'))
    expect(doc.undo()).toBe(raw)
  })
})

describe('editor history handoff', () => {
  function modified(raw: string, insert: string) {
    return EditorState.create({ doc: editorText(raw), extensions: [lineEndings(raw), history()] })
      .update({ changes: { from: 0, insert } }).state
  }

  it('restores small edits in another window and ignores unrecognized state', () => {
    const edited = modified('a\r\nb', 'x')
    const json = serializeEditor(edited)
    expect(json).toBeTruthy()
    const parked: EditorHandoff = {}
    parkDocument(parked, 'xa\r\nb', edited)
    const received = resumeDocument({ captureEditor: parked.captureEditor }, 'xa\r\nb')!
    expect(received.endings).toBe('\r\n')
    const state = EditorState.create({
      doc: received.doc, extensions: [history(), historyField.init(() => received.history)],
    })
    expect(undoDepth(state)).toBe(1)
    expect(resumeDocument({ captureEditor: parked.captureEditor }, 'new')).toBeUndefined()
    expect(resumeDocument({ captureEditor: () => 'corrupt' }, 'a')).toBeUndefined()
  })

  it('keeps hidden folds aligned across active and inactive comparison handoffs', () => {
    const doc = '{\n  "field": true\n}'
    const folded = EditorState.create({ doc, extensions: [foldState] })
      .update({ effects: foldEffect.of({ from: 1, to: doc.length - 1 }) }).state.field(foldState)
    const draft = EditorState.create({ doc, extensions: [history(), comparisonFolds.init(() => folded)] })
      .update({ changes: { from: 0, insert: '    ' } }).state
    const source = draft.doc.toString()
    const session: EditorHandoff = {}
    parkDocument(session, source, draft)
    for (const captureEditor of [() => serializeEditor(draft), session.captureEditor]) {
      const restored = resumeDocument({ captureEditor }, source)!
      const range = restored.folds!.iter()
      expect([range.from, range.to]).toEqual([5, source.length - 1])
    }
    const replaced = draft.update({ changes: { from: 0, to: draft.doc.length, insert: '{}' } }).state
    expect(replaced.field(comparisonFolds).size).toBe(0)
  })

  it('skips history serialization after deleting a huge file, even with an empty document', () => {
    const before = EditorState.create({ doc: 'a'.repeat(300000), extensions: [history(), historyTransferSize] })
    const state = before.update({ changes: { from: 0, to: before.doc.length } }).state
    expect(state.doc.length).toBe(0)
    expect(serializeEditor(state)).toBeUndefined()
    const session: EditorHandoff = {}
    parkDocument(session, '', state)
    expect(session.captureEditor?.('')).toBeUndefined()
    expect(resumeDocument(session, '')?.history).toBeDefined()
  })

  it('keeps oversized or mixed-ending history in process, without serializing it', () => {
    for (const text of ['mixed\r\nnext\nlast', 'a'.repeat(300000)]) {
      const state = modified(text, 'x')
      expect(serializeEditor(state)).toBeUndefined()
      const session: EditorHandoff = {}
      parkDocument(session, 'x' + text, state)
      expect(session.captureEditor?.('x' + text)).toBeUndefined()
      expect(resumeDocument(session, 'x' + text)?.doc.eq(state.doc)).toBe(true)
    }
  })
})

describe('bulk edits on compressed files', () => {
  it('formats a wide array in a bounded number of changes, keeps the cursor and undoes in one step', () => {
    const prefix = '[{"label":"first"},' + '{"id":123,"ok":true},'.repeat(4000)
    const raw = prefix + '{"label":"last"}]'
    const cursor = raw.indexOf('last') + 2
    const changes = jsonFormatEdits(raw, undefined, { positions: [cursor] })
    expect(changes.length).toBeLessThanOrEqual(3)
    let state = EditorState.create({ doc: raw, selection: { anchor: cursor }, extensions: [history()] })
    const tr = state.update({ changes, userEvent: 'input.format' })
    state = tr.state
    expect(JSON.stringify(JSON.parse(state.doc.toString()))).toBe(raw)
    expect(state.selection.main.head).toBe(state.doc.toString().indexOf('last') + 2)
    expect(undo({ state, dispatch: tr => { state = tr.state } })).toBe(true)
    expect(state.doc.toString()).toBe(raw)
    expect(state.selection.main.head).toBe(cursor)
  })

  it('keeps untouched separators in mixed documents and preserves replace-all cursor mapping', () => {
    const raw = 'ab'.repeat(500) + '\r\nsecond\nthird\r' + 'ab'.repeat(500)
    const source = editorText(raw).toString()
    const changes = [...source.matchAll(/ab/g)].map(match => ({ from: match.index, to: match.index + 2, insert: 'xyz' }))
    const state = EditorState.create({
      doc: source, selection: { anchor: 500 }, extensions: [batchReplacements, lineEndings(raw), history()],
    })
    const tr = state.update({ changes, userEvent: 'input.replace.all' })
    expect(applyEdits(raw, tr)).toBe(raw.replaceAll('ab', 'xyz'))
    expect(tr.newSelection.main.head).toBe(750)
    expect(batchEdits(source, changes.map(({ from, insert }) => ({ offset: from, length: 2, content: insert })), { mixed: true })).toHaveLength(2)
  })
})

describe('configuration editing', () => {
  it('formats JSONC while keeping comments, unsafe integers, trailing commas and raw CRLF', () => {
    const raw = '{// keep\r\n"exact":9007199254740993,"last":true,}'
    const doc = document(raw)
    expect(jsonErrors(raw, true)).toEqual([])
    expect(jsonErrors(raw, false).length).toBeGreaterThan(0)
    const formatted = doc.change({ changes: jsonFormatEdits(editorText(raw).toString()) })
    expect(formatted).toContain('// keep')
    expect(formatted).toContain('\r\n  "exact": 9007199254740993,')
    expect(formatted).toContain('true,')
    expect(doc.undo()).toBe(raw)
  })
  it('bounds malformed input diagnostics and keeps offsets in the document', () => {
    for (const raw of ['', '{"a":', '[x,'.repeat(2000), '['.repeat(20000)]) {
      const errors = jsonErrors(raw, false)
      expect(errors.length).toBeGreaterThan(0)
      expect(errors.length).toBeLessThanOrEqual(100)
      expect(errors.every(({ from, to }) => from >= 0 && from <= to && to <= raw.length)).toBe(true)
    }
  })
})
