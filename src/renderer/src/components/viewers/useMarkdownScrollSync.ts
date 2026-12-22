import { useEffect } from 'react'
import type { RefObject } from 'react'
import type { FindableEditor } from '@/lib/editor-find'
import { mapMarkdownScroll } from '@/lib/markdown-scroll'

export function useMarkdownScrollSync(containerRef: RefObject<HTMLDivElement>, editor: FindableEditor | null, enabled: boolean, content: string) {
  useEffect(() => {
    const container = containerRef.current
    const viewport = container?.querySelector<HTMLElement>('.preview-scroll-viewport')
    const preview = viewport?.querySelector<HTMLElement>('.markdown-preview')
    if (!editor || !viewport || !preview || !enabled) return
    let frame = 0
    const sync = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const rect = viewport.getBoundingClientRect()
        const blocks = [...preview.querySelectorAll<HTMLElement>('[data-source-line]')].map(block => ({
          source: editor.lineTop(Number(block.dataset.sourceLine)),
          target: block.getBoundingClientRect().top - rect.top + viewport.scrollTop,
        }))
        viewport.scrollTop = mapMarkdownScroll(
          editor.scroll.scrollTop, editor.scroll.scrollHeight - editor.scroll.clientHeight,
          viewport.scrollHeight - viewport.clientHeight, blocks,
        )
      })
    }
    const unsubscribe = editor.onLayoutChange(sync)
    const observer = new ResizeObserver(sync)
    observer.observe(viewport)
    observer.observe(preview)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      unsubscribe()
    }
  }, [containerRef, editor, enabled, content])
}
