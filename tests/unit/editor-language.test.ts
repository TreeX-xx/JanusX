import { EditorState } from '@codemirror/state'
import { language, syntaxTree } from '@codemirror/language'
import { describe, expect, it } from 'vitest'
import { getEditorLanguage } from '../../src/renderer/src/lib/file-utils'
import { allowsComments, loadLanguage, syntaxErrors } from '../../src/renderer/src/lib/editor/language'

async function source(path: string, doc = '') {
  const extensions = await loadLanguage(getEditorLanguage(path), path)
  return EditorState.create({ doc, extensions })
}

describe('file-local syntax support', () => {
  it('loads a parser for each source family named in the file classifier', async () => {
    for (const suffix of [
      'ts', 'tsx', 'cts', 'mts', 'js', 'jsx', 'cjs', 'mjs', 'py', 'rs', 'md', 'html',
      'json', 'jsonc', 'yaml', 'xml', 'ini', 'toml', 'go', 'rb', 'java', 'c', 'cpp',
      'sh', 'ps1', 'bat', 'cmd', 'css', 'scss', 'less', 'sql', 'graphql', 'gql', 'prisma',
    ]) {
      const path = 'working copy/TEST.' + suffix.toUpperCase()
      expect((await source(path)).facet(language), path).toBeTruthy()
    }
  })

  it('respects the requested INI grammar, special names and literal plain text', async () => {
    const parser = async (path: string) => (await source(path)).facet(language)?.parser
    expect(await parser('app.cfg')).toBe(await parser('app.ini'))
    expect(await parser('Dockerfile.dev')).toBeTruthy()
    expect(await parser('CMakeLists.txt')).toBeTruthy()
    expect(await parser('example.custom')).toBeUndefined()
    expect(await parser('example.log')).toBeUndefined()
  })

  it('preserves language distinctions for modules, JSX and JSONC', async () => {
    expect(allowsComments('C:/repo/tsconfig-base.json')).toBe(true)
    expect(allowsComments('jsconfig.dev.json')).toBe(true)
    expect(allowsComments('package.json')).toBe(false)
    // <span>ok</span> is ambiguous for a recovering TS parser (prefix cast
    // followed by a comparison). A self-closing element requires JSX.
    const jsx = 'const view = <span title="ok" />'
    expect(syntaxErrors(await source('view.tsx', jsx))).toEqual([])
    expect(syntaxErrors(await source('view.ts', jsx))).not.toEqual([])
    expect(syntaxErrors(await source('invalid.cts', 'export const n: number = ;'))).not.toEqual([])
    expect(syntaxTree(await source('ok.mts', 'export const n: number = 42')).length).toBeGreaterThan(0)
  })
})
