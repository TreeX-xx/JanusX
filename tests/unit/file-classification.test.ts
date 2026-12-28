import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { FileTypeIcon } from '../../src/renderer/src/components/FileTypeIcon'
import { FileTreeItem } from '../../src/renderer/src/components/FileExplorerTool'
import {
  classifyFile,
  getExtension,
  getFileName,
  type FileClassification,
  type FileSemanticKind,
} from '../../src/renderer/src/lib/file-classification'
import { resolveFilePresentation } from '../../src/renderer/src/lib/file-presentation'
import {
  getFileViewType,
  getEditorLanguage,
} from '../../src/renderer/src/lib/file-utils'
import type { FileNode, GitFileChange } from '../../src/renderer/src/types'

const commonProps = {
  workspacePath: 'C:\\workspace',
  depth: 0,
  expanded: false,
  expandedPaths: new Set<string>(),
  fileChangeMap: new Map<string, GitFileChange>(),
  changedDirs: new Map<string, { count: number; additions: boolean; deletions: boolean }>(),
  onSelect: vi.fn(),
  onToggleDirectory: vi.fn(),
  onOpenFile: vi.fn(),
  onMoveFile: vi.fn(),
  onOpenContextMenu: vi.fn(),
}

function renderTreeItemMarkup(node: FileNode, overrides: Record<string, unknown> = {}) {
  return renderToStaticMarkup(createElement(FileTreeItem, {
    ...commonProps,
    node,
    activeFilePath: null,
    fileChange: null,
    ...overrides,
  }))
}

function expectClassification(
  path: string,
  semanticKind: FileSemanticKind,
  viewerType: FileClassification['viewerType'],
  editorLanguage: string | null,
) {
  expect(classifyFile(path)).toEqual({ semanticKind, viewerType, editorLanguage })
}

