import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { compilePreviewStyles, previewStyles } from '../../plugins/design/runtime/preview-styles.mjs'

it('reuses styles for matching worktree inputs and falls back when the pipeline changes', async () => {
  const original = process.cwd()
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-preview-styles-'))
  try {
    const renderer = join(root, 'src/renderer/src')
    const file = join(renderer, 'styles/globals.css')
    const source = join(renderer, 'View.tsx')
    const bundled = join(root, 'bundled.json')
    const previous = join(root, 'previous.json')
    await mkdir(join(renderer, 'styles'), { recursive: true })
    await symlink(resolve(original, 'node_modules'), join(root, 'node_modules'), 'junction')
    await writeFile(join(root, 'package.json'), '{}')
    await writeFile(join(root, 'tailwind.config.js'), "module.exports = { content: ['./src/renderer/**/*.{html,tsx,ts,css}'] }")
    await writeFile(join(root, 'postcss.config.js'), 'module.exports = { plugins: { tailwindcss: {} } }')
    await writeFile(file, '@tailwind utilities;')
    await writeFile(source, 'export const space = "pl-[91px]"')
    process.chdir(root) // Tailwind resolves its project's content globs from the runner cwd.
    const seed = await compilePreviewStyles(root)
    expect(seed?.css).toContain('91px')
    await writeFile(bundled, JSON.stringify(seed))
    const remember = vi.fn()
    const load = (last?: string) => previewStyles(root, bundled, last, remember).load.call({ addWatchFile: vi.fn() }, file.replaceAll('\\', '/'))
    expect(await load()).toBe(seed.css)
    expect(remember).not.toHaveBeenCalled()

    await writeFile(join(renderer, 'More.tsx'), 'export const space = "pl-[132px]"')
    expect(await load()).toContain('132px')
    const local = remember.mock.calls[0][0]
    await writeFile(previous, JSON.stringify(local))
    remember.mockClear()
    expect(await load(previous)).toBe(local.css)
    expect(remember).not.toHaveBeenCalled()

    await writeFile(join(root, 'postcss.config.js'), 'module.exports = { plugins: {} }')
    expect(await load(previous)).toBeUndefined()
    expect(remember).not.toHaveBeenCalled()
  } finally {
    process.chdir(original)
    await rm(root, { recursive: true, force: true })
  }
})
