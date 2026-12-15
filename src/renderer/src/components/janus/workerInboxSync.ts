// Note: .agents/notes/agent/superagent/superagent-interface.md
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import { useSuperAgentUIStore as store } from '../../stores/superagent-ui'

/** One serialized, coalescing reader per permitted workspace. Never dispatch work from a notification. */
export function connectWorkerInbox(api: SuperAgentAPI, workspaceIds: string[]) {
  let disposed = false
  const sources = new Map(workspaceIds.map(id => [id, {
    busy: false, dirty: false, manual: false, failures: 0, timer: undefined as number | undefined, read: new Set<string>(),
  }]))
  const setError = (id: string, failed: boolean) => store.setState(state => ({
    inboxErrors: [...state.inboxErrors.filter(key => key !== id), ...(failed ? [id] : [])],
  }))

  async function refresh(id: string) {
    const source = sources.get(id)
    if (!source || disposed) return
    if (source.busy) { source.dirty = true; return }
    source.busy = true
    window.clearTimeout(source.timer)
    const later = (delay: number) => { source.timer = window.setTimeout(() => void refresh(id), Math.max(50, delay)) }
    try {
      const items = await api.inbox(id)
      if (disposed) return
      // Accept into the application store before acknowledging. A silent baseline is still unread.
      store.setState(state => ({ inbox: [...state.inbox.filter(row => row.workspaceId !== id), ...items] }))
      const { readWorkerReports } = store.getState()
      const received: string[] = [], read: string[] = []
      let next = Infinity
      for (const item of items) {
        if (item.readAt !== undefined) continue
        const previous = readWorkerReports[JSON.stringify([id, item.workId])]
        if (source.read.has(item.id) || (item.resourceId && item.resourceId === previous)) read.push(item.id)
        else if (item.deliver || (source.manual && item.receivedAt === undefined)) received.push(item.id)
        else if (item.retryAt !== undefined) next = Math.min(next, item.retryAt)
      }
      source.read.clear()
      source.manual = false
      if (read.length || received.length) {
        try { await api.acknowledgeInbox(id, { received, read }) }
        catch (error) { read.forEach(key => source.read.add(key)); throw error }
        // Also refresh when a change event is lost between the commit and the IPC response.
        source.dirty = true
      } else if (Number.isFinite(next)) later(next - Date.now())
      if (disposed) return
      source.failures = 0
      setError(id, items.some(row => row.receivedAt === undefined && !row.deliver && row.retryAt === undefined) && !received.length && !read.length)
    } catch (error) {
      if (disposed) return
      console.error('[superagent] inbox synchronization failed', error)
      setError(id, true)
      if (++source.failures < 3) later(source.failures === 1 ? 1000 : 5000)
    } finally {
      source.busy = false
      if (source.dirty) { source.dirty = false; void refresh(id) }
    }
  }
  store.setState({
    inbox: store.getState().inbox.filter(row => sources.has(row.workspaceId)), inboxErrors: [],
    readInbox(ids) {
      const keys = new Set(ids), changed = new Set<string>()
      for (const row of store.getState().inbox) {
        if (row.readAt !== undefined || !keys.has(row.id)) continue
        sources.get(row.workspaceId)?.read.add(row.id)
        changed.add(row.workspaceId)
      }
      changed.forEach(id => void refresh(id))
    },
    retryInbox(id) {
      const source = sources.get(id)
      if (source) { source.manual = true; source.failures = 0; void refresh(id) }
    },
  })
  const update = ({ workspaceId }: { workspaceId: string }) => void refresh(workspaceId)
  const records = api.onChanged(update), schedule = api.onScheduleChanged(update), inbox = api.onInboxChanged(update)
  const workers = api.onWorkerChanged(worker => {
    if (['interrupted', 'failed', 'stopped', 'stopping'].includes(worker.phase)) update(worker)
  })
  const resume = () => workspaceIds.forEach(id => void refresh(id))
  window.addEventListener('focus', resume)
  resume()
  return () => {
    disposed = true
    records(); schedule(); inbox(); workers()
    window.removeEventListener('focus', resume)
    for (const source of sources.values()) window.clearTimeout(source.timer)
    store.setState({ inbox: [], inboxErrors: [], readInbox: () => {}, retryInbox: () => {} })
  }
}