describe('file classification', () => {
  it('resolves directories before names and extensions', () => {
    expect(classifyFile('src/photo.png', 'directory')).toEqual({
      semanticKind: 'folder',
      viewerType: null,
      editorLanguage: null,
    })
  })

  it('classifies language, markup, data and image extensions case-insensitively', () => {
    expectClassification('src/App.TSX', 'typescript', 'code', 'typescriptreact')
    expectClassification('index.mjs', 'javascript', 'code', 'javascript')
    expectClassification('worker.CJS', 'javascript', 'code', 'javascript')
    expectClassification('tool.py', 'python', 'code', 'python')
    expectClassification('main.rs', 'rust', 'code', 'rust')
    expectClassification('main.go', 'code', 'code', 'go')
    expectClassification('README.MD', 'markdown', 'markdown', 'markdown')
    expectClassification('index.HTML', 'code', 'html', 'html')
    expectClassification('icon.SVG', 'image', 'image', null)
    expectClassification('parts/housing.STL', 'document', 'stl', null)
    expectClassification('settings.json', 'data', 'code', 'json')
    expectClassification('config.YAML', 'data', 'code', 'yaml')
    expectClassification('table.csv', 'data', 'code', 'plaintext')
  })

  it.each(['WeBM', 'Mp4', 'MOV', 'm4v', 'mkv', 'AVI'])('opens .%s as a video, including on remote workspaces', extension => {
    const path = `录屏/demo.${extension}`
    expectClassification(path, 'video', 'video', null)
    expectClassification(`janusx-workspace://one/project/demo%20%231.${extension}`, 'video', 'video', null)
    expect(getFileViewType(path + '.txt')).toBe('code')
  })

  it('prioritizes special full names, dotfiles and lock files', () => {
    for (const path of [
      'Dockerfile',
      'Dockerfile.dev',
      'Makefile',
      'GNUMakefile',
      'Justfile',
      '.env',
      '.env.local',
      '.gitignore',
      '.gitattributes',
      '.editorconfig',
    ]) {
      expectClassification(path, 'config', 'code', 'plaintext')
    }

    expectClassification('package.json', 'config', 'code', 'json')
    expectClassification('tsconfig.json', 'config', 'code', 'json')
    expectClassification('tsconfig.build.json', 'config', 'code', 'json')
    expectClassification('tsconfig-base.json', 'config', 'code', 'json')
    expectClassification('tsconfig.custom-client.json', 'config', 'code', 'json')
    expectClassification('my-tsconfig.json', 'data', 'code', 'json')
    expectClassification('package-lock.json', 'config', 'code', 'json')
    expectClassification('pnpm-lock.yaml', 'config', 'code', 'yaml')
    expectClassification('Cargo.lock', 'config', 'code', 'plaintext')
    expectClassification('Pipfile.lock', 'config', 'code', 'plaintext')
    expectClassification('uv.lock', 'config', 'code', 'plaintext')
  })

  it('handles multi-suffix, readable text and honest binary fallbacks', () => {
    expectClassification('types.d.ts', 'typescript', 'code', 'typescript')
    expectClassification('bundle.tar.gz', 'archive', 'binary', null)
    expectClassification('notes.txt', 'document', 'code', 'plaintext')
    expectClassification('CHANGELOG', 'document', 'code', 'plaintext')
    expectClassification('manual.docx', 'document', 'binary', null)
    expectClassification('payload.wasm', 'binary', 'binary', null)
    expectClassification('unknown.custom', 'document', 'code', 'plaintext')
    expectClassification('no-extension', 'document', 'code', 'plaintext')
  })

  it('keeps database and archive presentation distinct while using Binary Viewer', () => {
    const database = classifyFile('cache.sqlite3')
    const archive = classifyFile('source.7z')

    expect(database).toEqual({ semanticKind: 'database', viewerType: 'binary', editorLanguage: null })
    expect(archive).toEqual({ semanticKind: 'archive', viewerType: 'binary', editorLanguage: null })
    expect(resolveFilePresentation(database)).toMatchObject({ iconKind: 'database', colorToken: 'storage' })
    expect(resolveFilePresentation(archive)).toMatchObject({ iconKind: 'archive', colorToken: 'storage' })
  })
})

describe('file utility compatibility', () => {
  it('preserves the existing public viewer and editor categories for extensions not covered by classifyFile', () => {
    // Extensions already exercised through classifyFile are omitted here; this
    // test guards the special full-name / unknown-fallback paths only.
    expect(getFileViewType('CMakeLists.txt')).toBe('code')
    expect(getFileViewType('toolchain.cmake')).toBe('code')
    expect(getFileViewType('startup.s')).toBe('code')
    expect(getFileViewType('unknown.bin')).toBe('binary')

    expect(getEditorLanguage('unknown.bin')).toBe('plaintext')
  })

  it('keeps path helpers case-safe and basename-scoped', () => {
    expect(getFileName('C:\\workspace\\src\\App.TSX')).toBe('App.TSX')
    expect(getExtension('C:\\workspace.name\\src\\App.TSX')).toBe('.tsx')
    expect(getExtension('.gitignore')).toBe('.gitignore')
  })
})

