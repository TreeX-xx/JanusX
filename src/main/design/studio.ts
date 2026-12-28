// weave:plugins-design-design-preview
import { nativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, relative } from 'node:path'
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { photoRecord, type CanvasData, type CreateCanvas, type PhotoRecord, type StudioAction } from '../../shared/design/studio'
import type { DesignEntry } from '../../shared/ipc/design'
import { designFolderName, isStandalone } from '../../shared/design/standalone'
import { designAsset, designCall } from './plugin'
import { canvasMarker, designFiles, digest, ensureFolder, inside, parseCanvas } from './files'
import { designSource } from './preview'
import { saveDesign } from './library'

const maxImage = 10 * 1024 * 1024
const imgPath = (id: string, format: string) => 'janusx-' + id + '.' + format
const encode = (data: CanvasData) => 'const content = ' + JSON.stringify(data) + ' // janusx-studio-v1'

async function atomic(path: string, content: string, valid: () => boolean = () => true) {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temp, content, { flag: 'wx' })
    if (!valid()) throw new Error('Design changed.')
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true })
  }
}

async function readLocal(file: string, max: number) {
  const info = await lstat(file)
  if (!info.isFile() || info.size > max || (await realpath(file)) !== file) throw new Error('Invalid design file.')
  return readFile(file)
}

async function addFile(target: string, bytes: Buffer) {
  try {
    await writeFile(target, bytes, { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await readLocal(target, maxImage)).equals(bytes)) throw error
  }
}

type Photo = { id: string; format: PhotoRecord['format']; bytes: Buffer }
function thumbnail(photo: Photo, preview?: Pick<PhotoRecord, 'width' | 'height' | 'src'>) {
  if (photo.format === 'webp') {
    if (
      !preview ||
      preview.width * preview.height > 60_000_000 ||
      preview.src.length > 1_000_000 ||
      !preview.src.startsWith('data:image/jpeg;base64,')
    )
      throw new Error('Invalid preview.')
    return preview
  }
  const image = nativeImage.createFromBuffer(photo.bytes)
  const { width, height } = image.getSize()
  if (image.isEmpty() || !width || !height || width * height > 60_000_000) throw new Error('Invalid or oversized image.')
  const thumb = Math.max(width, height) > 480 ? image.resize(width >= height ? { width: 480 } : { height: 480 }) : image
  return { width, height, src: 'data:image/jpeg;base64,' + thumb.toJPEG(87).toString('base64') }
}
const url = (photo: Photo) => 'data:image/' + photo.format + ';base64,' + photo.bytes.toString('base64')
const bundled = (id: string): Photo | null =>
  id === 'alpine' ? { id, format: 'png', bytes: designAsset('runtime/alpine.png') } : null

