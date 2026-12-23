import { createElement, Fragment, type ReactNode } from 'react'
import { Button, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { useConversationImagePreview } from './ConversationImagePreview'

// weave:workbench-conversation-clips
const reply = '[data-side-source="reply"]'
const controls = 'button, input, textarea, select, summary, [contenteditable], [role="button"]'
const ignored = controls + ', [aria-hidden="true"], [role="status"], svg, iframe, style, script, figcaption'
const semantic = new Set('p h1 h2 h3 h4 h5 h6 strong b em i del code pre blockquote ol ul li br hr thead tbody tr td th'.split(' '))

export interface ConversationClip {
  id: string
  item: string
  turn: string
  block: number
  lastBlock: number
  start: number
  end: number
  time?: string
  text: string
  images: number[]
  excerpt: ReactNode
  context: { source: string; images: string[]; blocks: ReactNode[] }
}

function element(node: Node) {
  return node instanceof Element ? node : node.parentElement
}

export function selectedReply(range: Range) {
  const node = element(range.commonAncestorContainer)
  const owner = node?.closest<HTMLElement>(reply)
  if (owner && (node?.closest('.chat-markdown') || node?.closest('figure')?.querySelector('img'))) return owner
}

export function clipObject(target: EventTarget | null) {
  if (!(target instanceof Element) || !target.closest(reply)) return
  const image = target.closest<HTMLImageElement>('.chat-markdown img, figure img')
  if (image?.complete && image.naturalWidth) return image
  return target.closest<HTMLTableElement>('.chat-markdown table') ?? undefined
}

export function quickClipTarget(target: EventTarget | null) {
  const object = clipObject(target)
  if (object instanceof HTMLImageElement) return object
  if (!(target instanceof Element) || target.closest(controls + ', a, pre, [draggable="true"]')) return
  return object ?? target.closest<HTMLElement>(reply + ' .chat-markdown li, ' + reply + ' .chat-markdown > :is(p, blockquote, h1, h2, h3, h4, h5, h6)')
}

export function clipRange(block: HTMLElement) {
  const range = document.createRange()
  if (block.matches('img, table')) range.selectNode(block)
  else range.selectNodeContents(block)
  return range
}

function ClipPicture({ src, alt }: { src: string; alt: string }) {
  const { open, preview } = useConversationImagePreview()
  const { t } = useTranslation('terminal')
  return createElement(Fragment, null, createElement(Button, {
    variant: 'plain', 'aria-label': t('conversation.images.preview'),
    onClick: event => open(src, alt, event.currentTarget),
  }, createElement('img', { src, alt, referrerPolicy: 'no-referrer' })), preview)
}

// Copy semantic content only. A rendered image may be inside a preview button.
// Retain its resolved asset, never the surrounding actions, links or live DOM.
function copy(node: Node, key: number, range?: Range): ReactNode {
  if (range && !range.intersectsNode(node)) return null
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent?.slice(range?.startContainer === node ? range.startOffset : 0,
      range?.endContainer === node ? range.endOffset : undefined)
  }
  if (!(node instanceof HTMLElement)) return null
  if (node instanceof HTMLImageElement) {
    const src = node.currentSrc || node.getAttribute('src')
    if (!src || !/^(data:image\/|blob:|https?:)/i.test(src)) return null
    return createElement(ClipPicture, { key, src, alt: node.alt })
  }
  if (node.matches(ignored)) {
    const image = node.matches('button') && node.querySelector('img')
    return image ? copy(image, key, range) : null
  }
  const children = Array.from(node.childNodes, (child, i) => copy(child, i, range))
  const name = node.localName
  if (name === 'table') return createElement(ScrollArea, { key, axis: 'x', className: 'md-table-wrap' },
    createElement('table', null, children))
  if (name === 'td' || name === 'th') {
    const align = node.style.textAlign
    return createElement(name, { key, style: { textAlign: align }, scope: name === 'th' ? 'col' : undefined }, children)
  }
  if (!semantic.has(name)) return children
  return createElement(name, { key }, children.length ? children : undefined)
}

