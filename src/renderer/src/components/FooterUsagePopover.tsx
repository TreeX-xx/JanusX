import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import styles from './FooterUsagePopover.module.css'

type Selection = { id: string; pinned: boolean } | null
const FooterSelection = createContext<[Selection, Dispatch<SetStateAction<Selection>>] | null>(null)

export function FooterUsagePopoverGroup({ children }: { children: ReactNode }) {
  const selection = useState<Selection>(null)
  return <FooterSelection.Provider value={selection}>{children}</FooterSelection.Provider>
}

export function useFooterUsagePopover() {
  const id = useId()
  const group = useContext(FooterSelection)
  if (!group) throw new Error('Footer usage indicators require a FooterUsagePopoverGroup')
  const [selection, select] = group
  const close = useCallback(() => select(current => current?.id === id ? null : current), [id, select])
  return {
    id, open: selection?.id === id, pinned: selection?.id === id && selection.pinned,
    preview: () => select(current => current?.pinned || current?.id === id ? current : { id, pinned: false }),
    togglePin: () => select(current => current?.id === id && current.pinned ? null : { id, pinned: true }),
    close,
  }
}

export function FooterUsagePopover({ state, kind, label, trigger, children }: {
  state: ReturnType<typeof useFooterUsagePopover>
  kind: 'context' | 'quota'
  label: string
  trigger: ReactNode
  children: ReactNode
}) {
  const { id, open, pinned, preview, togglePin, close } = state
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const context = kind === 'context'
  useBrowserOcclusion(open)
  useOutsidePress(open, node => !!root.current?.contains(node), close)
  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (root.current?.contains(document.activeElement)) button.current?.focus({ preventScroll: true })
      close()
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open, close])

  return <div ref={root} className={styles.root} data-codex-quota={context ? undefined : ''}
    onPointerEnter={event => { if (event.pointerType !== 'touch') preview() }}
    onPointerLeave={() => { if (!pinned && !root.current?.querySelector(':focus-visible')) close() }}
    onFocus={event => { if (event.target.matches(':focus-visible')) preview() }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}
    onClick={event => event.stopPropagation()}>
    <button ref={button} type="button" className={styles.trigger} data-context-indicator={context ? '' : undefined}
      aria-label={context ? label : undefined} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-describedby={context && open ? id : undefined} onClick={togglePin}>
      {trigger}
    </button>
    {open && <div id={id} className={styles.panel} role={context ? 'tooltip' : 'region'} aria-label={context ? undefined : label}>
      {children}
    </div>}
  </div>
}
