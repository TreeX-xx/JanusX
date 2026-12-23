import i18n from '@/i18n'
import styles from '@/components/TerminalArea.module.css'
import { prefersReducedMotion } from './motion-preference'
import { getPaneDropHint, type PaneDropHint } from './pane-drop-hint'

// Both HTML drag (sidebar) and pointer capture (tabs and titles) hit the
// stationary outer pane. Only the view inside it gives way. weave:workbench-splits
function mountPreview(pane: HTMLElement) {
  // Resizing xterm also resizes the running PTY. Read all viewport sizes before
  // writing any styles, including inactive terminals and the one behind chat.
  const terminals = Array.from(pane.querySelectorAll<HTMLElement>('[data-pty-viewport]'),
    el => ({ el, width: el.offsetWidth, height: el.offsetHeight }))
  const { clientHeight, clientWidth } = pane
  for (const { el, width, height } of terminals) {
    el.style.setProperty('--preview-pty-width', width + 'px')
    el.style.setProperty('--preview-pty-height', height + 'px')
  }
  // CSS resolves vertical padding percentages against width too.
  pane.style.setProperty('--preview-half-height', clientHeight / 2 + 'px')
  pane.style.setProperty('--preview-half-width', clientWidth / 2 + 'px')
  pane.dataset.previewMotion = String(!prefersReducedMotion())
  const hint = document.createElement('div')
  hint.className = styles.dropHint
  hint.dataset.tabDragHint = ''
  hint.setAttribute('aria-hidden', 'true')
  const label = document.createElement('span')
  label.className = styles.dropLabel
  const cancel = document.createElement('span')
  cancel.className = styles.dropCancel
  cancel.textContent = i18n.t('terminal:tab.drop.cancel')
  hint.append(label, cancel)
  pane.appendChild(hint)
  return { pane, hint, label, terminals }
}

export function createPaneDropPreview() {
  let active: ReturnType<typeof mountPreview> | null = null
  let zone: PaneDropHint | undefined
  function clear() {
    if (!active) return
    const { pane, hint, terminals } = active
    delete pane.dataset.panePreview
    delete pane.dataset.previewMotion
    pane.style.removeProperty('--preview-half-height')
    pane.style.removeProperty('--preview-half-width')
    for (const { el } of terminals) {
      el.style.removeProperty('--preview-pty-width')
      el.style.removeProperty('--preview-pty-height')
    }
    hint.remove()
    active = null
    zone = undefined
  }

  function show(target: HTMLElement, x: number, y: number, center: 'merge' | 'swap' | 'none' = 'merge'): PaneDropHint {
    if (active?.pane !== target) clear()
    const next = getPaneDropHint(target, x, y, zone)
    if (next === 'center' && center === 'none') {
      clear()
      return next
    }
    const swap = center === 'swap' && next === 'center'
    if (zone === next && active?.hint.hasAttribute('data-swap') === swap) return next
    active ??= mountPreview(target)
    zone = next
    target.dataset.panePreview = next
    active.hint.dataset.zone = next
    active.hint.toggleAttribute('data-swap', swap)
    active.label.textContent = swap ? '⇄' : i18n.t(`terminal:tab.drop.${next}`)
    return next
  }

  return { show, clear }
}

// Resolve the new pane after React has committed the split, never the old
// (possibly unmounted) drop target or a matching id in another workspace.
export function animatePaneArrival(region: HTMLElement | null, paneId: string | null) {
  if (!region || !paneId || prefersReducedMotion()) return
  requestAnimationFrame(() => {
    const destination = region.querySelector<HTMLElement>(
      `[data-pane-id="${CSS.escape(paneId)}"][data-focused="true"]`
    )
    if (!destination?.isConnected || destination.closest('[inert]')) return
    destination.animate([
      { opacity: .56, transform: 'scale(.987)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 240, easing: 'ease-out', id: 'pane-drop-arrival' })
  })
}
