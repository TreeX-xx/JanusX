import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile, cp } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { StandaloneLibrary } from '../../plugins/design/src/standalone-library'
import { designDestination } from '../../src/shared/design/standalone'

let root: string
let library: StandaloneLibrary
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(),'independent-design-'))
  library = new StandaloneLibrary(join(root,'registry'))
})
afterEach(() => rm(root,{ recursive: true, force: true }))

it('reserves a new folder exclusively and leaves pre-existing files intact', async () => {
  const attempts = await Promise.allSettled([library.create(root,'Page'), library.create(root,'Page')])
  expect(attempts.filter(item => item.status === 'fulfilled')).toHaveLength(1)
  const [entry] = await library.list()
  expect(await readFile(await library.file(entry.source),'utf8')).toContain('Page')
  await mkdir(join(root,'Used'))
  await writeFile(join(root,'Used','keep.txt'),'keep')
  await expect(library.create(root,'Used')).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readFile(join(root,'Used','keep.txt'),'utf8')).toBe('keep')
  expect(designDestination('C:\\Documents','CON')).toBe('C:\\Documents\\Design-CON')
})

it('keeps an identity across relocation, refuses another folder and forgets only the record', async () => {
  const entry = await library.create(root,'Original')
  const other = await library.create(root,'Other')
  await expect(library.register(other.folder,entry.source)).rejects.toThrow('DESIGN_WRONG_FOLDER')
  const copy = join(root,'Copy')
  await cp(entry.folder,copy,{ recursive:true })
  await expect(library.register(copy)).rejects.toThrow('DESIGN_DUPLICATE_FOLDER')
  const moved = join(root,'Moved')
  await rename(entry.folder,moved)
  await expect(library.resolve(entry.source)).rejects.toThrow('DESIGN_SOURCE_MISSING')
  expect(await library.register(moved,entry.source)).toMatchObject({ source: entry.source,name:'Original' })
  await library.remove(entry.source)
  expect(await library.register(moved)).toMatchObject({ source:entry.source })
  await rm(join(moved,'App.tsx'))
  await symlink(join(other.folder,'App.tsx'),join(moved,'App.tsx'))
  await expect(library.resolve(entry.source)).rejects.toThrow('DESIGN_SOURCE_MISSING')
  await expect(library.remove('janusx-design:../escape')).rejects.toThrow()
})

it('links independent pages by stable ID, and detaches them without deleting either folder', async () => {
  const first = await library.create(root, 'Main')
  const second = await library.create(root, 'Other')
  await library.pages(first.source, { operation: 'add', target: second.source, name: 'Details' })
  const moved = join(root,'Moved')
  await rename(first.folder, moved)
  expect((await library.register(moved)).pages).toEqual([{source:second.source,name:'Details'}])
  await library.remove(second.source)
  expect((await library.resolve(first.source)).pages).toBeUndefined()
  expect(await readFile(join(second.folder, 'App.tsx'),'utf8')).toContain('Other')
})
