// Note: .agents/notes/workbench/conversation/module.md
import type { Code } from 'mdast'

// CommonMark treats end-of-input as a valid fence end, even halfway through a stream.
// Match the actual closing line before handing a complete block to a renderer.
export function previewFence(node: Code, markdown: string) {
  const kind = node.lang?.toLowerCase()
  if (kind !== 'mermaid' && kind !== 'chart' && kind !== 'html') return
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined) return
  const fence = markdown.slice(start, end)
  const opening = /^(?:`{3,}|~{3,})/.exec(fence)?.[0]
  if (!opening) return
  const closing = /(?:^|\n) {0,3}(`{3,}|~{3,})[ \t]*\r?$/.exec(fence)?.[1]
  return { kind, ready: !!closing && closing.startsWith(opening) }
}

// Parse without creating a live DOM. The frame has no scripts, forms or network.
// Strip navigation separately since a sandboxed document can still navigate itself.
export async function htmlDocument(source: string, dark: boolean) {
  const { parse, serialize } = await import('parse5')
  const doc = parse(source)
  const blocked = new Set(['script', 'meta', 'base', 'link', 'iframe', 'frame', 'object', 'embed', 'portal', 'template', 'animate', 'set', 'animateTransform', 'animateMotion'])
  function clean(parent: import('parse5').DefaultTreeAdapterMap['parentNode'], depth: number) {
    if (depth > 100) throw new Error('depth')
    parent.childNodes = parent.childNodes.filter(child => {
      if (!('tagName' in child)) return true
      if (blocked.has(child.tagName)) return false
      child.attrs = child.attrs.filter(({ name }) =>
        !/^on/i.test(name) && !/^(href|action|formaction|target|ping|autofocus|srcdoc|srcset|contenteditable|download)$/i.test(name))
      clean(child, depth + 1)
      return true
    })
  }
  clean(doc, 0)
  const policy = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}"><style>:root{color-scheme:${dark ? 'dark' : 'light'}}body{font:14px system-ui;margin:16px;overflow-wrap:anywhere}img,svg{max-width:100%}</style>` + serialize(doc)
}
