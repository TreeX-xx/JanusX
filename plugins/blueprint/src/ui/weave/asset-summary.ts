// weave:blueprint-knowledge-to-delivery
import { t } from '../i18n'

export type AssetSummary = { title?: string; text: string }

// A short plain-text excerpt, never HTML or a second Markdown renderer.
function plain(line: string) {
  return line.replace(/^\s*(?:#{1,6}|>|[-+*]|\d+[.)])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '').replace(/\*\*|__|~~|`/g, '').trim()
}

export function assetSummary(source: string, extension: string): AssetSummary {
  const start = source.slice(0, 4096).trim()
  if (extension === 'json' && source.length <= 128 * 1024) {
    try {
      const value = JSON.parse(source.trim())
      if (Array.isArray(value)) return { text: t('数组 · {0} 项', { 0: value.length }) }
      if (value && typeof value === 'object') {
        const keys = Object.keys(value)
        const fields = keys.slice(0, 5).join(', ') + (keys.length > 5 ? '…' : '')
        return { text: [t('{0} 个字段', { 0: keys.length }), fields].filter(Boolean).join(' · ') }
      }
    } catch { /* A partial or invalid JSON document still has a readable excerpt. */ }
  }
  if (extension !== 'md') return { text: start.replace(/\s+/g, ' ').slice(0, 240) }
  const markdown = start.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    .replace(/<!--[\s\S]*?-->/g, '').trim()
  const heading = markdown.match(/^#\s+([^\n]+)/)
  const title = heading && plain(heading[1].replace(/\s+#+$/, ''))
  const lines = markdown.slice(heading?.[0].length ?? 0).split(/\r?\n/)
  const paragraph: string[] = []
  for (const line of lines) {
    if (/^\s*(?:```|~~~)/.test(line)) break
    if (!line.trim() || /^#{1,6}\s/.test(line)) {
      if (paragraph.length) break
      continue
    }
    const text = plain(line)
    if (text) paragraph.push(text)
  }
  const text = paragraph.join(' ').slice(0, 240)
  // Prefer a complete opening sentence over a clipped fragment of the next one.
  const sentence = text.match(/^.*?(?:[。！？]|[.!?](?=\s|$))/)?.[0]
  return { title: title || undefined, text: sentence && sentence.length >= 14 ? sentence : text }
}
