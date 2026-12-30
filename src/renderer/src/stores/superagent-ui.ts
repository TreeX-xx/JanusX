// weave:agent-superagent-work-items — presentation never owns execution.
import { create } from 'zustand'
import type { SuperAgentReport } from '../../../shared/superagent'
import type { WorkerInboxItem } from '../../../shared/ipc/superagent'

export function inboxPhase(item: WorkerInboxItem) {
  if (item.kind !== 'failure') return item.kind
  return item.resourceId ? 'report-failed' : 'failed'
}

const preferenceKey = 'janus:superagent-view'
interface Preferences {
  started: boolean
  restoreTab: boolean
  readWorkerReports: Record<string, string>
  archivedWork: Record<string, number>
}
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? '{}')
    // Older builds persisted the implicit SuperAgent default as if it were a user choice.
    const explicit = value.modeVersion === 1
    const started = explicit && value.started === true
    // An explicit legacy mode may have produced Worker reports without opening a tab.
    return { started: started || (explicit && value.agentMode === 'superagent'), restoreTab: started && value.restoreTab !== false,
      archivedWork: Object.fromEntries(Object.entries(value.archivedWork ?? {}).filter(([, v]) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0)) as Record<string, number>,
      readWorkerReports: Object.fromEntries(Object.entries(value.readWorkerReports ?? {}).filter(([, id]) => typeof id === 'string').slice(-200)) as Record<string, string> }
  } catch { return { started: false, restoreTab: false, readWorkerReports: {}, archivedWork: {} } }
}
function savePreferences(value: Preferences) {
  try { localStorage.setItem(preferenceKey, JSON.stringify({ modeVersion: 1, started: value.started, restoreTab: value.restoreTab,
    readWorkerReports: value.readWorkerReports, archivedWork: value.archivedWork })) } catch { /* Session preference remains usable. */ }
}

export interface SuperAgentNotice {
  id: string
  workspaceId: string
  workId: string
  conversationId: string
  title: string
  summary: string
  kind: SuperAgentReport['kind']
  createdAt: number
  silent?: boolean
}
interface SuperAgentUI extends Preferences {
  historyOpen: boolean
  workFocus: { workspaceId: string; workId: string; target?: 'decisions'; handled?: boolean } | null
  notices: SuperAgentNotice[]
  inbox: WorkerInboxItem[]
  inboxErrors: string[]
  readInbox(ids: string[]): void
  retryInbox(workspaceId: string): void
  start(): void
  rememberSessionSelected(): void
  markWorkerReportRead(workspaceId: string, workId: string, resourceId: string): void
  archiveWork(key: string, revision?: number): void
  addNotice(notice: SuperAgentNotice): void
}

export const useSuperAgentUIStore = create<SuperAgentUI>((set, get) => ({
  ...readPreferences(), historyOpen: false, workFocus: null, notices: [],
  inbox: [], inboxErrors: [], readInbox: () => {}, retryInbox: () => {},
  start: () => { set({ started: true, restoreTab: true }); savePreferences(get()) },
  rememberSessionSelected: () => { set({ restoreTab: false }); savePreferences(get()) },
  archiveWork: (key, revision) => {
    const archivedWork = { ...get().archivedWork }
    if (revision === undefined) delete archivedWork[key]
    else archivedWork[key] = revision
    set({ archivedWork })
    savePreferences(get())
  },
  markWorkerReportRead: (workspaceId, workId, resourceId) => {
    const key = JSON.stringify([workspaceId, workId])
    if (get().readWorkerReports[key] === resourceId) return
    set(state => ({ readWorkerReports: Object.fromEntries([...Object.entries(state.readWorkerReports).filter(([id]) => id !== key), [key, resourceId]].slice(-200)) }))
    savePreferences(get())
    const row = get().inbox.find(item => item.workspaceId === workspaceId && item.workId === workId && item.resourceId === resourceId)
    if (row && row.readAt === undefined) get().readInbox([row.id])
  },
  addNotice: notice => set(state => state.notices.some(row => row.id === notice.id) ? {} : {
    notices: [...state.notices, notice].slice(-100),
  }),
}))

// The feed retains the last target even outside its usual page of results.
// UI consumers react only once per request, including repeated clicks on the same work.
export function usePendingWorkFocus() {
  return useSuperAgentUIStore(state => state.workFocus?.handled ? null : state.workFocus)
}
export function finishWorkFocus(request: NonNullable<SuperAgentUI['workFocus']>) {
  if (useSuperAgentUIStore.getState().workFocus === request) useSuperAgentUIStore.setState({ workFocus: { ...request, handled: true } })
}
