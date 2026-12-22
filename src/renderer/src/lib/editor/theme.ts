import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { ThemeDefinition } from '../../../../shared/theme/definition'

// Theme changes only update the palette. Highlight spans and the editor's
// document, history, selection and search panel remain mounted.
export function editorColors({ editor, xterm, base }: ThemeDefinition): Record<string, string> {
  return {
    '--editor-bg': editor['editor.background'],
    '--editor-fg': editor['editor.foreground'],
    '--editor-line': editor['editor.lineHighlightBackground'],
    '--editor-cursor': editor['editorCursor.foreground'],
    '--editor-selection': editor['editor.selectionBackground'],
    '--editor-inactive': editor['editor.inactiveSelectionBackground'],
    '--editor-number': editor['editorLineNumber.foreground'],
    '--editor-current': editor['editorLineNumber.activeForeground'],
    '--editor-widget': editor['editorWidget.background'],
    '--editor-widget-text': editor['editorWidget.foreground'],
    '--editor-border': editor['editorWidget.border'],
    '--editor-hover': editor['toolbar.hoverBackground'],
    '--editor-field': editor['input.background'],
    '--editor-field-text': editor['input.foreground'],
    '--editor-field-border': editor['input.border'],
    '--editor-focus': editor.focusBorder,
    '--editor-option': editor['inputOption.activeBackground'],
    '--editor-option-text': editor['inputOption.activeForeground'],
    '--editor-option-border': editor['inputOption.activeBorder'],
    '--editor-match': editor['editor.findMatchBackground'],
    '--editor-match-border': editor['editor.findMatchBorder'],
    '--editor-match-other': editor['editor.findMatchHighlightBackground'],
    '--editor-add': editor['diffEditor.insertedLineBackground'],
    '--editor-remove': editor['diffEditor.removedLineBackground'],
    '--editor-add-word': editor['diffEditor.insertedTextBackground'],
    '--editor-remove-word': editor['diffEditor.removedTextBackground'],
    '--editor-add-gutter': editor['diffEditorGutter.insertedLineBackground'],
    '--editor-remove-gutter': editor['diffEditorGutter.removedLineBackground'],
    '--syntax-keyword': xterm.magenta,
    '--syntax-string': xterm.green,
    '--syntax-property': xterm.blue,
    '--syntax-literal': base === 'dark' ? xterm.yellow : xterm.red,
    '--syntax-type': xterm.cyan,
    '--syntax-comment': 'var(--shell-muted)',
  }
}

const style = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword, tags.operator], class: 'tok-keyword' },
  { tag: [tags.string, tags.regexp, tags.quote, tags.attributeValue, tags.url, tags.inserted], class: 'tok-string' },
  { tag: [tags.propertyName, tags.attributeName, tags.tagName, tags.definition(tags.variableName),
    tags.function(tags.variableName), tags.link], class: 'tok-property' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.name), tags.deleted], class: 'tok-literal' },
  { tag: [tags.typeName, tags.className, tags.namespace, tags.labelName], class: 'tok-type' },
  { tag: [tags.comment, tags.meta, tags.processingInstruction], class: 'tok-comment' },
  { tag: tags.heading, class: 'tok-heading' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
])

export const editorHighlighting = syntaxHighlighting(style)
const darkTheme = EditorView.theme({}, { dark: true })
export const editorScheme = (base: ThemeDefinition['base']) => base === 'dark' ? darkTheme : []
