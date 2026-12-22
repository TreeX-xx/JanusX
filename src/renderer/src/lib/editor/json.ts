import { format, printParseErrorCode, visit } from 'jsonc-parser'
import type { Diagnostic } from '@codemirror/lint'
import { batchEdits, type BatchOptions } from './edit-batch'

export type JsonStyle = 'property' | 'string' | 'literal' | 'comment'
export type JsonToken = { from: number; to: number; style: JsonStyle }
type Highlight = (from: number, length: number, style: JsonStyle) => void

export function jsonErrors(source: string, comments: boolean, mark?: Highlight): Diagnostic[] {
  const errors: Diagnostic[] = []
  try {
    visit(source, {
      onObjectProperty: mark && ((_value, from, length) => mark(from, length, 'property')),
      onLiteralValue: mark && ((value, from, length) => mark(from, length, typeof value === 'string' ? 'string' : 'literal')),
      onComment: mark && ((from, length) => mark(from, length, 'comment')),
      onError(code, offset, length) {
        const from = Math.min(offset, Math.max(0, source.length - 1))
        errors.push({ from, to: Math.min(source.length, from + Math.max(1, length)),
          severity: 'error', source: comments ? 'JSONC' : 'JSON', message: printParseErrorCode(code) })
        if (errors.length >= 100) throw new RangeError()
      },
    }, { disallowComments: !comments, allowTrailingComma: comments })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    if (errors.length === 0) errors.push({ from: 0, to: 0, severity: 'error', message: 'JSON nesting limit exceeded' })
  }
  return errors
}

// Use token-level edits so formatting keeps JSONC comments and large integer literals.
export function jsonFormatEdits(source: string, range?: { offset: number; length: number }, options?: BatchOptions) {
  return batchEdits(source, format(source, range, { insertSpaces: true, tabSize: 2, eol: '\n' }), options)
}
