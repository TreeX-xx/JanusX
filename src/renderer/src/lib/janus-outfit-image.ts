export interface OutfitImage {
  blob: Blob
  poster: Blob
  duration: number
  accent?: string
}

// Sum frame delays for a single click/landing playback, regardless of the file's loop count.
function animationDuration(data: DataView, webp: boolean): number {
  let duration = 0
  let offset = webp ? 12 : 8
  while (offset + 12 <= data.byteLength) {
    const size = data.getUint32(offset + (webp ? 4 : 0), webp)
    const tag = data.getUint32(offset + (webp ? 0 : 4))
    const start = offset + 8
    if (start + size > data.byteLength) break
    if (webp && tag === 0x414e4d46 && size >= 16) { // WebP ANMF
      const ms = data.getUint16(start + 12, true) + data.getUint8(start + 14) * 65536
      duration += ms <= 10 ? 100 : ms
    } else if (!webp && tag === 0x6663544c && size === 26) { // APNG fcTL
      const ms = 1000 * data.getUint16(start + 20) / (data.getUint16(start + 22) || 100)
      duration += ms <= 10 ? 100 : ms
    }
    offset = start + size + (webp ? size % 2 : 4)
  }
  return duration
}

function accentColor(pixels: Uint8ClampedArray): string | undefined {
  const colors = new Map<number, number>()
  let bestColor: string | undefined
  let bestWeight = 0
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b, a] = pixels.subarray(i, i + 4)
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    if (a < 128 || chroma < 32) continue
    const bin = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4)
    const weight = (colors.get(bin) ?? 0) + chroma * a
    colors.set(bin, weight)
    if (weight > bestWeight) {
      bestWeight = weight
      bestColor = '#' + [r, g, b].map(n => n.toString(16).padStart(2, '0')).join('')
    }
  }
  return bestColor
}

export async function importOutfitImage(file: File): Promise<OutfitImage> {
  if (!file.size || file.size > 16 * 1024 * 1024) throw new Error('image')
  const bytes = await file.arrayBuffer()
  const data = new DataView(bytes)
  const webp = data.byteLength >= 12 && data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250
  const png = data.byteLength >= 8 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a
  if (!webp && !png) throw new Error('image')
  const blob = new Blob([bytes], { type: webp ? 'image/webp' : 'image/png' })
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('image')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { blob, poster: await canvas.convertToBlob({ type: 'image/png' }), duration: animationDuration(data, webp),
      accent: accentColor(context.getImageData(0, 0, canvas.width, canvas.height).data) }
  } finally { bitmap.close() }
}
