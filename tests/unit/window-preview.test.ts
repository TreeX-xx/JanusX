// weave:workbench-splits
import { expect, it } from 'vitest'
import { previewBounds, toViewBounds } from '../../src/main/windows/view-bounds'
import { bindPreviewTerminal, forgetPreviewTerminal, previewOwner } from '../../src/main/computer/preview'

it('keeps the same top-right inset across split orientations, zoom and negative display origins', () => {
  const host = { x: -1800, y: -50, width: 1600, height: 1000 }
  for (const x of [0, 600]) for (const y of [0, 400]) {
    const pane = toViewBounds({ x, y, width: 600, height: 400 }, 1.25)
    const box = previewBounds(host, pane, false)!
    expect(box.x + box.width).toBe(host.x + pane.x + pane.width - 12)
    expect(box.y).toBe(host.y + pane.y + 12)
    expect(box.width).toBeLessThanOrEqual(256)
  }
  expect(previewBounds(host, { x: 0, y: 0, width: 120, height: 340 }, false)).toBeUndefined()
})

it('never uses a CLI name or reuses a previous terminal binding', () => {
  const a = bindPreviewTerminal('a')
  const b = bindPreviewTerminal('b')
  expect(previewOwner(a)).toBe('terminal:a')
  expect(previewOwner('codex')).toBeUndefined()
  expect(previewOwner()).toBeUndefined()
  forgetPreviewTerminal('a')
  expect(previewOwner(a)).toBeUndefined()
  expect(previewOwner(b)).toBe('terminal:b')
  forgetPreviewTerminal('b')
})
