/* global document, window, CSS, Element, Node, NodeFilter, ResizeObserver, MutationObserver, requestAnimationFrame, cancelAnimationFrame */
// This module runs only in the design preview document, on explicit selection of Design mode.
export function inspectDesign(port, previous, signal) {
  function marker(dashed) {
    const box = document.createElement('div')
    box.setAttribute('aria-hidden', 'true')
    box.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;box-sizing:border-box;pointer-events:none;z-index:2147483647;outline:2px solid var(--interaction-accent,GrayText);outline-offset:-2px;background:color-mix(in srgb,var(--interaction-accent,GrayText) 7%,transparent);display:none'
    if (dashed) box.style.outlineStyle = 'dashed'
    document.documentElement.append(box)
    return box
  }
  const selectedBox = marker(false)
  const hoverBox = marker(true)
  const embedded = document.createElement('style')
  embedded.textContent = 'iframe, object, embed { pointer-events: none !important; interactivity: inert !important; }'
  document.head.append(embedded)
  let selected = null
  let reference = null
  let selectionDirty = false
  let hovered = null
  let animation = 0

  function paint(box, node) {
    if (!node?.isConnected) { box.style.display = 'none'; return }
    const rect = node.getBoundingClientRect()
    Object.assign(box.style, { display: 'block', left: rect.x + 'px', top: rect.y + 'px',
      width: rect.width + 'px', height: rect.height + 'px' })
  }
  function draw() {
    animation = 0
    if (selected && !selected.isConnected) select(null)
    else if (selected && selectionDirty) {
      const next = describe(selected)
      if (next.label !== reference.label || next.selector !== reference.selector) {
        reference = next
        port.postMessage(next)
      }
    }
    selectionDirty = false
    paint(selectedBox, selected)
    paint(hoverBox, hovered === selected ? null : hovered)
  }
  function schedule() { if (!animation) animation = requestAnimationFrame(draw) }
  const resize = new ResizeObserver(schedule)
  const changes = new MutationObserver(() => { selectionDirty = true; schedule() })
  changes.observe(document.body, { childList: true, characterData: true, subtree: true,
    attributeFilter: ['id', 'aria-label', 'title', 'alt', 'hidden', 'aria-hidden', 'contenteditable'] })
  function label(node) {
    const named = node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title')
    const omitText = 'input,textarea,select,script,style,template,[contenteditable],[aria-hidden="true"],[hidden]'
    if (named) return named.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (node.closest(omitText)) return ''
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(child) {
        if (child.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
        return child.matches(omitText) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
      },
    })
    let text = ''
    for (let child = walker.nextNode(); child && text.length < 80; child = walker.nextNode()) {
      const part = child.textContent.replace(/\s+/g, ' ').trim()
      if (part) text += (text ? ' ' : '') + part
    }
    return text.slice(0, 80)
  }
  function describe(node) {
    const parts = []
    for (let el = node; el && el !== document.documentElement; el = el.parentElement) {
      if (el.id && document.getElementById(el.id) === el) { parts.unshift('#' + CSS.escape(el.id)); break }
      let index = 1
      for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) if (sib.localName === el.localName) index++
      parts.unshift(CSS.escape(el.localName) + ':nth-of-type(' + index + ')')
    }
    return { tag: node.localName, label: label(node), selector: parts.join(' > ') }
  }
  function select(node) {
    resize.disconnect()
    selected = node
    if (node) resize.observe(node)
    reference = node ? describe(node) : null
    port.postMessage(reference)
    schedule()
  }
  function target(event) {
    const el = event.target
    if (!(el instanceof Element) || el === document.body || el === document.documentElement) return null
    return el.closest('button,a[href],label,input,select,textarea,[role="button"],[role="radio"]') ?? el
  }
  function block(event) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const options = { capture: true, signal }
  window.addEventListener('pointermove', e => { hovered = target(e); schedule(); e.stopImmediatePropagation() }, options)
  window.addEventListener('pointerout', e => { if (!e.relatedTarget) { hovered = null; schedule() } }, options)
  for (const type of ['pointerdown','pointerup','mousedown','mouseup','dblclick','auxclick','contextmenu','dragstart','submit','beforeinput']) {
    window.addEventListener(type, block, options)
  }
  window.addEventListener('click', e => {
    block(e)
    // The blocked pointerdown cannot move keyboard focus from the mode switch to this frame.
    window.focus()
    hovered = null
    select(target(e))
  }, options)
  window.addEventListener('keydown', e => {
    if (e.key === 'Tab') return
    if (e.key === 'Escape') { hovered = null; select(null) }
    if (e.key === 'Enter' || e.key === ' ') { hovered = null; select(target(e)) }
    block(e)
  }, options)
  window.addEventListener('keyup', e => { if (e.key !== 'Tab') block(e) }, options)
  window.addEventListener('scroll', schedule, options)
  window.addEventListener('resize', schedule, options)
  signal.addEventListener('abort', () => {
    changes.disconnect()
    resize.disconnect()
    cancelAnimationFrame(animation)
    selectedBox.remove()
    hoverBox.remove()
    embedded.remove()
  }, { once: true })

  let restored = null
  if (previous?.selector) {
    try { restored = document.querySelector(previous.selector) } catch { /* An edited component can invalidate its selector. */ }
  }
  select(restored && restored.localName === previous.tag && describe(restored).label === previous.label ? restored : null)
}
