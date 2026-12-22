import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Button, ScrollArea } from '@janusx/ui'
import { redo, redoDepth, selectAll, undo, undoDepth } from '@codemirror/commands'
import { gotoLine, openSearchPanel } from '@codemirror/search'
import type { EditorView } from '@codemirror/view'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { formatJson } from '@/lib/editor/language'
import { openReplace } from '@/lib/editor/search'
import styles from '../ui/ActionMenu.module.css'

export interface EditorMenuTarget {
  view: EditorView
  x: number
  y: number
}

export function EditorMenu({ target, json, close }: { target: EditorMenuTarget; json: boolean; close: () => void }) {
  const { view, x, y } = target
  const menu = useRef<HTMLDivElement>(null)
  useBrowserOcclusion(true)
  useLayoutEffect(() => {
    const el = menu.current!
    el.style.left = Math.max(8, Math.min(x, window.innerWidth - el.offsetWidth - 8)) + 'px'
    el.style.top = Math.max(8, Math.min(y, window.innerHeight - el.offsetHeight - 8)) + 'px'
    el.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
    const outside = (event: PointerEvent) => {
      if (!el.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [close, x, y])

  const { state } = view
  const editable = !state.readOnly
  const selected = state.selection.ranges.some(range => !range.empty)
  const selection = () => state.selection.ranges.map(range => state.sliceDoc(range.from, range.to)).join('\n')
  const insert = (text: string, userEvent: string) => {
    if (view.dom.isConnected && view.state.doc === state.doc && state.selection.eq(view.state.selection)) {
      view.dispatch({ ...state.replaceSelection(text), userEvent, scrollIntoView: true })
    }
  }
  const actions: Array<[string, boolean, () => unknown]> = [
    ['Undo', editable && undoDepth(state) > 0, () => undo(view)],
    ['Redo', editable && redoDepth(state) > 0, () => redo(view)],
    ['Cut', editable && selected, async () => { await navigator.clipboard.writeText(selection()); insert('', 'delete.cut') }],
    ['Copy', selected, () => navigator.clipboard.writeText(selection())],
    ['Paste', editable, async () => insert(await navigator.clipboard.readText(), 'input.paste')],
    ['Select all', true, () => selectAll(view)],
    ['Find', true, () => openSearchPanel(view)],
    ['Replace', editable, () => openReplace(view)],
    ['Go to line', true, () => gotoLine(view)],
  ]
  if (json && editable) actions.push(['Format JSON', true, () => formatJson(view)])
  return createPortal(<ScrollArea role="menu" ref={menu} aria-label={state.phrase('Edit')} className={styles.dropdownPanel}
    onContextMenu={event => event.preventDefault()}
    onKeyDown={event => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        close()
        view.focus()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
        const index = items.indexOf(document.activeElement as HTMLButtonElement)
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
      }
    }}>
    {actions.map(([name, enabled, action]) => <Button key={name} variant="ghost" role="menuitem" disabled={!enabled}
      onClick={() => {
        close()
        view.focus()
        void Promise.resolve(action()).catch(error => console.warn('Editor action failed', error))
      }}>{state.phrase(name)}</Button>)}
  </ScrollArea>, document.body)
}
