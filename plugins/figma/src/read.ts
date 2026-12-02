import { designReference, type DesignResult } from './design'

interface Layer {
  id: string
  name: string
  type: string
  characters?: string
  absoluteBoundingBox?: { width: number; height: number }
  layoutMode?: string
  itemSpacing?: number
  cornerRadius?: number
  style?: { fontFamily?: string; fontSize?: number }
  fills?: Array<{ type: string; visible?: boolean; color?: { r: number; g: number; b: number } }>
  children?: Layer[]
}
interface FileResponse {
  name: string
  thumbnailUrl?: string
  document?: Layer
  nodes?: Record<string, { document: Layer } | null>
}

async function bytes(response: Response, limit: number) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('invalid-response')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) {
        await reader.cancel()
        throw new Error('too-large')
      }
      chunks.push(value)
    }
    return Buffer.concat(chunks)
  } finally { reader.releaseLock() }
}

function describe(root: Layer) {
  const lines: string[] = []
  function visit(node: Layer, level: number) {
    if (lines.length >= 65) return
    if (lines.length === 64) { lines.push('…'); return }
    const box = node.absoluteBoundingBox
    const rgb = node.fills?.find(paint => paint.visible !== false && paint.type === 'SOLID')?.color
    const fill = rgb && '#' + [rgb.r, rgb.g, rgb.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
    const details = [node.type, box && Math.round(box.width) + ' × ' + Math.round(box.height),
      node.layoutMode, node.itemSpacing !== undefined && 'gap ' + node.itemSpacing,
      node.cornerRadius !== undefined && 'radius ' + node.cornerRadius, fill, node.style?.fontFamily,
      node.style?.fontSize && node.style.fontSize + 'px', node.characters?.slice(0, 100)].filter(Boolean).join(' · ')
    lines.push('  '.repeat(level) + node.name.slice(0, 120) + ' — ' + details)
    for (const child of node.children ?? []) visit(child, level + 1)
  }
  visit(root, 0)
  return lines.join('\n')
}

function imageHost(host: string) {
  return host.endsWith('.figma.com') || host.endsWith('.figmausercontent.com')
    || /^s3[.-][a-z0-9-]+\.amazonaws\.com$/.test(host)
    || /^figma[-a-z0-9]*\.s3[.-](?:[a-z0-9-]+\.)?amazonaws\.com$/.test(host)
}

export async function readDesign(link: string, token: string, signal: AbortSignal, request = fetch): Promise<DesignResult> {
  const ref = designReference(link)
  async function json<T>(path: string): Promise<T> {
    const response = await request('https://api.figma.com/v1/' + path, {
      headers: { 'X-Figma-Token': token }, redirect: 'error', signal,
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(({ 401: 'access-denied', 403: 'access-denied', 404: 'not-found', 429: 'rate-limit' } as Record<number, string>)[response.status] ?? 'figma-error')
    }
    return JSON.parse((await bytes(response, 4 * 1024 * 1024)).toString('utf8')) as T
  }
  const filePath = 'files/' + ref.fileKey
  const id = ref.nodeId && encodeURIComponent(ref.nodeId)
  const version = ref.version ? '&version=' + ref.version : ''
  const file = await json<FileResponse>((id ? filePath + '/nodes?ids=' + id + '&depth=3' : filePath + '?depth=2') + version)
  const root = ref.nodeId ? file.nodes?.[ref.nodeId]?.document : file.document
  if (!root) throw new Error('not-found')
  const result: DesignResult = { url: ref.url, file: file.name, selected: root.name, outline: describe(root), preview: null }
  // Keep the readable design when Figma cannot render a layer or its temporary image expires.
  try {
    let image = file.thumbnailUrl
    if (ref.nodeId) {
      const rendered = await json<{ images: Record<string, string | null> }>('images/' + ref.fileKey + '?ids=' + id + '&format=png&scale=0.5' + version)
      image = rendered.images[ref.nodeId] ?? undefined
    }
    if (image) {
      const url = new URL(image)
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password && imageHost(url.hostname)) {
        const response = await request(url, { redirect: 'error', signal })
        const type = response.headers.get('content-type')?.split(';')[0]
        if (response.ok && ['image/png', 'image/jpeg', 'image/webp'].includes(type ?? '')) {
          result.preview = 'data:' + type + ';base64,' + (await bytes(response, 1024 * 1024)).toString('base64')
        } else await response.body?.cancel()
      }
    }
  } catch { signal.throwIfAborted() }
  return result
}
