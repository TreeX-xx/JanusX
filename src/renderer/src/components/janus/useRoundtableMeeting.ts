import { useCallback, useEffect, useRef, useState } from 'react'
import type { RoundtableEventEnvelope, RoundtableState, RoundtableWorkspaceResource } from '../../../../shared/roundtable/events'
import { reduceRoundtableEvent } from '../../../../shared/roundtable/state'
import { EMPTY_AGENT_WORK_PROJECTION, reduceAgentWorkEvent } from './agentWorkProjection'
import { meetingKey, save, saved, savedObject } from './roundtableSession'

interface Submission { key: string; fingerprint: string; id: string; text: string }
const pendingKey = 'janusx.roundtable.submission'

/** Subscribe before reading. Snapshots and receipts can arrive behind their own events. */
export function useRoundtableMeeting() {
  const [state, setState] = useState<RoundtableState | null>(null)
  const snapshot = useRef<RoundtableState | null>(null)
  const [initialSession] = useState(() => saved(meetingKey, true))
  const session = useRef(initialSession)
  const buffered = useRef<RoundtableEventEnvelope[]>([])
  const [initialSubmission] = useState(() => savedObject<Submission>(pendingKey, true))
  const pending = useRef(initialSubmission)
  const starting = useRef(false)
  const alive = useRef(false)
  const locked = useRef(false)
  const syncing = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(Boolean(session.current))
  const [error, setError] = useState('')
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [work, setWork] = useState(EMPTY_AGENT_WORK_PROJECTION)
  const [receipt, setReceipt] = useState<Submission | null>(null)

  const acknowledge = useCallback((submission: Submission) => {
    if (pending.current?.id !== submission.id) return
    pending.current = null
    save(pendingKey, null, true)
    if (saved(submission.key) === submission.text) save(submission.key, null)
    setReceipt(submission)
  }, [])

  const install = useCallback((next: RoundtableState) => {
    if (!alive.current || next.sessionId !== session.current) return
    let latest = snapshot.current && snapshot.current.version > next.version ? snapshot.current : next
    const remaining = []
    for (const event of buffered.current.filter(item => item.sessionId === session.current).sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0))) {
      if (event.seq && event.seq <= latest.version) continue
      if (event.seq && event.seq > latest.version + 1) remaining.push(event)
      else latest = reduceRoundtableEvent(latest, event)
    }
    buffered.current = remaining
    snapshot.current = latest
    setState(latest)
    if (pending.current && latest.advanceKeys?.[pending.current.id]) acknowledge(pending.current)
  }, [acknowledge])

  const refresh = useCallback(async (fromHistory = false) => {
    const api = window.electron.roundtable
    const id = session.current
    if (!id || syncing.current === id) return
    if (!api) { setLoading(false); setError('Roundtable is unavailable'); return }
    syncing.current = id
    setError('')
    try {
      const next = await api.restore(id)
      if (!alive.current || session.current !== id) return
      if (next) {
        install(next)
        // A later broadcast may expose a gap while the restore IPC is already in flight.
        while (buffered.current.length && api.eventsSince && snapshot.current) {
          const from = snapshot.current.version
          const events = await api.eventsSince(id, from)
          if (!alive.current || session.current !== id) return
          buffered.current.push(...events)
          install(snapshot.current)
          if (snapshot.current.version <= from) break
        }
        setNeedsRefresh(buffered.current.length > 0)
        if (buffered.current.length) setError('missing-events')
      } else {
        session.current = null
        snapshot.current = null
        buffered.current = []
        setWork(EMPTY_AGENT_WORK_PROJECTION)
        setNeedsRefresh(false)
        save(meetingKey, null, true)
        setState(null)
        if (fromHistory) setError('meeting-unavailable')
      }
    } catch (cause) {
      if (alive.current && session.current === id) { setNeedsRefresh(true); setError(String(cause)) }
    } finally {
      if (syncing.current === id) {
        syncing.current = null
        if (alive.current) setLoading(false)
      }
    }
  }, [install])

  useEffect(() => {
    alive.current = true
    const unsubscribe = window.electron.roundtable?.onEvent(event => {
      if (event.sessionId !== session.current && !(starting.current && !session.current)) return
      if (event.type === 'session:save-failed') { setNeedsRefresh(true); setError('save-failed'); return }
      if (event.sessionId === session.current && (!event.seq || event.seq > (snapshot.current?.version ?? 0))) {
        setWork(current => reduceAgentWorkEvent(current, event))
      }
      buffered.current.push(event)
      const current = snapshot.current
      if (!current || current.sessionId !== event.sessionId) return
      install(current)
      if (buffered.current.length) void refresh()
    })
    void refresh()
    return () => { alive.current = false; unsubscribe?.() }
  }, [refresh, install])

  const command = async (run: () => Promise<void>) => {
    if (locked.current || loading || needsRefresh) return false
    locked.current = true
    setBusy(true)
    setError('')
    try { await run(); return true }
    catch (cause) { if (alive.current) setError(cause instanceof Error ? cause.message : String(cause)); return false }
    finally { locked.current = false; if (alive.current) setBusy(false) }
  }

  const send = (key: string, text: string, resources: RoundtableWorkspaceResource[], questionId?: string) => command(async () => {
    const api = window.electron.roundtable
    if (!api) throw new Error('Roundtable is unavailable')
    const current = snapshot.current
    const id = current?.sessionId
    const options = { expectedRound: current?.roundNumber, questionId }
    const fingerprint = JSON.stringify([id, options, text.trim(), id ? null : resources.map(item => item.workspaceId)])
    const submission = pending.current?.fingerprint === fingerprint && pending.current.key === key
      ? pending.current : { key, text, fingerprint, id: crypto.randomUUID() }
    pending.current = submission
    save(pendingKey, JSON.stringify(submission), true)
    starting.current = !id
    try {
      const next = id ? await api.advance(id, text.trim(), submission.id, options)
        : await api.start({ prompt: text.trim(), workspaceResources: resources, requestId: submission.id, returnOnStart: true })
      if (!alive.current || !next.sessionId) return
      session.current = next.sessionId
      save(meetingKey, next.sessionId, true)
      install(next)
      acknowledge(submission)
      if (buffered.current.length) void refresh()
    } finally { starting.current = false }
  })

  const update = (run: (id: string) => Promise<RoundtableState>) => command(async () => {
    const id = session.current
    if (id) install(await run(id))
  })

  const openMeeting = (id: string) => {
    if (locked.current || loading) return false
    if (snapshot.current?.sessionId === id && !needsRefresh) return true
    session.current = id
    snapshot.current = null
    buffered.current = []
    save(meetingKey, id, true)
    setState(null)
    setWork(EMPTY_AGENT_WORK_PROJECTION)
    setNeedsRefresh(false)
    setError('')
    setLoading(true)
    void refresh(true)
    return true
  }

  const newTopic = () => {
    if (locked.current || snapshot.current?.phase !== 'ended') return
    session.current = null
    snapshot.current = null
    buffered.current = []
    setState(null)
    setWork(EMPTY_AGENT_WORK_PROJECTION)
    setError('')
    save(meetingKey, null, true)
  }
  const pendingDraft = (key: string) => pending.current?.key === key ? pending.current.text : undefined
  return { state, pendingDraft, work, busy: busy || needsRefresh, error, loading, needsRefresh, restorePending: !!session.current && !state, receipt, refresh, send, update, openMeeting, newTopic }
}
