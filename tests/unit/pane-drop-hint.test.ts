import { describe, expect, it } from 'vitest'
import { getPaneDropHint, midpointInsertIndex, SPLIT_RATIO_EQUAL } from '../../src/renderer/src/lib/pane-drop-hint'

function fakeElement(width: number, height: number, left = 0, top = 0): HTMLElement {
  return {
    getBoundingClientRect: () => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    }),
  } as HTMLElement
}

describe('getPaneDropHint', () => {
  /*-- 700x420 pane：zoneX = min(max(196, 56), 320) = 196，zoneY = min(max(117.6, 56), 320) ≈ 117.6 --*/
  const pane = fakeElement(700, 420)

  it('triggers left/right split zones generously (28% of width, min 56px)', () => {
    expect(getPaneDropHint(pane, 100, 300)).toBe('left')
    expect(getPaneDropHint(pane, 196, 300)).toBe('left')
    expect(getPaneDropHint(pane, 197, 300)).toBe('center')
    expect(getPaneDropHint(pane, 700 - 100, 300)).toBe('right')
    expect(getPaneDropHint(pane, 700 - 196, 300)).toBe('right')
    expect(getPaneDropHint(pane, 700 - 197, 300)).toBe('center')
  })

  it('triggers top/bottom zones below the tab strip', () => {
    expect(getPaneDropHint(pane, 350, 100)).toBe('top')
    expect(getPaneDropHint(pane, 350, 420 - 100)).toBe('bottom')
    expect(getPaneDropHint(pane, 350, 210)).toBe('center')
  })

  it('treats the tab strip as merge zone to avoid accidental top splits', () => {
    expect(getPaneDropHint(pane, 350, 10)).toBe('center')
    expect(getPaneDropHint(pane, 350, 36)).toBe('center')
  })

  it('prefers left/right over top/bottom in corners', () => {
    expect(getPaneDropHint(pane, 50, 60)).toBe('left')
    expect(getPaneDropHint(pane, 700 - 50, 60)).toBe('right')
  })

  it('keeps a usable zone on small panes via the 56px floor', () => {
    const small = fakeElement(160, 120)
    /*-- 28% = 44.8px < 56px 下限 → zoneX = 56；120px 高时上下 zone 各 56，仅 y∈(56,64) 为 center --*/
    expect(getPaneDropHint(small, 50, 80)).toBe('left')
    expect(getPaneDropHint(small, 70, 60)).toBe('center')
    expect(getPaneDropHint(small, 70, 80)).toBe('bottom')
  })

  it('keeps a dragged edge stable until the pointer clears the boundary', () => {
    expect(getPaneDropHint(pane, 203, 210, 'left')).toBe('left')
    expect(getPaneDropHint(pane, 205, 210, 'left')).toBe('center')
    expect(getPaneDropHint(pane, 191, 210, 'center')).toBe('center')
    expect(getPaneDropHint(pane, 187, 210, 'center')).toBe('left')
    expect(getPaneDropHint(pane, 350, 36, 'top')).toBe('center')
    expect(getPaneDropHint(fakeElement(160, 120), 80, 60, 'bottom')).toBe('center')
  })

  it('uses a fixed equal split ratio for edge drops (preview equals result)', () => {
    expect(SPLIT_RATIO_EQUAL).toBe(0.5)
  })
})

describe('midpointInsertIndex', () => {
  /*-- 三个 144px tab 紧排：中线分别在 72 / 216 / 360 --*/
  const tabs = [
    { left: 0, width: 144 },
    { left: 144, width: 144 },
    { left: 288, width: 144 },
  ]

  it('inserts before the tab whose midpoint the pointer precedes', () => {
    expect(midpointInsertIndex(tabs, 10)).toBe(0)
    expect(midpointInsertIndex(tabs, 100)).toBe(1)
    expect(midpointInsertIndex(tabs, 300)).toBe(2)
  })

  it('appends past the last midpoint and handles empty strips', () => {
    expect(midpointInsertIndex(tabs, 400)).toBe(3)
    expect(midpointInsertIndex(tabs, 360)).toBe(3)
    expect(midpointInsertIndex([], 50)).toBe(0)
  })
})
