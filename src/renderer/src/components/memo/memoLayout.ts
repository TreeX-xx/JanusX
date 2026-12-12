import { ISLAND_ACTION_RAIL_WIDTH } from '../island/islandLayout'

export const MEMO_PANEL_GAP = 12
export const MEMO_PANEL_MIN_WIDTH = 260
export const MEMO_PANEL_MAX_WIDTH = 460
/** Keeps the panel off the viewport edges and bounds the host's slide. */
export const MEMO_PANEL_MARGIN = 12
export const MEMO_PANEL_MIN_HEIGHT = 220

export interface MemoPanelBox {
  left: number
  top: number
  width: number
  height: number
}

export interface MemoPanelLayout {
  box: MemoPanelBox
  /** How far the host may slide right to clear the panel, clamped so it stays on screen. */
  shift: number
}

export type MemoIslandMode = 'parallel' | 'compact' | 'stacked' | 'focus'
export type MemoIslandPane = 'chat' | 'memo'

export interface MemoIslandLayout {
  mode: MemoIslandMode
  memo: MemoPanelBox
  constrainedFiles: boolean
}

// Leave room for the 148px file list, frame padding and a 250px document.
const INLINE_FILES_MIN_WIDTH = 430

/** The dock owns the chat frame. Only place the memo around its visible bounds.
 * Note: .agents/notes/knowledge/memo/user-todo-janus.md */
export function layoutMemoIslands({ main, viewportHeight, previousMode, allowStacked = true }: {
  main: MemoPanelBox
  viewportHeight: number
  previousMode?: MemoIslandMode
  allowStacked?: boolean
}): MemoIslandLayout {
  const right = main.left - ISLAND_ACTION_RAIL_WIDTH - 8
  const availableWidth = right - MEMO_PANEL_MARGIN
  const recovery = previousMode === 'stacked' || previousMode === 'focus' ? 32 : 0
  if (availableWidth >= 320 + recovery) {
    const width = Math.min(MEMO_PANEL_MAX_WIDTH, availableWidth)
    const constrainedFiles = width < INLINE_FILES_MIN_WIDTH
    return { mode: constrainedFiles ? 'compact' : 'parallel', constrainedFiles,
      memo: { left: right - width, top: main.top, width, height: main.height } }
  }

  const top = main.top + main.height + MEMO_PANEL_GAP
  const below = viewportHeight - MEMO_PANEL_MARGIN - top
  if (allowStacked && below >= 280 + (previousMode === 'focus' ? 32 : 0)) {
    const width = Math.min(MEMO_PANEL_MAX_WIDTH, main.width)
    return { mode: 'stacked', constrainedFiles: width < INLINE_FILES_MIN_WIDTH,
      memo: { left: main.left, top, width, height: Math.min(main.height, below) } }
  }

  return { mode: 'focus', memo: main, constrainedFiles: main.width < INLINE_FILES_MIN_WIDTH }
}

/** Standalone chat fallback: dock against its visual (possibly scaled) box. */
export function layoutMemoPanel(host: {
  hostLeft: number
  hostWidth: number
  hostTop: number
  hostHeight: number
  viewportWidth: number
  viewportHeight: number
}): MemoPanelLayout {
  const { hostLeft, hostWidth, hostTop, hostHeight, viewportWidth, viewportHeight } = host
  const width = Math.min(
    MEMO_PANEL_MAX_WIDTH,
    Math.max(MEMO_PANEL_MIN_WIDTH, hostLeft - MEMO_PANEL_GAP - MEMO_PANEL_MARGIN),
    Math.max(1, viewportWidth - MEMO_PANEL_MARGIN * 2)
  )
  const left = Math.max(
    MEMO_PANEL_MARGIN,
    Math.min(hostLeft - MEMO_PANEL_GAP - width, viewportWidth - MEMO_PANEL_MARGIN - width)
  )
  const top = Math.max(MEMO_PANEL_MARGIN, Math.min(hostTop, viewportHeight - MEMO_PANEL_MARGIN - 1))
  const height = Math.max(1, Math.min(Math.max(MEMO_PANEL_MIN_HEIGHT, hostHeight), viewportHeight - top - MEMO_PANEL_MARGIN))
  const box: MemoPanelBox = { left, top, width, height }
  // Only slide the host when the panel actually reaches into it.
  const overlap = box.left + box.width + MEMO_PANEL_GAP - hostLeft
  const shiftRoom = Math.max(0, viewportWidth - MEMO_PANEL_MARGIN - hostLeft - hostWidth)
  return { box, shift: Math.min(Math.max(0, overlap), shiftRoom) }
}
