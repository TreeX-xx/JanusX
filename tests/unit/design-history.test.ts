import { mkdtemp, mkdir, readFile, rename, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { collectFiles, designFiles } from '../../src/main/design/files'
import { editDesignPages, listDesigns, saveDesign, relinkDesign } from '../../src/main/design/library'
import { history, beginDesignTurn, endDesignTurn, watchDesign, unwatchDesign } from '../../src/main/design/history'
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
  await mkdir(join(root, '.private'))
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

it('keeps versions and boards with a renamed page without overwriting an existing history', async () => {
  const design = await designFiles(root, source)
  await saveDesign(root, source, 'Phone')
  await history(root, design, { action: 'boards', source, name: 'Mobile', settings: { theme: 'dark' } }, active)
  const old = await history(root, design, { action: 'checkpoint', source, name: 'First' }, active)
  if (!('id' in old) || !old.id) throw new Error('Checkpoint failed')
  const target = 'design/Phone/Dashboard.tsx'
  await rename(join(root, source), join(root, target))
  await relinkDesign(root, source, target)
  const moved = await designFiles(root, target)
  expect(await history(root, moved, { action: 'history', source: target }, active)).toMatchObject({
    versions: [{ id: old.id }], boards: [{ name: 'Mobile' }],
  })
  await writeFile(join(root, target), 'export default 2')
  const next = await history(root, moved, { action: 'checkpoint', source: target }, active)
  if (!('id' in next) || !next.id) throw new Error('Checkpoint failed')
  await history(root, moved, { action: 'restore', source: target, revision: old.id, expected: next.id }, active)
  expect(await readFile(join(root, target), 'utf8')).toContain("import './style.css'")
  await expect(readFile(join(root, source))).rejects.toMatchObject({code:'ENOENT'})
  await writeFile(join(root, source), 'export default 3')
  await history(root, design, { action: 'checkpoint', source }, active)
  await expect(relinkDesign(root, target, source)).rejects.toThrow('changed')
  expect(await listDesigns(root)).toMatchObject([{source:target}])
})

it('groups pages without nesting or source deletion and preserves them across a design rename', async () => {
  const target = 'design/Phone/More.tsx'
  await writeFile(join(root, target), 'export default 1')
  await saveDesign(root, source, 'Phone')
  const link = { operation: 'add', target, name: 'More' } as const
  await editDesignPages(root, source, link, active)
  await expect(editDesignPages(root, source, link, active)).rejects.toThrow()
  await expect(editDesignPages(root, source, { ...link, target: '../Shared.tsx' }, active)).rejects.toThrow()
  await saveDesign(root, target, 'More')
  await expect(editDesignPages(root, target, { ...link, target: source }, active)).rejects.toThrow()
  await editDesignPages(root, source, { operation: 'rename', target, name: 'Details' }, active)
  const renamed = await saveDesign(root, source, 'New phone')
  expect(renamed.pages).toEqual([{ source: target, name: 'Details' }])
  await editDesignPages(root, source, { operation: 'remove', target }, active)
  expect((await listDesigns(root)).find(entry => entry.source === source)?.pages).toBeUndefined()
  expect(await readFile(join(root, target), 'utf8')).toBe('export default 1')
})

it('groups managed edits at turn end, ignoring unrelated messages and unchanged turns', async () => {
  const design = await designFiles(root, source)
  const versions = async () => {
    const data = await history(root, design, { action: 'history', source }, active)
    return 'versions' in data ? data.versions : []
  }
  await watchDesign(root, source, 'preview', active, 'A')
  try {
    await vi.waitFor(async () => expect(await versions()).toHaveLength(1))
    beginDesignTurn('A', '[Design edit] More space\nfile reference')
    beginDesignTurn('B', 'Unrelated')
    await new Promise(done => setTimeout(done, 50))
    await writeFile(join(dir, 'style.css'), 'body { margin: 12px }')
    endDesignTurn('B')
    endDesignTurn('A')
    await vi.waitFor(async () => expect(await versions()).toMatchObject([{name:'More space',turn:expect.any(String)},{name:'Auto'}]))
    beginDesignTurn('A', 'Unrelated')
    endDesignTurn('A')
    await new Promise(done => setTimeout(done, 50))
    expect(await versions()).toHaveLength(2)
  } finally { unwatchDesign('preview') }
})
