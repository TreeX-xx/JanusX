import type { PointerEvent } from 'react'

// Use the coordinate along the handle, independent of the panel's changing size.
function positionHighlight({ currentTarget, nativeEvent }: PointerEvent<HTMLElement>) {
  const position = currentTarget.dataset.resizeAxis === 'x' ? nativeEvent.offsetY : nativeEvent.offsetX
  currentTarget.style.setProperty('--divider-position', position + 'px')
}

export const dividerHighlight = {
  onPointerMoveCapture: positionHighlight,
  onPointerDownCapture: positionHighlight,
}
