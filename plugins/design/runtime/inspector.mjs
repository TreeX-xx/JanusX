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
  const selection = document.createElement('div')
  selection.style.cssText = 'display:none;position:absolute;inset:0;border:1.8px solid #277afa;box-shadow:0 0 0 .5px #fff9,inset 0 0 0 .5px #fff9'
  for (const x of ['left','right']) for (const y of ['top','bottom']) {
    const handle = document.createElement('i')
    handle.style.cssText = 'position:absolute;box-sizing:border-box;background:#fff;width:7px;height:7px;border:1.4px solid #277afa;border-radius:1px;' + x + ':-4px;' + y + ':-4px'
    selection.append(handle)
  }
  selectedBox.append(selection)
  const embedded = document.createElement('style')
  const embeddedRules = 'iframe, object, embed { pointer-events: none !important; interactivity: inert !important; }'
  const iconRules = 'body :is(svg, img) { pointer-events: auto !important; } body svg * { pointer-events: visiblePainted !important; }'
  embedded.textContent = embeddedRules
  document.head.append(embedded)
  let selected = null
  let reference = null
  let selectionDirty = false
  let hovered = null
  let precise = false
  let pickPoint = null
  let pointerUp = null
  let animation = 0
  let anchors = []
  let lastLayout = ''

  function resolve(target) {
    if (!target?.selector) return null
    let node
    try { node = document.querySelector(target.selector) } catch { return null }
    return node && node.localName === target.tag && (describe(node).label === target.label || node.matches('.jx-page [data-part][id^="jx-"]')) ? node : null
  }
  function anchor(node) {
    if (!node?.isConnected || !node.getClientRects().length) return null
    const { top, bottom, left, right } = node.getBoundingClientRect()
    const { innerWidth: w, innerHeight: h } = window
    if (!w || !h || right < 0 || left > w || bottom < 0 || top > h) return null
    return { x: Math.min(right / w, 1), y: Math.max(top / h, 0), bottom: Math.min(bottom / h, 1) }
  }

  function paint(box, node) {
    if (!node?.isConnected) { box.style.display = 'none'; return }
    const rect = node.getBoundingClientRect()
    if (box === selectedBox) {
      const part = node.closest('.jx-page [data-part]')
      box.style.outlineStyle = part ? 'none' : 'solid'
      box.style.backgroundColor = part ? 'transparent' : 'color-mix(in srgb,var(--interaction-accent,GrayText) 7%,transparent)'
      selection.style.display = part ? 'block' : 'none'
      selection.style.inset = part?.dataset.part === 'photo' ? '3px' : '-4px'
    }
    // Horizontal and vertical SVG strokes can have a zero-height or zero-width DOM rect.
    const width = Math.max(4, rect.width), height = Math.max(4, rect.height)
    Object.assign(box.style, { display: 'block', left: (rect.x - (width - rect.width) / 2) + 'px',
      top: (rect.y - (height - rect.height) / 2) + 'px', width: width + 'px', height: height + 'px' })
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
    if (!selected && !anchors.length && lastLayout === 'empty') return
    const layout = { type: 'anchors', selected: anchor(selected), pins: anchors.map(anchor) }
    const encoded = !selected && !anchors.length ? 'empty' : JSON.stringify(layout)
    if (lastLayout !== encoded) { lastLayout = encoded; port.postMessage(layout) }
  }
  function schedule() { if (!animation) animation = requestAnimationFrame(draw) }
  const resize = new ResizeObserver(schedule)
  const pinResize = new ResizeObserver(schedule)
  let targets = []
  function refreshPins() {
    pinResize.disconnect()
    anchors = targets.map(resolve)
    for (const node of anchors) if (node) pinResize.observe(node)
    schedule()
  }
  const changes = new MutationObserver(() => { selectionDirty = true; refreshPins() })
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
    if (!node) pickPoint = null
    if (node) resize.observe(node)
    reference = node ? describe(node) : null
    port.postMessage(reference)
    schedule()
  }
  function target(event) {
    const el = event.target
    if (!(el instanceof Element) || el === document.body || el === document.documentElement) return null
    return el.closest('.jx-page [data-part],button,a[href],label,input,select,textarea,[role="button"],[role="radio"]') ?? el
  }
  function* layersAt(x, y) {
    for (const hit of document.elementsFromPoint(x, y)) {
      if (hit === document.body || !document.body.contains(hit) ||
          !hit.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const svg = hit.closest('svg')
      if (svg && svg !== hit) yield svg
      yield hit
    }
  }
  function samePoint(x, y) {
    return pickPoint && Math.hypot(x - pickPoint.x, y - pickPoint.y) <= 3
  }
  function pickLayer(x, y) {
    const repeat = samePoint(x, y)
    // Use the first click's coordinates so a little pointer jitter doesn't lose a thin stroke.
    if (!repeat) pickPoint = { x, y }
    const layers = [...new Set(layersAt(pickPoint.x, pickPoint.y))]
    const next = repeat ? layers.indexOf(selected) + 1 : 0
    return layers[next] ?? layers[0] ?? null
  }
  function block(event) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const options = { capture: true, signal }
  window.addEventListener('pointermove', e => {
    if (precise) hovered = samePoint(e.clientX, e.clientY) ? selected : layersAt(e.clientX, e.clientY).next().value
    else hovered = target(e)
    schedule()
    e.stopImmediatePropagation()
  }, options)
  window.addEventListener('pointerout', e => { if (!e.relatedTarget) { hovered = null; schedule() } }, options)
  window.addEventListener('pointerup', e => {
    // Chromium rounds click coordinates, but pointerup preserves subpixel positions on SVG strokes.
    pointerUp = { id: e.pointerId, x: e.clientX, y: e.clientY }
    block(e)
  }, options)
  for (const type of ['pointerdown','mousedown','mouseup','dblclick','auxclick','contextmenu','dragstart','submit','beforeinput']) {
    window.addEventListener(type, block, options)
  }
  window.addEventListener('click', e => {
    block(e)
    // The blocked pointerdown cannot move keyboard focus from the mode switch to this frame.
    window.focus()
    hovered = null
    const point = pointerUp && pointerUp.id === e.pointerId ? pointerUp : { x: e.clientX, y: e.clientY }
    pointerUp = null
    select(precise && e.detail > 0 ? pickLayer(point.x, point.y) : target(e))
  }, options)
  window.addEventListener('keydown', e => {
    if (e.key === 'Tab') { pickPoint = null; return }
    if (e.key === 'Escape') { hovered = null; select(null) }
    if (e.key === 'Enter' || e.key === ' ') {
      hovered = null
      select(precise && pickPoint ? pickLayer(pickPoint.x, pickPoint.y) : target(e))
    }
    block(e)
  }, options)
  window.addEventListener('keyup', e => { if (e.key !== 'Tab') block(e) }, options)
  function viewportChanged() { pickPoint = null; hovered = null; schedule() }
  // A candidate is temporary. Restore the document on cancellation or exit.
  let restorePhoto
  let restoreText
  function previewText(field, value) {
    restoreText?.()
    restoreText = null
    if (typeof value !== 'string' || !value.trim() || value.length > 500) return
    const node = document.getElementById('jx-' + field)
    if (!node && field === 'heading') {
      const copy = document.querySelector('.jx-page .ds-site-copy')
      if (!copy) return
      const heading = document.createElement('h1')
      heading.dataset.part = field
      heading.textContent = value
      copy.append(heading)
      restoreText = () => heading.remove()
    } else if (node?.matches('.jx-page [data-part]')) {
      const container = field.startsWith('fact') ? node.querySelector('b') : node
      const text = Array.from(container?.childNodes || []).find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())
      if (!text) return
      const saved = text.textContent
      text.textContent = value
      restoreText = () => { if (text.textContent === value) text.textContent = saved }
    }
  }
  function previewPhoto(url) {
    restorePhoto?.()
    restorePhoto = null
    const hero = document.querySelector('.jx-page .ds-hero')
    if (!hero || typeof url !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(url)) return
    let img = hero.querySelector('#jx-photo img')
    if (img) {
      const old = img.src
      restorePhoto = () => { img.src = old }
    } else {
      const container = document.createElement('div')
      container.dataset.part = 'photo'
      img = document.createElement('img')
      container.append(img)
      hero.prepend(container)
      restorePhoto = () => container.remove()
    }
    img.src = url
  }
  port.addEventListener('message', ({ data }) => {
    if (data?.type === 'studio-text') { previewText(data.field, data.text); return }
    if (data?.type === 'studio-photo') { previewPhoto(data.url); return }
    if (data?.type === 'studio-select') {
      if (data.field === null) { hovered = null; select(null); return }
      const part = document.getElementById('jx-' + data.field)
      if (part?.matches('.jx-page [data-part]')) select(part)
      return
    }
    if (data?.type === 'watch' && Array.isArray(data.targets)) {
      targets = data.targets.slice(0, 20)
      lastLayout = ''
      refreshPins()
      return
    }
    if (data?.type === 'reveal') {
      const node = resolve(targets[data.index])
      if (node) { node.scrollIntoView({ block: 'nearest' }); select(node) }
      else { refreshPins(); port.postMessage({ type: 'unavailable' }) }
      return
    }
    if (data !== 'precise' && data !== 'control') return
    precise = data === 'precise'
    embedded.textContent = precise ? embeddedRules + iconRules : embeddedRules
    viewportChanged()
  }, { signal })
  window.addEventListener('scroll', viewportChanged, options)
  window.addEventListener('resize', viewportChanged, options)
  signal.addEventListener('abort', () => {
    restoreText?.()
    restorePhoto?.()
    changes.disconnect()
    resize.disconnect()
    pinResize.disconnect()
    cancelAnimationFrame(animation)
    selectedBox.remove()
    hoverBox.remove()
    embedded.remove()
  }, { once: true })

  select(resolve(previous))
}
