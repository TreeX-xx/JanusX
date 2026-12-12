// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { nativeImage, type NativeImage } from 'electron'
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { DesignCommandError, type ArtifactCommand } from './commands'

export async function projectFile(root: string, name: string) {
  const invalid = new DesignCommandError('Use a relative file path in an existing worktree directory.')
  if (!name || isAbsolute(name) || /[:\x00]/.test(name) || name.split(/[\\/]/).some(part => part === '..' || part.toLowerCase() === '.git') || ['.','..'].includes(basename(name))) throw invalid
  const directory = await realpath(join(root, dirname(name))).catch(() => { throw invalid })
  const path = join(directory, basename(name))
  const rel = relative(root, path)
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || rel.split(sep).some(part => part.toLowerCase() === '.git')) throw invalid
  return { path, file: rel.split(sep).join('/') }
}

// Embed only the captured pixels in a single PDF page at 96 CSS pixels per inch.
export function imagePdf(jpeg: Buffer, width: number, height: number) {
  const w = width * 0.75, h = height * 0.75
  const content = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Canvas Do Q'
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')]
  const offsets: number[] = []
  const length = () => chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  function object(dictionary: string, stream?: Buffer) {
    offsets.push(length())
    chunks.push(Buffer.from(offsets.length + ' 0 obj\n<< ' + dictionary + (stream ? ' /Length ' + stream.length : '') + ' >>\n'))
    if (stream) chunks.push(Buffer.from('stream\n'), stream, Buffer.from('\nendstream\n'))
    chunks.push(Buffer.from('endobj\n'))
  }
  object('/Type /Catalog /Pages 2 0 R')
  object('/Type /Pages /Kids [3 0 R] /Count 1')
  object(`/Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Canvas 4 0 R >> >> /Contents 5 0 R`)
  object(`/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, jpeg)
  object('', Buffer.from(content))
  const xref = length()
  const rows = offsets.map(offset => String(offset).padStart(10, '0') + ' 00000 n \n').join('')
  chunks.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${rows}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`))
  return Buffer.concat(chunks)
}

/** Compare like-sized Electron bitmaps. Mark changed pixels in magenta over a muted view. */
export function comparePixels(before: Buffer, after: Buffer, width: number, height: number, render: boolean) {
  const pixels = width * height
  if (before.length !== pixels * 4 || after.length !== before.length) throw new DesignCommandError('Incompatible bitmap dimensions.')
  if (!render && before.equals(after)) return { diff: undefined, changedPixels: 0, pixels, changedRatio: 0, bounds: null }
  const diff = render ? Buffer.allocUnsafe(after.length) : undefined
  const words = (bytes: Buffer) => bytes.byteOffset % 4 ? new Uint32Array(Uint8Array.from(bytes).buffer)
    : new Uint32Array(bytes.buffer, bytes.byteOffset, pixels)
  const a = words(before), b = words(after)
  let changedPixels = 0, left = width, top = height, right = -1, bottom = -1
  for (let y = 0, pixel = 0; y < height; y++) {
    const count = changedPixels
    for (let x = 0; x < width; x++, pixel++) {
      const changed = a[pixel] !== b[pixel]
      if (changed) {
        changedPixels++
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
      if (diff) {
        const i = pixel * 4
        const shade = 160 + Math.floor((after[i] + after[i + 1] + after[i + 2]) / 9)
        diff[i] = diff[i + 2] = changed ? 216 : shade
        diff[i + 1] = changed ? 20 : shade
        diff[i + 3] = 255
      }
    }
    if (changedPixels > count) {
      top = Math.min(top, y)
      bottom = y
    }
  }
  const bounds = changedPixels ? { x: left, y: top, width: right - left + 1, height: bottom - top + 1 } : null
  return { diff, changedPixels, pixels, changedRatio: changedPixels / pixels, bounds }
}

async function readBaseline(root: string, name: string, width: number, height: number) {
  const { path } = await projectFile(root, name)
  const invalid = new DesignCommandError('Use a regular worktree PNG up to 32 MiB as the baseline.')
  const stat = await lstat(path).catch(() => { throw invalid })
  if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw invalid
  const bytes = await readFile(path)
  if (bytes.length < 33 || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a' || bytes.toString('ascii', 12, 16) !== 'IHDR') throw invalid
  if (bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height)
    throw new DesignCommandError(`Baseline dimensions differ. Capture both versions at ${width}x${height}.`)
  const image = nativeImage.createFromBuffer(bytes)
  if (image.isEmpty()) throw invalid
  return image.toBitmap()
}

export async function canvasArtifact(root: string, command: ArtifactCommand, image: NativeImage, active: () => boolean) {
  const { width, height } = image.getSize()
  let result: Record<string, unknown> = { width, height }
  let bytes: Buffer
  if (command.action === 'compare') {
    const baseline = await readBaseline(root, command.baseline, width, height)
    const { diff, ...stats } = comparePixels(baseline, image.toBitmap(), width, height, !!command.output)
    result = { ...result, ...stats }
    if (!diff) return result
    bytes = nativeImage.createFromBitmap(diff, { width, height }).toPNG()
  } else {
    bytes = /\.pdf$/i.test(command.output) ? imagePdf(image.toJPEG(95), width, height)
      : /\.html$/i.test(command.output) ? imageHtml(image) : image.toPNG()
  }
  const { path, file } = await projectFile(root, command.output!)
  if (!active()) throw new DesignCommandError('Design session closed.')
  try { await writeFile(path, bytes, { flag: 'wx', mode: 0o600 }) }
  catch (error) {
    throw new DesignCommandError((error as NodeJS.ErrnoException).code === 'EEXIST'
      ? 'Output exists. Choose a new filename.' : 'Cannot write to the selected worktree folder.')
  }
  return { ...result, file, bytes: bytes.length }
}

export function imageHtml(image: NativeImage) {
  return Buffer.from('<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Design</title><style>body{margin:0}img{display:block;max-width:100%;margin:auto}</style>' +
    '<img alt="Design preview" src="data:image/png;base64,' + image.toPNG().toString('base64') + '"></html>')
}
