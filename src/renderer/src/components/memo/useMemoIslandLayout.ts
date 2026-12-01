import { useLayoutEffect, useState, type RefObject } from 'react'
import { layoutMemoIslands, layoutMemoPanel, MEMO_PANEL_MAX_WIDTH, type MemoIslandLayout, type MemoIslandMode, type MemoIslandPane } from './memoLayout'

export function useMemoIslandLayout(trigger: RefObject<HTMLButtonElement | null>, island: HTMLElement | null, present: boolean, open: boolean) {
  const [placement, setPlacement] = useState<MemoIslandLayout | null>(null)
  const [active, setActive] = useState(false)
  const [pane, setPane] = useState<MemoIslandPane>('memo')

  useLayoutEffect(() => {
    if (!present) { setActive(false); return }
    const anchor = island ?? trigger.current?.closest<HTMLElement>('.janus-chat')
    if (!anchor) return
    let previousMode: MemoIslandMode | undefined

    const layout = () => {
      const visible = island ? island.dataset.stage === 'expanded' && island.dataset.view === 'chat' : trigger.current?.offsetParent !== null
      if (!visible) {
        setActive(false)
        previousMode = undefined
        return
      }
      const rect = anchor.getBoundingClientRect()
      let next: MemoIslandLayout
      if (island) {
        next = layoutMemoIslands({ main: rect, viewportHeight: window.innerHeight, previousMode, allowStacked: island.dataset.toolCompanion !== 'stacked' })
        if (next.mode === 'focus' && previousMode && previousMode !== 'focus') {
          if (document.activeElement?.closest('[data-island-companion][data-side="left"]')) setPane('memo')
          else if (document.activeElement?.closest('.janus-chat, .rt-room')) setPane('chat')
        }
      } else {
        const { box } = layoutMemoPanel({ hostLeft: rect.left, hostWidth: rect.width, hostTop: rect.top, hostHeight: rect.height, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight })
        next = { mode: 'parallel', memo: box, constrainedFiles: box.width < MEMO_PANEL_MAX_WIDTH }
      }
      previousMode = next.mode
      setPlacement(next)
      setActive(true)
    }

    const mutation = new MutationObserver(layout)
    mutation.observe(anchor, { attributes: true, attributeFilter: ['data-stage', 'data-view', 'style', 'hidden'] })
    const resize = new ResizeObserver(layout)
    resize.observe(anchor)
    // Adding or hiding titlebar tools moves the dock even at a fixed window size.
    const tools = island?.closest('.workbench-titlebar-end')
    if (tools) resize.observe(tools)
    window.addEventListener('resize', layout)
    window.visualViewport?.addEventListener('resize', layout)
    layout()
    return () => {
      mutation.disconnect()
      resize.disconnect()
      window.removeEventListener('resize', layout)
      window.visualViewport?.removeEventListener('resize', layout)
    }
  }, [trigger, island, present])

  const memoCoversChat = open && active && placement?.mode === 'focus' && pane === 'memo'
  useLayoutEffect(() => {
    const chat = island?.querySelector<HTMLElement>(':scope > .janus-island')
    if (!memoCoversChat || !chat) return
    const originalInert = chat.inert
    chat.inert = true
    return () => { chat.inert = originalInert }
  }, [island, memoCoversChat])

  return { placement, active, pane, setPane }
}
