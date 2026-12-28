import { dividerHighlight } from '@/lib/divider-highlight'
import { useState } from 'react'

export function ViewerDivider({ ratio, onResize }: { ratio: number; onResize: (value: number) => void }) {
  const [resizing, setResizing] = useState(false)
  const change = (value: number) => onResize(Math.max(20, Math.min(80, value)))
  return <div className="viewer-divider shrink-0 h-full" {...dividerHighlight} data-resize-axis="x" data-resizing={resizing}
    role="separator" aria-orientation="vertical" tabIndex={0}
    aria-valuemin={20} aria-valuemax={80} aria-valuenow={Math.round(ratio)}
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return
      event.currentTarget.setPointerCapture(event.pointerId)
      setResizing(true)
    }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      const rect = event.currentTarget.parentElement!.getBoundingClientRect()
      if (rect.width) change((event.clientX - rect.left) / rect.width * 100)
    }}
    onLostPointerCapture={() => setResizing(false)}
    onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      change(event.key === 'Home' ? 20 : event.key === 'End' ? 80 : ratio + (event.key === 'ArrowLeft' ? -5 : 5))
    }}
  />
}
