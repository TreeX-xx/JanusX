import { invertedEffects } from '@codemirror/commands'
import { StateEffect, StateField, Text, type EditorState, type Extension, type Transaction } from '@codemirror/state'

// CodeMirror positions count one character per line break. Keep a separate
// map only for mixed files, including deleted separators in the undo history.
const restoreEndings = StateEffect.define<readonly string[]>()
const mixedEndings = StateField.define<readonly string[]>({
  create: () => [],
  update(value, tr) {
    // Grouped typing/deletions undo in reverse order. The last restoration
    // describes the line breaks before the whole group, not an intermediate edit.
    for (let i = tr.effects.length - 1; i >= 0; i--) {
      const effect = tr.effects[i]
      if (effect.is(restoreEndings) && effect.value.length === tr.newDoc.lines - 1) return effect.value
    }
    if (!tr.docChanged) return value
    let start = 0
    const next: string[] = []
    tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
      const first = tr.startState.doc.lineAt(from).number - 1
      const last = tr.startState.doc.lineAt(to).number - 1
      if (first === last && inserted.lines === 1) return
      for (; start < first; start++) next.push(value[start])
      for (let i = 1; i < inserted.lines; i++) next.push(value[first] ?? value[first - 1] ?? '\n')
      start = last
    })
    return start || next.length ? next.concat(value.slice(start)) : value
  },
})

export function editorText(source: string) {
  return Text.of(source.split(/\r\n?|\n/))
}

const longLineLimit = 64 * 1024

export function hasLongLine(doc: Text, from = 1, to = doc.lines): boolean {
  if (doc.length <= longLineLimit) return false
  const lines = doc.iterLines(from, to + 1)
  while (!lines.next().done) if (lines.value.length > longLineLimit) return true
  return false
}

// Check the affected lines, including both sides of a removed newline.
// A normal edit must not scan every line of a multi-megabyte document.
export function longLinesAfterEdit(tr: Transaction, large: boolean): boolean {
  if (!tr.docChanged) return large
  const doc = tr.newDoc
  if (doc.length <= longLineLimit) return false
  let touchedWideLine = false
  let stillWide = false
  const affected = (text: Text, from: number, to: number) => {
    const start = text.lineAt(from)
    const end = text.lineAt(to)
    return end.to - start.from > longLineLimit && hasLongLine(text, start.number, end.number)
  }
  tr.changes.iterChangedRanges((from, to, nextFrom, nextTo) => {
    if (stillWide) return
    stillWide = affected(doc, nextFrom, nextTo)
    if (large && !touchedWideLine && !stillWide) touchedWideLine = affected(tr.startState.doc, from, to)
  })
  // A paste can redistribute text between lines while preserving the total
  // length and line count. Only rescan if a long line actually disappeared.
  return stillWide || (large && (!touchedWideLine || hasLongLine(doc)))
}

export function sourcePosition(source: string, offset: number): number {
  const end = Math.max(0, Math.min(offset, source.length))
  let pos = end
  for (let at = source.indexOf('\r\n'); at >= 0 && at < end; at = source.indexOf('\r\n', at + 2)) pos--
  return pos
}

export function currentEndings(state: EditorState) {
  return state.field(mixedEndings, false) ?? state.field(lineBreak, false) ?? '\n'
}

export function lineEndings(source: string, previous?: string | readonly string[]): Extension {
  const first = typeof previous === 'string' ? previous : source.match(/\r\n?|\n/)?.[0] ?? '\n'
  const mixed = previous ? typeof previous !== 'string' : first === '\n' ? source.includes('\r')
    : first === '\r' ? source.includes('\n') : /\r(?!\n)|(?<!\r)\n/.test(source)
  if (!mixed) return first === '\n' ? [] : lineBreak.init(() => first)
  return [
    mixedEndings.init(() => previous && typeof previous !== 'string' ? previous : source.match(/\r\n?|\n/g)!),
    invertedEffects.of(tr => {
      const old = tr.startState.field(mixedEndings)
      return old === tr.state.field(mixedEndings) ? [] : [restoreEndings.of(old)]
    }),
  ]
}

const lineBreak = StateField.define<string>({ create: () => '\n', update: previous => previous })

function rawPosition(state: EditorState, position: number, separator: string) {
  return separator.length === 1 ? position : position + state.doc.lineAt(position).number - 1
}

// A single keystroke in a large file must not flatten the entire document.
// Reuse unchanged string slices. Only mixed-EOL documents need a full join.
export function applyEdits(source: string, tr: Transaction): string {
  if (!tr.docChanged) return source
  const endings = tr.state.field(mixedEndings, false)
  if (endings) {
    let i = 0
    const text = tr.newDoc.toString()
    return text.replace(/\n/g, (_, offset: number) => {
      const separator = endings[i++] ?? '\n'
      // Clearing the text between a lone CR and a lone LF would silently
      // turn two line breaks into a single CRLF on disk. Keep the blank
      // line, and retain the original preference when the text returns.
      return separator === '\n' && endings[i - 2] === '\r' && text[offset - 1] === '\n' ? '\r\n' : separator
    })
  }
  const separator = tr.startState.field(lineBreak, false) ?? '\n'
  let result = '', start = 0
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    result += source.slice(start, rawPosition(tr.startState, from, separator)) + inserted.sliceString(0, inserted.length, separator)
    start = rawPosition(tr.startState, to, separator)
  })
  return result + source.slice(start)
}
