import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { collectFiles, designFiles, parseCanvas } from '../../src/main/design/files'
import { DesignMedia, canvasFile, createCanvas } from '../../src/main/design/studio'
import { studioAction } from '../../src/shared/design/studio'

vi.mock('electron', () => ({ nativeImage: {} }))
vi.mock('../../src/main/design/plugin', () => ({
  designAsset(path: string) {
    if (path === 'runtime/studio.json')
      return Buffer.from(JSON.stringify(readFileSync('plugins/design/template/studio.txt', 'utf8')))
    return readFileSync(path.replace('runtime/', 'plugins/design/template/'))
  },
}))
vi.mock('../../src/main/design/library', () => ({ saveDesign: vi.fn() }))
let root: string, file: string, media: DesignMedia
const source = 'design/Home.tsx'
const lease = randomUUID()
const active = () => true
beforeEach(async () => {
  root = await mkdtemp(join(await realpath(tmpdir()), 'design-studio-'))
  await mkdir(join(root, 'design'))
  file = join(root, source)
  media = new DesignMedia(join(root, 'media'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

it('collects template assets with each version and refuses to overwrite external edits', async () => {
  await createCanvas(root, file, { type: 'create', name: '首页', kind: 'page' }, media)
  const initial = await readFile(file, 'utf8')
  const { files } = await collectFiles(await designFiles(root, source))
  expect([...files.keys()].sort()).toEqual(['Home.tsx', 'assets/janusx-alpine.png', 'assets/janusx-lake.webp'])
  expect(parseCanvas(initial)?.data.image).toBe('alpine')
  const previous = await canvasFile(root, source, { type: 'read', lease }, media, active)
  const edit = {
    type: 'edit',
    lease,
    revision: previous!.revision,
    change: { field: 'heading', value: '新的标题 "$&"\n$1' },
  } as const
  const newer = initial + '\n// external\n'
  await writeFile(file, newer)
  await expect(canvasFile(root, source, edit, media, active)).rejects.toThrow(/changed/)
  expect(await readFile(file, 'utf8')).toBe(newer)
  const updated = await canvasFile(root, source, { ...edit, revision: parseCanvas(newer)!.revision }, media, active)
  expect(updated!.data.text.heading).toBe(edit.change.value)
  expect(await readFile(file, 'utf8')).toMatch(/\/\/ external\n$/)
  await expect(canvasFile(root, source, { ...edit, revision: updated!.revision }, media, () => false)).rejects.toThrow(/changed/)
})

it('keeps unrelated designs and existing files intact and accepts only local media IDs', async () => {
  const custom = 'export default () => <h1>My page</h1>'
  await writeFile(file, custom)
  expect(await canvasFile(root, source, { type: 'read', lease }, media, active)).toBeNull()
  await expect(createCanvas(root, file, { type: 'create', name: '首页', kind: 'page' }, media)).rejects.toThrow('EEXIST')
  expect(await readFile(file, 'utf8')).toBe(custom)
  expect(studioAction.safeParse({ type: 'photo', id: '../../elsewhere' }).success).toBe(false)
  await expect(media.store({ type: 'import', name: 'invalid', data: 'data:image/png;base64,AAAA' })).rejects.toThrow(
    'Invalid image',
  )
})

it('preserves originals, favorite status and design links when an image arrives twice', async () => {
  const bytes = await readFile('plugins/design/template/lake.webp')
  const request = {
    type: 'import',
    name: 'lake',
    data: 'data:image/webp;base64,' + bytes.toString('base64'),
    preview: { width: 1296, height: 432, src: 'data:image/jpeg;base64,/9j/2Q==' },
  } as const
  const { id } = await media.store(request)
  await media.change({ type: 'favorite', id, value: true })
  await media.change({ type: 'link', id, source })
  await media.store(request)
  const reopened = new DesignMedia(join(root, 'media'))
  expect(await reopened.list()).toMatchObject([{ id, favorite: true, asset: true, designs: [source] }])
  expect(await reopened.full(id)).toBe(request.data)
  await createCanvas(root, file, { type: 'create', name: '湖', kind: 'image', image: id }, reopened)
  expect((await readFile(join(root, 'design/assets', 'janusx-' + id + '.webp'))).equals(bytes)).toBe(true)
})
