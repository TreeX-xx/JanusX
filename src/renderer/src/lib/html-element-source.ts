import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { PickedElement } from '../../../shared/element-picker'

/** Match the original HTML tree, including parser-inserted html/body/tbody containers. */
export function htmlElementSource(
  content: string,
  element: PickedElement,
): { start: number; end: number } | undefined {
  const children = (node: Tree.ParentNode) =>
    node.childNodes.filter((child): child is Tree.Element => 'tagName' in child)
  let node = children(parse(content, { sourceCodeLocationInfo: true }))[0]
  const lineage: Tree.Element[] = []
  for (const index of element.indices) {
    if (!node) return
    lineage.push(node)
    node = children(node)[index]
  }
  if (!node || node.tagName !== element.tag || (node.attrs.find((a) => a.name === 'id')?.value ?? '') !== element.id)
    return
  const parents = lineage.slice(-element.ancestors.length)
  if (
    element.ancestors.some(
      (ancestor, index) =>
        ancestor.tag !== parents[index]?.tagName ||
        ancestor.id !== (parents[index]?.attrs.find((attr) => attr.name === 'id')?.value ?? ''),
    )
  )
    return
  const location = node.sourceCodeLocation
  if (!location) return
  // A script may reorder identical sibling tags. Decline a range whose text no longer matches.
  const expected = element.text.slice(0, 64)
  if (expected) {
    const plain = (n: Tree.ChildNode): string => {
      if ('value' in n) return n.value
      if (!('childNodes' in n) || ['script', 'style', 'template'].includes(n.tagName)) return ''
      return n.childNodes.map(plain).join('')
    }
    const text = plain(node) || node.attrs.find((attr) => attr.name === 'aria-label')?.value || ''
    if (!text.trim().replace(/\s+/g, ' ').startsWith(expected)) return
  }
  return { start: location.startOffset, end: location.endOffset }
}
