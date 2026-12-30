// weave:workbench-splits
import type { RefObject } from 'react'
import { useDividerDrag } from '@/hooks/useDividerDrag'
import styles from './TerminalArea.module.css'

export function PaneDivider({ containerRef, direction, ratio, onResize, quickSplit, min = .15 }: {
  containerRef: RefObject<HTMLDivElement>
  direction: 'horizontal' | 'vertical'
  ratio: number
  onResize(ratio: number): void
  quickSplit?: boolean
  min?: number
}) {
  const isHorizontal = direction === 'horizontal'
  const axis = isHorizontal ? 'x' : 'y'
  const { handlers } = useDividerDrag({
    axis,
    start(handle) {
      const rect = containerRef.current!.getBoundingClientRect()
      const size = isHorizontal ? rect.width : rect.height
      const gutter = isHorizontal ? handle.offsetWidth : handle.offsetHeight
      // Quick split gives every cell a trailing gutter, including the last one.
      const available = size + (quickSplit ? gutter : -gutter)
      return delta => { if (available > 0) onResize(ratio + delta / available) }
    },
  })

  return (
    <div className={styles.divider} data-direction={direction}>
      <div
        role="separator"
        aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
        aria-valuemin={Math.round(min * 100)}
        aria-valuemax={Math.round((1 - min) * 100)}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        className={styles.resize}
        {...handlers} data-resize-axis={axis}
        onDoubleClick={() => onResize(0.5)}
        onKeyDown={(event) => {
          const decrease = isHorizontal ? 'ArrowLeft' : 'ArrowUp'
          const increase = isHorizontal ? 'ArrowRight' : 'ArrowDown'
          if (![decrease, increase, 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          onResize(event.key === 'Home' ? min : event.key === 'End' ? 1 - min
            : ratio + (event.key === decrease ? -0.05 : 0.05))
        }}
      />
    </div>
  )
}
