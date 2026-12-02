import type { PickedElement } from '../../shared/element-picker'

/** Serialized into an isolated Chromium world. Keep the function independent of module bindings. */
export function describeElement(this: Element): PickedElement | null {
  if (this.ownerDocument !== document || !(this instanceof Element)) return null
  const ancestors: Element[] = [this]
  for (let node = this.parentElement; node && ancestors.length < 80; node = node.parentElement) {
    ancestors.unshift(node)
  }
  const indices: number[] = []
  const segments = ancestors.map((node) => {
    const tag = CSS.escape(node.localName)
    if (node.parentElement) indices.push(Array.prototype.indexOf.call(node.parentElement.children, node))
    if (node.id) return tag + '#' + CSS.escape(node.id.slice(0, 100))
    const classes = Array.from(node.classList)
      .slice(0, 2)
      .map((name) => '.' + CSS.escape(name.slice(0, 60)))
      .join('')
    let nth = 1
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) {
      if (sib.localName === node.localName) nth++
    }
    return tag + classes + (node.parentElement ? ':nth-of-type(' + nth + ')' : '')
  })
  const landmarks = ancestors.slice(-5, -1).map((node) => ({
    tag: node.localName,
    id: node.id.slice(0, 240),
    label: (
      node.getAttribute('aria-label') ||
      node.getAttribute('data-testid') ||
      node.querySelector(':scope > :is(h1,h2,h3,h4,h5,h6,legend)')?.textContent ||
      ''
    )
      .trim()
      .slice(0, 100),
  }))
  const rect = this.getBoundingClientRect()
  const css = getComputedStyle(this)
  const styles: Record<string, string> = {}
  for (const prop of [
    'display',
    'position',
    'width',
    'height',
    'margin',
    'padding',
    'gap',
    'align-items',
    'justify-content',
    'text-align',
    'color',
    'background-color',
    'font-size',
    'font-family',
    'font-weight',
    'border-radius',
  ]) {
    styles[prop] = css.getPropertyValue(prop).slice(0, 160)
  }
  // Build a bounded fragment in an inert document. Form values and page scripts stay out of the reference.
  const inert = document.implementation.createHTMLDocument('')
  let remaining = 32
  function snippet(node: Node): Node | null {
    if (--remaining < 0) return null
    if (node.nodeType === Node.TEXT_NODE) return inert.createTextNode((node as Text).data.slice(0, 256))
    if (!(node instanceof Element) || ['script', 'style', 'template'].includes(node.localName)) return null
    const copy = inert.createElementNS(node.namespaceURI, node.localName)
    for (const attr of Array.from(node.attributes).slice(0, 24)) {
      if (/^(id|class|name|type|role|title|alt|aria-label|data-testid|data-test|data-id)$/i.test(attr.name)) {
        copy.setAttribute(attr.name, attr.value.slice(0, 150))
      }
    }
    for (let child = node.firstChild; child && remaining > 0; child = child.nextSibling) {
      const result = snippet(child)
      if (result) copy.appendChild(result)
    }
    return copy
  }
  const copy = snippet(this) as Element | null
  return {
    tag: this.localName,
    id: this.id.slice(0, 240),
    text: (copy?.textContent || this.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 240),
    selector: segments.slice(-10).join(' > ').slice(0, 2000),
    html: (copy?.outerHTML || '').slice(0, 2200),
    indices,
    ancestors: landmarks,
    styles,
    box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
  }
}
