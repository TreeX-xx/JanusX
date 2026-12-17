import { describe, expect, it } from 'vitest'
import { build, type BuildOptions } from 'esbuild'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

// Note: downloadable Blueprint code must leave the host bundle — see .agents/notes/blueprint/blueprint-official-plugin.md

const ROOT = resolve(import.meta.dirname, '../..')

const MAIN: BuildOptions = { entryPoints: ['src/main/index.ts'], platform: 'node' }
const BACKEND: BuildOptions = { entryPoints: ['src/main/workspace/backend-entry.ts'], platform: 'node' }
const RENDERER: BuildOptions = {
  entryPoints: ['src/renderer/src/main.tsx'],
  outdir: 'artifacts/host-boundary-renderer',
  platform: 'browser',
  loader: { '.css': 'empty', '.module.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl' },
}

/** Bundle inputs actually compiled into an entry, normalized to repository-relative POSIX paths. */
async function bundleInputs(options: BuildOptions): Promise<string[]> {
  const result = await build({
    absWorkingDir: ROOT,
    bundle: true,
    write: false,
    metafile: true,
    packages: 'external',
    format: 'esm',
    logLevel: 'silent',
    plugins: [{ name: 'vite-imports', setup(builder) {
      builder.onResolve({ filter: /\?raw$/ }, args => {
        const specifier = args.path.slice(0, -4)
        const path = specifier.startsWith('.') ? resolve(args.resolveDir, specifier) : createRequire(args.importer).resolve(specifier)
        return { path, namespace: 'raw-text' }
      })
      builder.onLoad({ filter: /.*/, namespace: 'raw-text' }, args => ({ contents: readFileSync(args.path, 'utf8'), loader: 'text' }))
      // Vite copies these assets and exports their runtime paths. They do not
      // introduce code into the host graph inspected by this boundary test.
      builder.onResolve({ filter: /\?asset$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -6)), external: true }))
    } }],
    ...options,
  })
  return Object.keys(result.metafile!.inputs).map(input => input.replaceAll('\\', '/')).sort()
}

const pluginSources = (inputs: string[]) => inputs.filter(input => input.startsWith('plugins/blueprint/'))
const hostBlueprintSources = (inputs: string[]) =>
  inputs.filter(input => /^src\/(?:main|renderer\/src)\/.*blueprint/i.test(input) && /\.[cm]?[jt]sx?$/.test(input))

/*
 * Ratchet: the residual Blueprint sources each host entry still compiles in (2026-10-26 baseline).
 * New entries fail the test. When a cleanup step removes a dependency, delete it here in the same
 * change; the exact match also fails until the list is shrunk, so progress cannot silently regress.
 */
const RESIDUAL = {
  main: { plugin: [], host: ['src/main/ipc/blueprint-review-handlers.ts', 'src/main/plugins/legacy-blueprint.ts'] },
  backend: { plugin: [], host: ['src/main/plugins/legacy-blueprint.ts'] },
  renderer: { plugin: [], host: [] },
}

it('keeps shared Note tools independent of host and Blueprint business code', async () => {
  const inputs = await bundleInputs({ entryPoints: ['packages/note-tools/src/index.ts'], platform: 'node' })
  expect(inputs.filter(input => !input.startsWith('packages/note-tools/'))).toEqual([])
})

it('builds the application without the legacy Blueprint review, suggestions or maintenance runtime', async () => {
  const inputs = await bundleInputs(MAIN)
  const business = inputs.filter(input =>
    /^(?:plugins\/blueprint\/src\/main\/(?:blueprint\/(?:review|suggestions)\/|janus\/maintenance\/(?:service|native-service|native-models|proposal-context|blueprint-tools|dispatch-brief)\.)|src\/main\/(?:blueprint\/review\/|janus\/maintenance\/|janus\/analyzer\.))/.test(input),
  )
  expect(business).toEqual([])
  expect(inputs).toContain('src/main/harness/service.ts')
}, 30_000)

it('builds the renderer without loading retired Blueprint stores or business views', async () => {
  const inputs = await bundleInputs(RENDERER)
  expect(inputs.filter(input =>
    /^(?:plugins\/blueprint\/src\/renderer\/|src\/renderer\/src\/(?:stores\/(?:blueprint(?:-maintenance|-review)?|note-repair)\.|services\/blueprint(?:-review|-loading)?\.|components\/blueprint\/Blueprint(?:View|Workbench)\.))/.test(input),
  )).toEqual([])
  expect(inputs).toContain('src/renderer/src/features/workspace/useWorkspaceBootstrap.ts')
  expect(inputs).toContain('src/renderer/src/stores/note-chat.ts')
}, 30_000)

describe('residual Blueprint sources compiled into host entries only shrink', () => {
  for (const [name, options] of [['main', MAIN], ['backend', BACKEND], ['renderer', RENDERER]] as const) {
    it(name, async () => {
      const inputs = await bundleInputs(options)
      expect(pluginSources(inputs), `${name}: plugins/blueprint sources`).toEqual([...RESIDUAL[name].plugin].sort())
      expect(hostBlueprintSources(inputs), `${name}: host blueprint sources`).toEqual([...RESIDUAL[name].host].sort())
    }, 30_000)
  }
})

// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
it('keeps personal memory engines and views out of every desktop entry', async () => {
  for (const entry of [MAIN, BACKEND, RENDERER, { entryPoints: ['src/preload/index.ts'], platform: 'node' } as BuildOptions]) {
    const inputs = await bundleInputs(entry)
    expect(inputs.filter(path => path.startsWith('plugins/personal-profile/')
      || /src\/renderer\/src\/components\/(?:knowledge\/|PersonalMemorySettingsPanel)/.test(path)
      || (path.startsWith('src/main/knowledge/') && !path.endsWith('/constants.ts')))).toEqual([])
  }
}, 30000)
