// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
// Installed on demand inside a single leased preview. References expire with the document.
export function designAgent() {
  let refs = new Map()
  const interactive = 'a[href],button,select,textarea,input:not([type=hidden]),summary,[contenteditable=true],[role=button],[role=tab],[role=checkbox],[role=radio],[tabindex]'
  const candidates = interactive + ',h1,h2,h3,h4,main,nav,section,article,img,[role=dialog],[role=status],[role=alert],[data-testid]'
  const label = el => (el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') ||
    el.getAttribute('title') || el.labels?.[0]?.textContent || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 100)
  function bounds(node) {
    const { x, y, width, height } = node.getBoundingClientRect()
    return { x, y, width, height }
  }
  const visible = el => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !!el.getClientRects().length
  const summary = el => ({ tag: el.localName, role: el.getAttribute('role'), label: label(el), ...bounds(el) })
  function snapshot() {
    const id = crypto.randomUUID().replaceAll('-', '').slice(0, 12)
    refs = new Map()
    const elements = []
    for (const node of document.querySelectorAll(candidates)) {
      if (!visible(node)) continue
      const ref = id + '-' + refs.size
      const item = summary(node)
      refs.set(ref, { node, label: item.label })
      elements.push({ ref, ...item, disabled: node.matches(':disabled,[aria-disabled=true]'), selected: node.matches('[aria-selected=true],:checked,[aria-current=page]') })
      if (elements.length === 300) return { elements, truncated: true }
    }
    return { elements, truncated: false }
  }
  function resolve(ref) {
    const value = refs.get(ref)
    return value?.node.isConnected && visible(value.node) && label(value.node) === value.label ? value.node : null
  }
  function locate(node) {
    const fiber = node[Object.keys(node).find(key => key.startsWith('__reactFiber$'))]
    const vue = node.__vueParentComponent
    const components = []
    let location
    for (let f = fiber; f && components.length < 12; f = f.return) {
      const name = f.type?.displayName ?? f.type?.name
      if (name) components.push(String(name).slice(0, 100))
      if (!location && f._debugSource?.fileName) location = { file: f._debugSource.fileName, line: f._debugSource.lineNumber }
    }
    if (vue?.type?.__file) {
      location = { file: vue.type.__file }
      if (vue.type.__name) components.push(vue.type.__name)
    }
    const styles = new Set()
    for (const sheet of document.styleSheets) {
      const path = sheet.ownerNode?.getAttribute('data-vite-dev-id')
      if (!path) continue
      try {
        for (const rule of sheet.cssRules) {
          if (rule.selectorText && node.matches(rule.selectorText)) { styles.add(path); break }
        }
      } catch { /* Inaccessible stylesheet or unsupported selector. */ }
      if (styles.size >= 10) break
    }
    return { location, components, aria: node.getAttribute('aria-label'), classes: [...node.classList].slice(0, 32), styles: [...styles] }
  }
  const colors = text => /^rgb\((\d+), (\d+), (\d+)\)$/.exec(text)?.slice(1).map(Number)
  const brightness = rgb => rgb.reduce((v, c, i) => {
    c /= 255
    return v + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  }, 0.05)
  function audit(check) {
    const issues = []
    const enabled = name => check === 'all' || check === name || (check === 'responsive' && name === 'layout')
    const add = (kind, node, detail) => {
      if (issues.length < 80) issues.push({ kind, ...(node && summary(node)), detail })
    }
    if (enabled('console')) for (const text of window.__janusDesignErrors || []) add('console', null, String(text).slice(0, 512))
    if (enabled('resources')) {
      for (const image of document.images) if (image.complete && !image.naturalWidth) add('broken-image', image)
      for (const font of document.fonts) if (font.status === 'error') add('font', null, font.family)
    }
    let inspected = 0
    if (enabled('layout') && document.documentElement.scrollWidth > innerWidth + 1) add('horizontal-scroll', null, document.documentElement.scrollWidth - innerWidth)
    if (['console', 'resources'].includes(check)) return { issues, inspected, consoleAvailable: Array.isArray(window.__janusDesignErrors) }
    const nodes = document.body.getElementsByTagName('*')
    for (const node of nodes) {
      if (++inspected > 3000 || issues.length >= 80) break
      if (!(node instanceof HTMLElement) || !visible(node)) continue
      const r = node.getBoundingClientRect(), s = getComputedStyle(node)
      if (!r.width || !r.height) continue
      const text = node.firstChild?.nodeType === 3 && !!node.firstChild.textContent.trim()
      if (enabled('layout')) {
        if (r.right > innerWidth + 1 && r.left < innerWidth && s.position !== 'fixed') add('overflow-right', node)
        if (text && s.textOverflow !== 'ellipsis' && ((s.overflowX === 'hidden' && node.scrollWidth > node.clientWidth + 1)
          || (s.overflowY === 'hidden' && node.scrollHeight > node.clientHeight + 1))) add('clipped-text', node)
      }
      if (enabled('spacing') && /flex|grid/.test(s.display) && node.childElementCount >= 3) {
        const horizontal = s.display.includes('flex') && s.flexDirection === 'row'
        const rects = [...node.children].slice(0, 32).map(bounds).filter(b => b.width && b.height)
        const gaps = rects.slice(1).map((b, i) => horizontal ? b.x - rects[i].x - rects[i].width : b.y - rects[i].y - rects[i].height)
        if (gaps.length > 1 && Math.min(...gaps) >= 0 && Math.max(...gaps) - Math.min(...gaps) > 2) add('uneven-gaps', node, gaps)
      }
      if (enabled('interaction') && node.matches(interactive) && !node.matches(':disabled,[aria-disabled=true]')) {
        const x = r.left + r.width / 2, y = r.top + r.height / 2
        if (!label(node)) add('missing-label', node)
        if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && !node.contains(document.elementFromPoint(x, y))) add('obstructed', node)
      }
      if (enabled('contrast') && text) {
        let bg, fg = colors(s.color)
        for (let el = node; el; el = el.parentElement) {
          const style = getComputedStyle(el)
          if (style.backgroundImage !== 'none') break
          if (style.backgroundColor === 'rgba(0, 0, 0, 0)') continue
          bg = colors(style.backgroundColor)
          break
        }
        if (fg && bg) {
          const ratio = brightness(fg) / brightness(bg)
          const large = parseFloat(s.fontSize) >= (Number(s.fontWeight) >= 700 ? 18.67 : 24)
          if (Math.max(ratio, 1 / ratio) < (large ? 3 : 4.5)) add('low-contrast', node, Number(Math.max(ratio, 1 / ratio).toFixed(2)))
        }
      }
    }
    return { issues, inspected, truncated: inspected > 3000 || issues.length >= 80, consoleAvailable: Array.isArray(window.__janusDesignErrors) }
  }
  return async (cmd, selection) => {
    const action = cmd.action
    if (action === 'snapshot') return snapshot()
    if (action === 'audit') return audit(cmd.check)
    if (action === 'tokens') {
      const style = getComputedStyle(document.documentElement)
      return { tokens: Object.fromEntries([...style].filter(key => key.startsWith('--')).slice(0, 300).map(key => [key, style.getPropertyValue(key).trim().slice(0, 256)])) }
    }
    if (action === 'wait') return { found: document.body.innerText.includes(cmd.text) }
    if (action === 'variants') return { variants: window.__janusVariants || [], settings: window.__janusSettings || {} }
    if (action === 'apply') {
      const settings = cmd.settings
      if (window.__janusApply) await window.__janusApply({ ...settings, replace: !!cmd.source })
      else {
        if (settings.props || settings.variant) return { failure: 'unsupported' }
        if (settings.theme) document.documentElement.dataset.theme = settings.theme
        if (settings.locale) document.documentElement.lang = settings.locale
      }
      return { applied: true }
    }
    const node = cmd.ref ? resolve(cmd.ref) : action === 'scroll' ? document.scrollingElement : selection && document.querySelector(selection.selector)
    if (!node || (!cmd.ref && selection && action !== 'scroll' && node.localName !== selection.tag)) return { failure: 'stale' }
    if (action === 'locate') return locate(node)
    if (action === 'measure') {
      const rect = bounds(node), other = cmd.other && resolve(cmd.other)
      if (cmd.other && !other) return { failure: 'stale' }
      if (!other) return { rect }
      const b = bounds(other)
      return { rect, other: b, dx: b.x - rect.x, dy: b.y - rect.y, gapX: Math.max(b.x - rect.x - rect.width, rect.x - b.x - b.width, 0),
        gapY: Math.max(b.y - rect.y - rect.height, rect.y - b.y - b.height, 0) }
    }
    if (action === 'ancestors') {
      const ancestors = []
      for (let el = node.parentElement; el && ancestors.length < 20; el = el.parentElement) ancestors.push(summary(el))
      return { ancestors }
    }
    if (action === 'styles') {
      const style = getComputedStyle(node)
      return { styles: Object.fromEntries([...style].filter(k => !k.startsWith('--')).map(k => [k, style.getPropertyValue(k).slice(0, 256)])) }
    }
    if (action === 'scroll') { node.scrollBy({ top: cmd.dy, behavior: 'instant' }); return { scrollTop: node.scrollTop } }
    if (node.matches(':disabled,[aria-disabled=true],input[type=file],input[type=password]') || node.closest('[inert]')) return { failure: 'blocked' }
    node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    const r = bounds(node), x = r.x + r.width / 2, y = r.y + r.height / 2
    if (!node.contains(document.elementFromPoint(x, y))) return { failure: 'blocked' }
    if (action === 'hover') {
      for (const type of ['mouseover', 'mouseenter', 'mousemove']) node.dispatchEvent(new MouseEvent(type, { bubbles: type !== 'mouseenter', clientX: x, clientY: y }))
    } else if (action === 'click') node.click()
    else if (action === 'fill') {
      if (!(node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement) || node.readOnly) return { failure: 'blocked' }
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, cmd.value)
      for (const type of ['input', 'change']) node.dispatchEvent(new Event(type, { bubbles: true }))
    } else if (action === 'press') {
      node.focus({ preventScroll: true })
      const send = type => node.dispatchEvent(new KeyboardEvent(type, { key: cmd.key, bubbles: true, cancelable: true }))
      if (send('keydown') && (cmd.key === 'Enter' || cmd.key === ' ')) {
        if (node.matches('button,a,[role=button]')) node.click()
        else if (cmd.key === 'Enter' && node instanceof HTMLInputElement) node.form?.requestSubmit()
      }
      send('keyup')
    } else return { failure: 'unsupported' }
    return { performed: action }
  }
}
