import type { Edit } from 'jsonc-parser'

export const individualEditLimit = 128
export type TextEdit = { from: number; to: number; insert: string }
export interface BatchOptions {
  /** Sorted selection endpoints in the original document. */
  positions?: number[]
  mixed?: boolean
}

// Applying thousands of separate changes to one minified line repeatedly
// copies the remaining text. Keep sparse changes precise. Combine dense ones
// in a single forward pass, without spanning a cursor or a mixed line ending.
export function batchEdits(source: string, edits: Edit[], { positions = [], mixed = false }: BatchOptions = {}): TextEdit[] {
  if (edits.length <= individualEditLimit) return edits.map(({ offset, length, content }) => ({ from: offset, to: offset + length, insert: content }))
  const changes: TextEdit[] = []
  let cursor = 0
  let lineEnd = -1
  for (let index = 0; index < edits.length;) {
    const from = edits[index].offset
    while (cursor < positions.length && positions[cursor] < from) cursor++
    if (mixed && from > lineEnd) {
      const end = source.indexOf('\n', from)
      lineEnd = end === -1 ? source.length : end
    }
    const limit = Math.min(positions[cursor] ?? Infinity, mixed ? lineEnd + 1 : Infinity)
    let to = from
    const parts: string[] = []
    do {
      const { offset, length, content } = edits[index++]
      parts.push(source.slice(to, offset), content)
      to = offset + length
    } while (index < edits.length && edits[index].offset + edits[index].length < limit)
    changes.push({ from, to, insert: parts.join('') })
  }
  return changes
}
