// weave:workbench-splits
import { expect, it, vi } from 'vitest'
import { CodexLive } from '../../src/main/computer/codex-preview'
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

const edge = { app: 'Microsoft Edge', title: 'Wikipedia', pid: 41, id: 100, display: 1 }
const other = { ...edge, id: 201, title: 'News' }
const header = (title: string) => 'Window: "' + title + '", App: Microsoft Edge.'
function tool(...texts: string[]) {
  return { type: 'mcpToolCall', server: 'cua_repl', tool: 'js', status: 'completed',
    result: { content: texts.map(text => ({ type: 'text', text })) } }
}
function preview() {
  const host = { list: vi.fn(async () => [edge, other]), show: vi.fn(), close: vi.fn() }
  return { ...host, live: new CodexLive(host) }
}

it('waits for a unique native header and keeps the live source across screenshots', async () => {
  const { live, list, show } = preview()
  const call = tool(header('Wikipedia'))
  for (const patch of [{ server: 'other' }, { tool: 'js_reset' }, { status: 'failed' }, { type: 'agentMessage' }]) {
    live.observe('a', 'first', { ...call, ...patch })
  }
  expect(show).not.toHaveBeenCalled()
  live.observe('a', 'first', tool('Inventory\n' + header('Wikipedia')))
  expect(list).not.toHaveBeenCalled()
  expect(show.mock.calls).toEqual([['terminal:a', 'codex:first']])
  const grouped = { ...edge, title: 'Wikipedia - 选项卡组 Wi-Fi 的一部分 - Microsoft Edge' }
  list.mockResolvedValueOnce([grouped])
  live.observe('a', 'first', { ...tool('<app_specific_instructions>\nhelp\n</app_specific_instructions>\n'
    + header('Wikipedia') + '\n0 标准窗口 ' + grouped.title + ', URL: wikipedia.org/'), type: 'McpToolCall' })
  await vi.waitFor(() => expect(show).toHaveBeenLastCalledWith('terminal:a', 'codex:first', grouped))
  live.observe('a', 'first', { ...call, result: { content: [{ type: 'image' }] } })
  expect(show).toHaveBeenCalledTimes(2)
  list.mockResolvedValueOnce([edge, { ...edge, id: 300 }])
  live.observe('a', 'first', call)
  await vi.waitFor(() => expect(show).toHaveBeenLastCalledWith('terminal:a', 'codex:first', undefined))
})

it('does not let late enumeration replace another target or reopen a dismissed preview', async () => {
  const { live, show, list } = preview()
  const pending = Promise.withResolvers<typeof edge[]>()
  list.mockReturnValueOnce(pending.promise)
  live.observe('a', 'first', tool(header('Wikipedia')))
  live.observe('a', 'first', tool(header('News')))
  await vi.waitFor(() => expect(show).toHaveBeenCalledWith('terminal:a', 'codex:first', other))
  pending.resolve([edge])
  live.observe('b', 'second', tool(header('News')))
  live.dismiss('terminal:b')
  live.observe('b', 'second', tool(header('Wikipedia')))
  live.observe('a', 'first', tool(header('Wikipedia')))
  await vi.waitFor(() => expect(show).toHaveBeenLastCalledWith('terminal:a', 'codex:first', edge))
  expect(show).toHaveBeenCalledTimes(2)
  live.observe('a', 'first', tool(header('Wikipedia'), header('News')))
  expect(show).toHaveBeenLastCalledWith('terminal:a', 'codex:first')
})

it('expires only the finished turn and cancels stale timers on reuse', () => {
  vi.useFakeTimers()
  try {
    const { live, close, show } = preview()
    for (const id of ['a', 'b']) {
      live.observe(id, 'work', tool())
      live.end(id, true)
    }
    vi.advanceTimersByTime(2999)
    expect(close).not.toHaveBeenCalled()
    live.observe('a', 'next', tool())
    expect(show).toHaveBeenLastCalledWith('terminal:a', 'codex:next')
    vi.advanceTimersByTime(1)
    expect(close.mock.calls).toEqual([['terminal:a', 'codex:work'], ['terminal:b', 'codex:work']])
  } finally {
    vi.useRealTimers()
  }
})
