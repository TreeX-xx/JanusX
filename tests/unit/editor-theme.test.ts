import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getThemeDefinition, listThemeDefinitions } from '../../src/shared/theme/registry'
import { editorColors } from '../../src/renderer/src/lib/editor/theme'

const readSource = (path: string) => readFileSync(resolve(__dirname, '../../src/renderer/src', path), 'utf8')

describe('editor theme', () => {
  it('uses the active palette for selection, controls, syntax and line numbers', () => {
    for (const theme of listThemeDefinitions()) {
      const palette = editorColors(theme)
      expect(palette).toMatchObject({
        '--editor-bg': theme.editor['editor.background'],
        '--editor-selection': theme.editor['editor.selectionBackground'],
        '--editor-field': theme.editor['input.background'],
        '--editor-number': theme.editor['editorLineNumber.foreground'],
        '--editor-option-border': theme.editor['inputOption.activeBorder'],
        '--editor-match': theme.editor['editor.findMatchBackground'],
        '--syntax-keyword': theme.xterm.magenta,
        '--syntax-string': theme.xterm.green,
      })
      for (const [name, color] of Object.entries(palette)) expect(color, name).toBeTruthy()
    }
    expect(editorColors(getThemeDefinition('planche'))).toMatchObject({
      '--editor-bg': '#EFE4C5', '--editor-cursor': '#D43D2A',
    })
    expect(editorColors(getThemeDefinition('not-a-theme'))).toEqual(editorColors(getThemeDefinition('dark')))
  })

  it('uses restrained full-line diff colors and stronger local changes', () => {
    for (const theme of listThemeDefinitions()) {
      const palette = editorColors(theme)
      for (const change of ['add', 'remove']) {
        const lineAlpha = parseInt(palette['--editor-' + change].slice(7), 16)
        const textAlpha = parseInt(palette['--editor-' + change + '-word'].slice(7), 16)
        expect(lineAlpha).toBeGreaterThan(0)
        expect(lineAlpha).toBeLessThan(textAlpha)
        expect(textAlpha).toBeLessThan(128)
      }
    }
  })

  it('shares the same editor surface for source, markdown, HTML and configuration', () => {
    for (const viewer of ['FileViewerContent', 'viewers/MarkdownViewer', 'viewers/HtmlViewer', 'ProjectConfigForm/JsonEditor']) {
      expect(readSource('components/' + viewer + '.tsx')).toContain('<CodeEditor')
    }
    expect(readSource('components/viewers/EditorSurface.tsx')).toContain('editorColors(theme)')
  })
})

describe('file viewer diff routing', () => {
  it('keeps markdown and html viewers while passing the baseline into their editor pane', () => {
    const source = readSource('components/FileViewerContent.tsx')

    expect(source).not.toContain("['code', 'markdown', 'html'].includes(file.viewType)")
    expect(source).toMatch(/<MarkdownViewer[\s\S]*?originalContent=\{diffOriginalContent\}/)
    expect(source).toMatch(/<HtmlViewer[\s\S]*?originalContent=\{diffOriginalContent\}/)
  })
})
