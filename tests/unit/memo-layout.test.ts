import { describe, expect, it } from 'vitest'
import {
  layoutMemoPanel,
  layoutMemoIslands,
  MEMO_PANEL_MARGIN,
  MEMO_PANEL_MAX_WIDTH,
  MEMO_PANEL_MIN_WIDTH,
} from '../../src/renderer/src/components/memo/memoLayout'

/** Centered standalone chat fixture. */
const islandAt = (viewportWidth: number) => {
  const hostWidth = Math.min(900, viewportWidth - 72)
  return { hostWidth, hostLeft: (viewportWidth - hostWidth) / 2, hostTop: 12, hostHeight: 460 }
}

describe('memo panel layout', () => {
  it('keeps both the panel and the host inside the viewport at every window width', () => {
    for (const viewportWidth of [800, 1000, 1200, 1400, 1444, 1600, 1920]) {
      const host = islandAt(viewportWidth)
      const { box, shift } = layoutMemoPanel({ ...host, viewportWidth, viewportHeight: 720 })
      const at = (what: string) => `${what} at viewport ${viewportWidth}`
      expect(box.left, at('panel left')).toBeGreaterThanOrEqual(MEMO_PANEL_MARGIN)
      expect(box.left + box.width, at('panel right')).toBeLessThanOrEqual(viewportWidth - MEMO_PANEL_MARGIN)
      expect(host.hostLeft + shift + host.hostWidth, at('host right')).toBeLessThanOrEqual(viewportWidth - MEMO_PANEL_MARGIN)
      expect(box.width, at('width')).toBeGreaterThanOrEqual(MEMO_PANEL_MIN_WIDTH)
      expect(box.width, at('width')).toBeLessThanOrEqual(MEMO_PANEL_MAX_WIDTH)
    }
  })

  it('leaves the host alone when the panel already fits beside it', () => {
    const viewportWidth = 1920
    const host = islandAt(viewportWidth)
    const { box, shift } = layoutMemoPanel({ ...host, viewportWidth, viewportHeight: 720 })
    expect(shift).toBe(0)
    expect(box.left + box.width).toBe(host.hostLeft - 12)
  })

  it('slides the host exactly as far as the panel reaches into it', () => {
    const viewportWidth = 1400
    const host = islandAt(viewportWidth)
    const { box, shift } = layoutMemoPanel({ ...host, viewportWidth, viewportHeight: 720 })
    // A 260px panel cannot fit in the 250px left margin with the 12px gap.
    expect(shift).toBeGreaterThan(0)
    expect(host.hostLeft + shift).toBe(box.left + box.width + 12)
  })

  it('never pushes the host off the right edge, even at the narrowest width', () => {
    for (const viewportWidth of [900, 980, 1100]) {
      const host = islandAt(viewportWidth)
      const { shift } = layoutMemoPanel({ ...host, viewportWidth, viewportHeight: 720 })
      expect(host.hostLeft + shift + host.hostWidth, `host right at ${viewportWidth}`).toBeLessThanOrEqual(viewportWidth - MEMO_PANEL_MARGIN)
    }
  })

  it('clamps the panel into a viewport narrower than its minimum width', () => {
    const { box } = layoutMemoPanel({ hostLeft: 40, hostWidth: 300, hostTop: 12, hostHeight: 400, viewportWidth: 220, viewportHeight: 600 })
    expect(box.left).toBeGreaterThanOrEqual(MEMO_PANEL_MARGIN)
    expect(box.left + box.width).toBeLessThanOrEqual(220 - MEMO_PANEL_MARGIN)
  })

  it('clamps the panel height into the viewport', () => {
    const { box } = layoutMemoPanel({ hostLeft: 400, hostWidth: 450, hostTop: 300, hostHeight: 600, viewportWidth: 1280, viewportHeight: 640 })
    expect(box.top + box.height).toBeLessThanOrEqual(640 - MEMO_PANEL_MARGIN)
    expect(box.height).toBeGreaterThan(0)
  })
})

describe('memo placement around the docked chat frame', () => {
  const main = { left: 700, top: 52, width: 760, height: 540 }

  it.each([
    [700, 'parallel', 460], [508, 'parallel', 440], [450, 'compact', 382], [388, 'compact', 320],
  ] as const)('fits the left slot at chat x=%i', (left, mode, width) => {
    const layout = layoutMemoIslands({ main: { ...main, left }, viewportHeight: 900 })
    expect(layout).toEqual({ mode, constrainedFiles: mode === 'compact',
      memo: { left: left - 56 - width, top: main.top, width, height: main.height } })
    expect(layout.memo.left).toBeGreaterThanOrEqual(MEMO_PANEL_MARGIN)
  })

  it('uses a lower pane only when it fits below the existing chat', () => {
    const anchor = { left: 100, top: 58, width: 650, height: 510 }
    const stacked = layoutMemoIslands({ main: anchor, viewportHeight: 872 })
    expect(stacked).toEqual({ mode: 'stacked', constrainedFiles: false, memo: { left: 100, top: 580, width: 460, height: 280 } })
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 871 })).toMatchObject({ mode: 'focus', memo: anchor })
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 900, allowStacked: false })).toMatchObject({ mode: 'focus', memo: anchor })
  })

  it('uses the same chat bounds for a single pane and folds files in a narrow frame', () => {
    const anchor = { left: 60, top: 52, width: 300, height: 400 }
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 500 })).toEqual({ mode: 'focus', memo: anchor, constrainedFiles: true })
  })

  it('recovers a second pane with room to spare after resizing', () => {
    const anchor = { ...main, left: 419 }
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 720, previousMode: 'focus' }).mode).toBe('focus')
    expect(layoutMemoIslands({ main: { ...anchor, left: 420 }, viewportHeight: 720, previousMode: 'focus' }).mode).toBe('compact')
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 927, previousMode: 'focus' }).mode).toBe('focus')
    expect(layoutMemoIslands({ main: anchor, viewportHeight: 928, previousMode: 'focus' }).mode).toBe('stacked')
  })
})