describe('semantic file icon', () => {
  it('renders a local currentColor shape from presentation without changing the label channel', () => {
    const presentation = resolveFilePresentation(classifyFile('src/App.tsx'))
    const markup = renderToStaticMarkup(createElement(FileTypeIcon, { presentation }))

    expect(markup).toContain('data-file-kind="typescript"')
    expect(markup).toContain('stroke="currentColor"')
    expect(markup).toContain('TS')
    expect(markup).not.toContain('App.tsx')
  })

  it('wires production file rows to semantic icons without merging selection, name and Git channels', () => {
    const typeScriptNode = {
      name: 'App.tsx',
      path: 'src/App.tsx',
      type: 'file',
    } as FileNode
    const databaseNode = {
      name: 'cache.sqlite3',
      path: 'data/cache.sqlite3',
      type: 'file',
    } as FileNode
    const gitChange = {
      path: 'src/App.tsx',
      status: 'M',
      staged: false,
      additions: 18,
      deletions: 4,
    } as GitFileChange

    const activeMarkup = renderTreeItemMarkup(typeScriptNode, {
      activeFilePath: typeScriptNode.path,
      fileChange: gitChange,
    })
    const defaultMarkup = renderTreeItemMarkup(databaseNode)
    const ignoredMarkup = renderTreeItemMarkup({ ...databaseNode, isGitIgnored: true })

    // 选中/忽略状态通过 data-attribute 表达,视觉样式由 CSS module 按属性选择器渲染
    expect(activeMarkup).toContain('data-file-kind="typescript"')
    expect(activeMarkup).toContain('data-selected="true"')
    expect(activeMarkup).toContain('data-git-status="M"')
    expect(activeMarkup).toContain('data-git-additions')
    expect(activeMarkup).toContain('>+18</span>')
    expect(activeMarkup).toContain('data-git-deletions')
    expect(activeMarkup).toContain('>−4</span>')
    expect(activeMarkup.indexOf('data-file-kind="typescript"')).toBeLessThan(
      activeMarkup.indexOf('data-git-status="M"'),
    )
    expect(defaultMarkup).toContain('data-file-kind="database"')
    expect(defaultMarkup).toContain('data-selected="false"')
    const fileNameTag = defaultMarkup.match(/<span[^>]*data-file-name="cache\.sqlite3"[^>]*>/)?.[0]
    expect(fileNameTag).toBeDefined()
    expect(fileNameTag).not.toContain('style=')
    expect(defaultMarkup).not.toContain('data-git-status=')
    expect(defaultMarkup).not.toContain('data-git-ignored')
    expect(ignoredMarkup).toContain('data-git-ignored="true"')
  })

  it('renders a new file with additions only and suppresses zero deletions', () => {
    const node = { name: 'NewPanel.tsx', path: 'src/NewPanel.tsx', type: 'file' } as FileNode
    const change = {
      path: node.path,
      status: '??',
      staged: false,
      additions: 126,
      deletions: 0,
    } as GitFileChange
    const markup = renderTreeItemMarkup(node, {
      fileChange: change,
      fileChangeMap: new Map([[node.path, change]]),
    })

    expect(markup).toContain('>+126</span>')
    expect(markup).not.toContain('data-git-deletions')
    expect(markup).not.toContain('>−0</span>')
  })

  it('keeps exceptional file status symbols distinct from line counts', () => {
    const node = { name: 'renamed.bin', path: 'src/renamed.bin', type: 'file' } as FileNode
    const change = {
      path: node.path,
      status: 'R',
      staged: true,
      additions: null,
      deletions: null,
    } as GitFileChange
    const markup = renderTreeItemMarkup(node, {
      fileChange: change,
      fileChangeMap: new Map([[node.path, change]]),
    })

    expect(markup).toContain('data-git-status="R"')
    expect(markup).toContain('>R</span>')
    expect(markup).not.toContain('>BIN</span>')
  })

  it('marks folders with a file count and addition and deletion dots', () => {
    const folderNode = { name: 'src', path: 'src', type: 'directory' } as FileNode

    const dirtyMarkup = renderTreeItemMarkup(folderNode, {
      changedDirs: new Map([['src', { count: 2, additions: true, deletions: true }]]),
    })
    const cleanMarkup = renderTreeItemMarkup(folderNode)

    expect(dirtyMarkup).toContain('data-git-dirty')
    expect(dirtyMarkup).toContain('>2</span>')
    expect(dirtyMarkup).toContain('data-has-additions="true"')
    expect(dirtyMarkup).toContain('data-has-deletions="true"')
    expect(dirtyMarkup).not.toContain('data-git-status=')
    expect(cleanMarkup).not.toContain('data-git-dirty')
  })
})