function blocksOf(owner: HTMLElement) {
  return Array.from(owner.querySelectorAll<HTMLElement>('.chat-markdown > *, figure'))
    .filter(node => node.closest(reply) === owner && !node.parentElement?.closest('.chat-markdown > *'))
}

function blockCopy(block: HTMLElement, key: number, range?: Range) {
  const body = copy(block, key, range)
  return semantic.has(block.localName) || block.matches('.md-table-wrap') ? body : createElement('div', { key }, body)
}

function offset(block: Element, node: Node, index: number, fallback: number) {
  if (!block.contains(node)) return fallback
  const before = document.createRange()
  before.selectNodeContents(block)
  before.setEnd(node, index)
  return before.toString().length
}

// One native selection is one removable excerpt, even across Markdown blocks.
// Include the whole table when the selection ends inside a cell so column
// headers, alignment and rows stay meaningful in the narrower reading pane.
export function captureClip(selection: Range, host: HTMLElement, existing: ConversationClip[]): ConversationClip | undefined {
  const owner = selectedReply(selection)
  const item = owner?.dataset.sideItem, turn = owner?.dataset.sideTurn
  if (!owner || !item || !turn || !host.contains(owner)) return
  const blocks = blocksOf(owner)
  const range = selection.cloneRange()
  const firstTable = element(range.startContainer)?.closest('table')
  const lastTable = element(range.endContainer)?.closest('table')
  const onlyNode = range.startContainer === range.endContainer && range.endOffset === range.startOffset + 1
    ? range.startContainer.childNodes[range.startOffset] : undefined
  const singleImage = onlyNode instanceof HTMLImageElement ? onlyNode : undefined
  if (!singleImage) {
    if (firstTable) range.setStartBefore(firstTable)
    if (lastTable) range.setEndAfter(lastTable)
  }
  const selected = blocks.filter(block => range.intersectsNode(block))
  if (!selected.length) return
  const pictures = Array.from(owner.querySelectorAll<HTMLImageElement>('.chat-markdown img, figure img'))
  const images = pictures.flatMap((image, i) => range.intersectsNode(image) ? [i] : [])
  const text = range.toString()
  if (!text.trim() && !images.length) return
  const first = selected[0], last = selected[selected.length - 1]
  const source = blocks.map(node => node.textContent).join('\n')
  const urls = pictures.map(image => image.currentSrc || image.src)
  const context = existing.find(clip => clip.item === item && clip.turn === turn && clip.context.source === source
    && urls.length === clip.context.images.length && urls.every((url, i) => url === clip.context.images[i]))?.context
    ?? { source, images: urls, blocks: blocks.map((node, i) => blockCopy(node, i)) }
  return {
    id: crypto.randomUUID(), item, turn, block: blocks.indexOf(first), lastBlock: blocks.indexOf(last),
    start: offset(first, range.startContainer, range.startOffset, 0),
    end: offset(last, range.endContainer, range.endOffset, last.textContent?.length ?? 0),
    time: owner.querySelector('time')?.dateTime, text, images, context,
    excerpt: singleImage ? copy(singleImage, 0) : selected.map((node, i) => blockCopy(node, i, range)),
  }
}

export function sameClip(a: ConversationClip, b: ConversationClip) {
  return a.item === b.item && a.turn === b.turn && a.block === b.block && a.lastBlock === b.lastBlock
    && a.start === b.start && a.end === b.end && a.text === b.text && a.images.length === b.images.length
    && a.images.every((index, i) => index === b.images[i] && a.context.images[index] === b.context.images[index])
}

// Do not retain the snapshot in the virtualizer after its clip is removed.
export function clipLocator({ item, turn, block }: ConversationClip) {
  const selector = '[data-side-turn="' + CSS.escape(turn) + '"][data-side-item="' + CSS.escape(item) + '"]'
  return (root: HTMLElement) => {
    const source = root.querySelector<HTMLElement>(selector)
    return source && (blocksOf(source)[block] ?? source)
  }
}
