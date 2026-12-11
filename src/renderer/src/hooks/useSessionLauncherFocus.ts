// Note: .agents/notes/workbench/requirements/session-launcher-placement.md
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { useWorkbenchNavigation, type LauncherRequest } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'

export function useSessionLauncherFocus(request: LauncherRequest | null, choosingFolder: RefObject<boolean>) {
  const root = useRef<HTMLElement>(null)
  const start = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback((restoreFocus: boolean) => {
    const navigation = useWorkbenchNavigation.getState()
    if (navigation.sessionEntry !== request) return
    navigation.navigate('workspace')
    if (!restoreFocus) return
    const id = useWorkspaceStore.getState().activeTerminalId
    const panes = id ? `[data-session-terminal="${CSS.escape(id)}"]` : null
    const input = panes && Array.from(document.querySelectorAll<HTMLElement>(`${panes} :is([data-conversation-input], .xterm-helper-textarea)`))
      .find(el => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]'))
    const target = input || document.querySelector<HTMLElement>('[data-new-session-entry]')
    target?.focus({ preventScroll: true })
  }, [request])
  useLayoutEffect(() => {
    if (request) (start.current ?? root.current)?.focus({ preventScroll: true })
  }, [request])
  useEffect(() => {
    if (!request?.compact) return
    const outside = (event: PointerEvent | FocusEvent) => {
      const target = event.target
      if (choosingFolder.current || !(target instanceof Element) || root.current?.contains(target)
        || target.closest('[data-new-session-entry], [data-session-history-entry], [aria-modal="true"], dialog[open]')) return
      const list = target.closest('[role="listbox"]')
      if (list && root.current?.querySelector(`[aria-controls="${CSS.escape(list.id)}"]`)) return
      dismiss(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (!choosingFolder.current && event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !document.querySelector('[aria-modal="true"], dialog[open]')) {
        event.preventDefault()
        dismiss(true)
      }
    }
    // A click inside an iframe or a native guest transfers focus out of the renderer.
    const blur = () => { if (!choosingFolder.current) dismiss(false) }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', blur)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', blur)
    }
  }, [request, choosingFolder, dismiss])
  return { root, start, dismiss }
}
