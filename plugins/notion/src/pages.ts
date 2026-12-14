export type Page = { id: string; title: string; url: string }
export type Preview = Page & { text: string; truncated: boolean }
export type Publication = { title: string; content: string; parent: Page; ticket: string }

export function pageId(value: unknown): string {
  if (typeof value !== 'string') throw new Error('invalid-page')
  let input = value.trim()
  if (/^https:\/\//i.test(input)) {
    const url = new URL(input)
    if (url.username || url.password || url.port || !/(^|\.)notion\.(so|site|com)$/.test(url.hostname)) throw new Error('invalid-page')
    input = url.pathname.replace(/\/$/, '').split('/').pop() ?? ''
    input = input.match(/(?:^|-)([a-f\d]{32}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i)?.[1] ?? ''
  }
  if (!/^(?:[a-f\d]{32}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12})$/i.test(input)) throw new Error('invalid-page')
  return input.replaceAll('-', '').toLowerCase()
}

function clean(text: string) {
  return Array.from(text).filter(c => /[\t\n\r]/.test(c) || !/\p{Cc}/u.test(c)).join('')
}
function page(value: unknown, fallback?: Page): Page {
  if (!value || typeof value !== 'object') throw new Error('invalid-page')
  const data = value as Record<string, unknown>
  const id = pageId(data.id ?? data.url ?? fallback?.id)
  if (fallback && id !== fallback.id) throw new Error('invalid-page')
  const title = typeof data.title === 'string' ? clean(data.title).trim().slice(0, 240) : ''
  return { id, title: title || fallback?.title || id, url: 'https://www.notion.so/' + id }
}

export function searchResults(value: unknown): Page[] {
  const items = Array.isArray(value) ? value : (value as { results?: unknown })?.results
  if (!Array.isArray(items)) throw new Error('format')
  const pages = new Map<string, Page>()
  for (const item of items) {
    if (item?.type && item.type !== 'page') continue
    try {
      const result = page(item)
      pages.set(result.id, result)
    } catch { continue }
    if (pages.size === 30) break
  }
  return [...pages.values()]
}

export function preview(value: unknown, id: string): Preview {
  const data = value as { text?: unknown; content?: unknown; truncated?: boolean }
  const text = typeof value === 'string' ? value : data?.text ?? data?.content
  if (typeof text !== 'string') throw new Error('format')
  const ref = page(typeof value === 'string' ? {} : value, { id, title: id, url: '' })
  const content = text.match(/<content>\s*([\s\S]*?)\s*<\/content>/)?.[1] ?? text
  return { ...ref, text: clean(content.slice(0, 30_000)), truncated: Boolean(data?.truncated || content.length > 30_000) }
}

export function createdPage(value: unknown): Page {
  const data = value as { pages?: unknown[]; results?: unknown[] }
  return page((Array.isArray(value) ? value[0] : data?.pages?.[0] ?? data?.results?.[0]) ?? value)
}

export function publicationContent(content: unknown, format: unknown) {
  if (typeof content !== 'string' || !content.trim() || content.length > 30_000) throw new Error('invalid-content')
  if (format === 'markdown') return content.trim()
  if (format !== 'mermaid') throw new Error('invalid-content')
  const code = content.trim().replace(/^```mermaid[ \t]*\r?\n([\s\S]*?)\r?\n```$/i, '$1')
  if (!code.trim() || code.includes('```')) throw new Error('invalid-content')
  return '```mermaid\n' + code + '\n```'
}