// Main owns paths. The panel only receives image IDs and pixels, never arbitrary file access.
export class DesignMedia {
  constructor(private readonly root: string) {}
  private record(id: string) {
    return join(this.root, id + '.json')
  }
  private async metadata(id: string) {
    const item = photoRecord.parse(JSON.parse((await readLocal(this.record(id), 1_500_000)).toString()))
    if (item.id !== id) throw new Error('Invalid image record.')
    return item
  }
  async image(id: string) {
    const sample = bundled(id)
    if (sample) return sample
    const { format } = await this.metadata(id)
    const bytes = await readLocal(join(this.root, imgPath(id, format)), maxImage)
    if (digest(bytes) !== id) throw new Error('Image changed.')
    return { id, format, bytes }
  }
  async reference(id: string) {
    const photo = await this.image(id)
    const path = join(this.root, imgPath(id, photo.format))
    if (bundled(id)) {
      await mkdir(this.root, { recursive: true })
      await addFile(path, photo.bytes)
    }
    return path
  }
  async list() {
    const names = await readdir(this.root).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const list: PhotoRecord[] = []
    for (const file of names)
      if (/^[a-f0-9]{64}\.json$/.test(file)) {
        const record = await this.metadata(file.slice(0, -5)).catch(() => null)
        if (record) list.push(record)
      }
    return list.sort((a, b) => b.created - a.created)
  }
  async store(action: Extract<StudioAction, { type: 'import' }>) {
    const bytes = Buffer.from(action.data.slice(action.data.indexOf(',') + 1), 'base64')
    const format = action.data.startsWith('data:image/png;')
      ? 'png'
      : action.data.startsWith('data:image/jpeg;')
        ? 'jpeg'
        : 'webp'
    if (
      !bytes.length ||
      bytes.length > maxImage ||
      !(format === 'png'
        ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
        : format === 'jpeg'
          ? bytes[0] === 255 && bytes[1] === 216
          : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    )
      throw new Error('Invalid image.')
    const id = digest(bytes)
    await mkdir(this.root, { recursive: true })
    const existing = await this.metadata(id).catch(() => undefined)
    const item: PhotoRecord = existing ?? {
      id,
      name: action.name,
      format,
      created: action.origin?.created || Date.now(),
      origin: action.origin,
      asset: !action.origin,
      favorite: false,
      designs: [],
      ...thumbnail({ id, format, bytes }, action.preview),
    }
    if (!action.origin) item.asset = true
    else if (!item.origin) item.origin = action.origin
    await addFile(join(this.root, imgPath(id, format)), bytes)
    await atomic(this.record(id), JSON.stringify(item))
    return item
  }
  async change(action: Extract<StudioAction, { type: 'favorite' | 'link' }>) {
    const item = await this.metadata(action.id)
    if (action.type === 'favorite') item.favorite = action.value
    else {
      item.asset = true
      item.designs = [...new Set([...item.designs, action.source])]
    }
    await atomic(this.record(item.id), JSON.stringify(item))
    return item
  }
  async full(id: string) {
    return url(await this.image(id))
  }
}

export async function copyToDesign(dir: string, photo: Photo) {
  await ensureFolder(dir, join(dir, 'assets'))
  await addFile(join(dir, 'assets', imgPath(photo.id, photo.format)), photo.bytes)
}
async function writeMedia(dir: string, photo: Photo | undefined, hero: boolean) {
  if (photo) await copyToDesign(dir, photo)
  if (hero) await copyToDesign(dir, { id: 'lake', format: 'webp', bytes: designAsset('runtime/lake.webp') })
}

function component(name: string, hero: boolean, photo?: Photo) {
  const data: CanvasData = {
    layout: hero ? 'hero' : 'sheet',
    image: photo?.id ?? null,
    format: photo?.format ?? null,
    text: {
      brand: '山野旅行',
      label: 'ALPINE JOURNAL   /   01',
      heading: hero ? '去山里，见天地' : '',
      subtitle: '穿过云海与杉林，走一段属于自己的路。',
      action: '探索路线',
      category: '旅行手记',
      detail: '详情',
      fact0: '18.6 km',
      fact1: '3 天 2 夜',
      fact2: '6 – 9 月',
    },
  }
  return (JSON.parse(designAsset('runtime/studio.json').toString()) as string)
    .replace('/* STUDIO_CONTENT */', () => encode(data) + '\nconst title = ' + JSON.stringify(name))
    .replace('/* STUDIO_STYLES */', () => JSON.stringify(designAsset('runtime/web-page.css').toString()))
}

export async function createCanvas(root: string, file: string | undefined, request: CreateCanvas, media: DesignMedia) {
  const hero = request.kind === 'page'
  const image = request.kind === 'blank' ? undefined : await media.image(request.image || 'alpine')
  const source = component(request.name, hero, image)
  if (request.parent) {
    const entry = await designCall<DesignEntry & { folder: string }>('library.create', {
      parent: request.parent,
      name: request.name,
      starter: source,
    })
    await writeMedia(entry.folder, image, hero)
    return entry
  }
  if (!file || !inside(root, file) || (await realpath(dirname(file))) !== dirname(file))
    throw new Error('Invalid design location.')
  const path = relative(root, file)
  if (
    await lstat(file).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e
    })
  )
    throw new Error('EEXIST')
  await writeMedia(dirname(file), image, hero)
  await writeFile(file, source, { flag: 'wx' })
  return saveDesign(root, await designSource(root, path), request.name)
}
export function suggestedName(name: string) {
  return designFolderName(name) + '.tsx'
}

const changes = new Set<string>()
export async function canvasFile(
  root: string,
  source: string,
  request: Extract<StudioAction, { type: 'read' | 'edit' }>,
  media: DesignMedia,
  active: () => boolean,
) {
  if (!isStandalone(source) && !source.endsWith('.tsx')) return null
  const { directory, entry } = await designFiles(root, source)
  const file = join(directory, entry)
  if (basename(file) !== entry || !active()) throw new Error('Design changed.')
  const original = await readLocal(file, 4 * 1024 * 1024)
  const state = parseCanvas(original.toString())
  if (request.type === 'read') return state
  if (!state || changes.has(file) || request.revision !== state.revision)
    throw new Error('Design changed. Reopen the canvas and retry.')
  changes.add(file)
  try {
    const { change } = request
    if (change.field === 'photo') {
      const image = change.value ? await media.image(change.value) : undefined
      if (image) await copyToDesign(directory, image)
      state.data.image = image?.id ?? null
      state.data.format = image?.format ?? null
    } else state.data.text[change.field] = change.value
    const next = original.toString().replace(canvasMarker, () => encode(state.data))
    if (!original.equals(await readLocal(file, 4 * 1024 * 1024)) || !active())
      throw new Error('Design changed. Reopen the canvas and retry.')
    await atomic(file, next, active)
    return { data: state.data, revision: digest(next) }
  } finally {
    changes.delete(file)
  }
}
