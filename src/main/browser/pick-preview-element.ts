/** Runs only in the preview iframe's isolated world, including when authored scripts are disabled. */
export function pickPreviewElement(cleanupToken: string): Promise<Element | null> {
  const world = globalThis as typeof globalThis & { endJanusElementPick?: () => void }
  world.endJanusElementPick?.()
  return new Promise((resolve) => {
    const shield = document.createElement('div')
    shield.popover = 'manual'
    shield.tabIndex = -1
    shield.style.cssText =
      'all:initial!important;position:fixed!important;inset:0!important;margin:0!important;width:100%!important;height:100%!important;cursor:crosshair!important;z-index:2147483647!important;pointer-events:auto!important;'
    const highlight = document.createElement('div')
    highlight.style.cssText =
      'all:initial;display:none;position:fixed;pointer-events:none;background:rgba(64,142,250,.26);outline:2px solid rgb(44,113,224);outline-offset:-2px;'
    shield.append(highlight)
    document.documentElement.append(shield)
    const listeners = new AbortController()
    let selected = false
    const cleanup = () => {
      listeners.abort()
      shield.remove()
      delete world.endJanusElementPick
      resolve(null)
    }
    world.endJanusElementPick = cleanup
    const hit = (event: MouseEvent) => {
      const node = document.elementsFromPoint(event.clientX, event.clientY).find((el) => !shield.contains(el))
      if (node) {
        const rect = node.getBoundingClientRect()
        Object.assign(highlight.style, {
          display: 'block',
          left: rect.x + 'px',
          top: rect.y + 'px',
          width: rect.width + 'px',
          height: rect.height + 'px',
        })
      } else highlight.style.display = 'none'
      return node
    }
    const options = { capture: true, signal: listeners.signal }
    shield.addEventListener(
      'pointermove',
      (event) => {
        event.stopPropagation()
        if (!selected) hit(event)
      },
      options,
    )
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'contextmenu', 'auxclick']) {
      shield.addEventListener(
        type,
        (event) => {
          event.preventDefault()
          event.stopImmediatePropagation()
        },
        options,
      )
    }
    shield.addEventListener(
      'click',
      (event) => {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!selected && event.isTrusted && event.button === 0) {
          const node = hit(event)
          if (node) {
            selected = true
            resolve(node)
          }
        }
      },
      options,
    )
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          cleanup()
        }
      },
      options,
    )
    window.addEventListener(
      'message',
      (event) => {
        if (event.source === window.parent && event.data === cleanupToken) cleanup()
      },
      options,
    )
    window.addEventListener('pagehide', cleanup, options)
    shield.showPopover()
    shield.focus({ preventScroll: true })
  })
}
