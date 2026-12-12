import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { collectFiles, designFiles } from '../../src/main/design/files'
import { history } from '../../src/main/design/history'
import { libraryAction } from '../../src/main/design/library-actions'

vi.mock('../../src/main/storage/service', () => ({  workspaceStateStore: () => ({
  withDesignDirectory: (root: string, _write: boolean, visit: (dir: string) => unknown) => visit(join(root, '.private')),
})}))
vi.mock('../../src/main/design/plugin', () => ({}))
vi.mock('../../src/main/design/render', () => ({}))
let root: string, dir: string
const source = 'design/Phone/Main.tsx'
const active = () => true
beforeEach(async () => {
  root = await mkdtemp(join(await realpath(tmpdir()), 'design-version-'))
  dir = join(root, 'design', 'Phone')
  await mkdir(dir, { recursive: true })
  await writeFile(join(root, 'Shared.tsx'), 'export default 1')
  await writeFile(join(root, source), "import './style.css'\nimport Foo from '../../Shared'\nexport default Foo")
  await writeFile(join(dir, 'style.css'), 'body{color:red}')
})
afterEach(() => rm(root, { force: true, recursive: true }))

it('tracks only reachable local files and preserves uncommitted external edits on a stale restore', async () => {
  const design = await designFiles(root, source)
  const take = async () => {
    const result = await history(root, design, { action: 'checkpoint', source }, active)
    if (!('id' in result) || !result.id) throw new Error('Missing checkpoint')
    return result.id
  }
  const red = await take()
  expect(await take()).toBe(red)
  await writeFile(join(dir, 'style.css'), 'body{color:blue}')
  const blue = await take()
  expect(await history(root, design, { action: 'diff', source, from: red, to: blue }, active)).toMatchObject({
    changes: [{ file: 'style.css', kind: 'modified', patch: expect.stringContaining('+body{color:blue}') }],
  })
  const restore = (expected: string, revision: string) => history(root, design, { action: 'restore', source, revision, expected }, active)
  await writeFile(join(dir, 'style.css'), 'body{color:green}')
  await expect(restore(blue, red)).rejects.toThrow('changed')
  const green = await take()
  await expect(restore(blue, red)).rejects.toThrow('changed')
  const restored = await restore(green, red)
  expect(await readFile(join(dir, 'style.css'), 'utf8')).toBe('body{color:red}')
  if (!('id' in restored) || !restored.id) throw new Error('Missing recovery version')
  await restore(restored.id, green)
  expect(await readFile(join(dir, 'style.css'), 'utf8')).toBe('body{color:green}')
  expect(await readFile(join(root, 'Shared.tsx'), 'utf8')).toBe('export default 1')
})

it('does not copy shared imports, secrets, symlinks or unrelated siblings into delivery folders', async () => {
  await writeFile(join(dir, 'Unused.tsx'), 'not part of design')
  await writeFile(join(dir, '.env'), 'secret')
  await symlink(join(root, 'Shared.tsx'), join(dir, 'Linked.tsx'))
  await writeFile(join(root, source), "import './Linked'\nimport './style.css'\nimport Foo from '../../Shared'\nexport default Foo")
  const files = await collectFiles(await designFiles(root, source))
  expect([...files.files.keys()]).toEqual(['Main.tsx', 'style.css'])
  expect(files.external).toContain('../../Shared')
  const bundle = (output: string) => libraryAction(root, 'test', { action: 'bundle', source, output }, active)
  await expect(bundle('../external')).rejects.toThrow('relative')
  expect(await bundle('package')).toMatchObject({ entry: 'package/Main.tsx', files: 2 })
  await expect(bundle('package')).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readFile(join(root, 'package', 'style.css'), 'utf8')).toBe('body{color:red}')
})

it('stores board settings by design, replaces a named board, and rejects stale sessions', async () => {
  const design = await designFiles(root, source)
  for (const theme of ['dark', 'light'] as const) await history(root, design, { action: 'boards', source, name: 'Preview', settings: { theme } }, active)
  expect(await history(root, design, { action: 'boards', source }, active)).toEqual({ boards: [{ name: 'Preview', settings: { theme: 'light' } }] })
  await expect(history(root, design, { action: 'boards', source, name: 'Preview', remove: true }, () => false)).rejects.toThrow()
  expect(await history(root, design, { action: 'boards', source, name: 'Preview', remove: true }, active)).toEqual({ boards: [] })
})
