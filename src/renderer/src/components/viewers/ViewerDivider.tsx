import { useDividerDrag } from '@/hooks/useDividerDrag'

export function ViewerDivider({ ratio, onResize }: { ratio: number; onResize: (value: number) => void }) {
  const change = (value: number) => onResize(Math.max(20, Math.min(80, value)))
  const { handlers } = useDividerDrag({
    axis: 'x',
    start(handle) {
      const width = handle.parentElement!.clientWidth - handle.offsetWidth
      return delta => { if (width > 0) change(ratio + delta * 100 / width) }
    },
  })
  return <div className="viewer-divider shrink-0 h-full" {...handlers} data-resize-axis="x"
    role="separator" aria-orientation="vertical" tabIndex={0}
    aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(ratio)}
    onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      change(event.key === 'Home' ? 20 : event.key === 'End' ? 80 : ratio + (event.key === 'ArrowLeft' ? -5 : 5))
    }}
  />
}
