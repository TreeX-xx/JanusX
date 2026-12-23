import { describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { checkPackageBoundary, parseFilesList, validateFilePatterns, validatePackagedPluginEntries } from '../../scripts/check-package-boundary.mjs'

const files = [
  'package.json', 'LICENSE', 'NOTICE', 'TRADEMARKS.md', 'scripts/design-preview.mjs',
  'out/main/**/*', 'out/preload/**/*', 'out/renderer/**/*', '!resources/officecli{,/**/*}',
  '!**/*.map', '!**/*.jxp', '!**/bundled-plugins{,/**/*}', 'node_modules/ai/**/*',
]
const yamlLines = files.map(pattern => '  - ' + JSON.stringify(pattern))

function filesYaml(lines: string[]): string {
  return ['files:', ...lines, 'asarUnpack:', '  - node_modules/node-pty/**/*'].join('\n')
}

describe('package boundary parser', () => {
  it('accepts the shipping rules including nested module exclusions', () => {
    const config = readFileSync(new URL('../../electron-builder.yml', import.meta.url), 'utf8')
    expect(() => validateFilePatterns(parseFilesList(config))).not.toThrow()
  })

  it('accepts comments, blanks and quoted patterns', () => {
    const yaml = filesYaml(['', '  # runtime renderer assets', ...yamlLines])
    expect(parseFilesList(yaml)).toEqual(files)
    expect(() => validateFilePatterns(files)).not.toThrow()
  })

  it.each(['**/*', 'node_modules/**/*', 'node_modules/@scope/**/*', '.weave/**/*', '.npmrc',
    'src', 'out/**/*', 'out/preview/**/*', 'scripts/performance/**/*', 'packages/**/*',
    'plugins/blueprint/dist/**/*', '!resources/other{,/**/*}', '!**/*.{map,cjs}'])(
    'rejects broadened or unrelated patterns (%s)', pattern => {
      expect(() => validateFilePatterns([...files, pattern])).toThrow(/Unexpected/)
    },
  )

  it.each(files)('requires %s', pattern => {
    expect(() => validateFilePatterns(files.filter(item => item !== pattern))).toThrow(/Missing/)
  })

  it('rejects duplicate entries', () => {
    const yaml = filesYaml([...yamlLines, yamlLines[0]])

    expect(() => validateFilePatterns(parseFilesList(yaml))).toThrow(/duplicate entries/)
  })

  it('rejects duplicate top-level files keys', () => {
    const yaml = `${filesYaml(yamlLines)}\nfiles:\n  - out`

    expect(() => parseFilesList(yaml)).toThrow(/Duplicate top-level files key/)
  })

  it('rejects unsupported sequence content instead of truncating', () => {
    const yaml = filesYaml(['  - path: out/main/**'])

    expect(() => parseFilesList(yaml)).toThrow(/Unsupported files sequence content/)
  })
})

describe('downloadable plugin package boundary', () => {
  it('rejects source, vendor and runtime payloads in the assembled archive', () => {
    for (const path of ['plugins/blueprint/src/main/service.ts', '/plugins/blueprint/vendor/dependency.tgz',
      '\\plugins\\blueprint\\dist\\service.cjs', 'node_modules/@janusx/blueprint/dist/ui/main.js',
      'node_modules/@xyflow/react/package.json', 'node_modules/@xyflow/system/dist/esm/index.js']) {
      expect(() => validatePackagedPluginEntries(['out/main/index.js', path])).toThrow(/Downloadable plugin files/)
    }
    expect(() => validatePackagedPluginEntries(['out/main/plugin-mcp.js', 'out/main/chunks/plugin-runtime.js',
      'node_modules/@janusx/plugin-sdk/package.json', 'node_modules/@janus-agent/harness-node/dist/index.js'])).not.toThrow()
  })
})

describe('package output contract', () => {
  it('checks the declared main and bin entries, including a renamed MCP entry', () => {
    const root = mkdtempSync(join(tmpdir(), 'janusx-boundary-'))
    const write = (path: string, content: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content)
    }
    try {
      write('electron-builder.yml', filesYaml(yamlLines))
      write('package.json', JSON.stringify({ main: 'out/main/index.js', bin: { mcp: 'out/main/plugin-mcp.js' }, dependencies: { ai: '3.4.33', '@janusx/llm-core': 'file:packages/llm-core' } }))
      write('packages/llm-core/package.json', JSON.stringify({ peerDependencies: { ai: '3.4.33' }, devDependencies: { ai: '3.4.33' } }))
      write('tsconfig.json', '{}')
      for (const path of ['out/main/index.js', 'out/main/plugin-mcp.js', 'out/preload/index.cjs', 'out/renderer/index.html']) write(path, '')
      expect(() => checkPackageBoundary(root)).not.toThrow()
      write('out/main/lazy.js', "export const open = () => import('react-dom/client')")
      expect(() => checkPackageBoundary(root)).toThrow(/Unexpected external dependency react-dom/)
      write('out/main/lazy.js', "export const open = () => import('ai')")
      expect(() => checkPackageBoundary(root)).not.toThrow()
      rmSync(join(root, 'out/main/plugin-mcp.js'))
      expect(() => checkPackageBoundary(root)).toThrow('out/main/plugin-mcp.js')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
})
