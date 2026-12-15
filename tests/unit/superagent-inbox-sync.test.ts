import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SuperAgentAPI, WorkerInboxAck, WorkerInboxItem } from '../../src/shared/ipc/superagent'
import { useSuperAgentUIStore as store } from '../../src/renderer/src/stores/superagent-ui'
import { connectWorkerInbox } from '../../src/renderer/src/components/janus/workerInboxSync'

const item: WorkerInboxItem = { id: 'superagent-inbox:one', workspaceId: 'a', workId: 'work', title: 'Report', kind: 'ready',
  summary: 'Done', conversationId: 'topic', resourceId: 'version', createdAt: 1, deliver: true }
let close: (() => void) | undefined
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  close?.()
  store.setState({ readWorkerReports: {} })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function connect(initial: WorkerInboxItem[]) {
  let rows = initial
  const inbox = vi.fn(async () => rows)
  const acknowledgeInbox = vi.fn(async (scope: string, ack: WorkerInboxAck) => {
    expect(scope).toBe('a')
    expect(store.getState().inbox).toEqual(rows)
    rows = rows.map(row => ({ ...row, deliver: false, receivedAt: 2, readAt: ack.read.includes(row.id) ? 3 : row.readAt }))
  })
  const listen = vi.fn(() => vi.fn())
  const api = { inbox, acknowledgeInbox, onChanged: listen, onInboxChanged: listen, onWorkerChanged: listen, onScheduleChanged: listen }
  return { start: () => { close = connectWorkerInbox(api as unknown as SuperAgentAPI, ['a']) }, inbox, acknowledgeInbox,
    replace: (next: WorkerInboxItem[]) => { rows = next; window.dispatchEvent(new Event('focus')) } }
}

it('recovers a failed initial read and separates presentation, summary read, and newer report identities', async () => {
  const test = connect([item])
  test.inbox.mockRejectedValueOnce(new Error('transient'))
  test.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(store.getState().inboxErrors).toEqual(['a'])
  await vi.advanceTimersByTimeAsync(1000)
  expect(test.acknowledgeInbox).toHaveBeenCalledExactlyOnceWith('a', { received: [item.id], read: [] })
  expect(store.getState().inboxErrors).toEqual([])
  store.getState().readInbox([item.id])
  await vi.advanceTimersByTimeAsync(0)
  expect(store.getState().inbox[0].readAt).toBe(3)
  test.replace([{ ...item, id: 'next', resourceId: 'revision' }])
  await vi.advanceTimersByTimeAsync(0)
  expect(store.getState().inbox.map(row => [row.id, row.readAt])).toEqual([['next', undefined]])
  test.replace([])
  await vi.advanceTimersByTimeAsync(0)
  expect(store.getState().inbox).toEqual([])
})

it('does not spend more attempts on an exhausted delivery until a manual retry', async () => {
  const test = connect([{ ...item, deliver: false }])
  test.start()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(test.acknowledgeInbox).not.toHaveBeenCalled()
  expect(store.getState().inboxErrors).toEqual(['a'])
  store.getState().retryInbox('a')
  await vi.advanceTimersByTimeAsync(0)
  expect(test.acknowledgeInbox).toHaveBeenCalledExactlyOnceWith('a', { received: [item.id], read: [] })
  expect(store.getState().inboxErrors).toEqual([])
})

it('imports only matching legacy report reads and never acknowledges an unmounted reader', async () => {
  store.setState({ readWorkerReports: { [JSON.stringify(['a', 'work'])]: 'version' } })
  const test = connect([item])
  test.start()
  await vi.advanceTimersByTimeAsync(0)
  expect(test.acknowledgeInbox).toHaveBeenCalledExactlyOnceWith('a', { received: [], read: [item.id] })
  test.replace([{ ...item, id: 'later', resourceId: 'later' }])
  close?.()
  await vi.advanceTimersByTimeAsync(0)
  expect(test.acknowledgeInbox).toHaveBeenCalledTimes(1)
  expect(store.getState().inbox).toEqual([])
})
