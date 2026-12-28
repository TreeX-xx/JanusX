// weave:workbench-conversation-agent-monitor
// Runs inside the existing DSH host. Never acquire or resume a child just to read it.
import { childHistory } from './subagent-history.mjs'

const text = content => Array.isArray(content) ? content.filter(b => b.type === 'text').map(b => b.text).join('\n') : ''
const outcome = reason => reason === 'aborted' ? 'interrupted' : ['error', 'blocked', 'max-tokens', 'refusal'].includes(reason) ? 'failed' : 'completed'

function project(events) {
  const items = [], calls = new Map()
  let turnId, status = 'pending'
  for (const { type, data, seq } of events) {
    if (type === 'turn/start') { turnId = String(seq); status = 'running' }
    if (turnId === undefined) continue
    if (type === 'turn/end') status = outcome(data.reason?.kind)
    else if (type === 'user/message' && ['user', 'agent-message', 'subagent'].includes(data.source?.kind)) {
      const prompt = text(data.content)
      if (prompt) items.push({ id: 'input:' + seq, turnId, type: 'userMessage', text: prompt, status: 'completed' })
    } else if (type === 'assistant/message') {
      const result = text(data.message?.content)
      if (result) items.push({ id: 'answer:' + seq, turnId, type: 'agentMessage', text: result, status: data.interrupted ? 'interrupted' : 'completed' })
    } else if (type === 'tool/call') {
      const item = { id: 'tool:' + seq, turnId, type: 'commandExecution', activity: data.name,
        text: data.name + '\n' + data.arguments, status: 'inProgress' }
      calls.set(data.callId, item)
      items.push(item)
    } else if (type === 'tool/result') {
      const call = calls.get(data.message?.source?.callId)
      if (call) {
        call.text += '\n' + text(data.message.content)
        call.status = data.message.isError ? 'failed' : 'completed'
      }
    }
  }
  return { items, status, turnId }
}

export function dshChildren(ctx, emit, active) {
  const rows = new Map()
  const partials = new Map()
  let mode = 'terminal'
  const setStatus = (row, status) => {
    if (!row || row.status === status) return
    row.status = status
    emit({ type: 'child', ...row })
  }
  ctx.on('subagent/start', info => {
    const row = rows.get(info.id)
    if (!row || info.parentSessionId !== row.sessionId) return
    row.run = info.runId
    setStatus(row, 'running')
  })
  ctx.on('subagent/end', info => {
    const row = rows.get(info.id)
    if (!row || info.parentSessionId !== row.sessionId || row.run && info.runId !== row.run) return
    setStatus(row, outcome(info.stopReason))
  })
  return {
    clear() { rows.clear(); partials.clear() },
    setMode(next) { mode = next },
    stream(agent, frame) {
      const id = agent?.session?.id
      if (!rows.has(id)) return
      if (frame.type === 'start') partials.delete(id)
      if (frame.type === 'chunk' && frame.chunk.type === 'text-delta') {
        partials.set(id, ((partials.get(id) ?? '') + frame.chunk.text).slice(0, 32000))
      }
    },
    observe(session, event, turn) {
      const root = active()?.session
      if (!root) return
      if (session === root && event.type === 'subagent/catalog' && turn && session.isOwnSeq?.(event.seq)) {
        const { childId: threadId, mode, label, name } = event.data
        if (!['continuable', 'one-shot'].includes(mode) || !threadId || rows.has(threadId) ||
            !ctx.get('sessionQuery')?.observeSession) return
        const row = { sessionId: root.id, threadId, parentTurnId: turn, title: (label || name || threadId).slice(0, 160), mode }
        rows.set(threadId, row)
        setStatus(row, 'running')
      } else if (session.header?.parentSession === root.id && session.header.origin === 'subagent') {
        const row = rows.get(session.id)
        if (['turn/start', 'assistant/message', 'turn/end'].includes(event.type)) partials.delete(session.id)
        if (event.type === 'turn/start') setStatus(row, 'running')
        if (event.type === 'turn/end') setStatus(row, outcome(event.data.reason?.kind))
      }
    },
    async command(command) {
      const { sessionId, threadId } = command
      const row = rows.get(threadId), root = active()
      const current = () => row && rows.get(threadId) === row && row.sessionId === sessionId && sessionId === root?.session.id &&
        row.parentTurnId === command.parentTurnId && active() === root && mode === 'conversation'
      if (!current()) return { type: 'blocked' }
      const query = ctx.get('sessionQuery')
      const view = await query.observeSession(threadId, { projectionMode: 'none' })
      let snapshot
      try {
        const { header, inheritedEventCount } = view
        if (header.id !== threadId || header.origin !== 'subagent' || header.parentSession !== sessionId) return { type: 'blocked' }
        const events = await view.data.readEvents(inheritedEventCount)
        if (!events.some(e => e.type === 'subagent/descriptor' && e.data.mode === row.mode)) return { type: 'blocked' }
        snapshot = project(events)
      } finally { view[Symbol.dispose]() }
      if (!current()) return { type: 'blocked' }
      const { items, status, turnId } = snapshot
      const partial = partials.get(threadId)
      if (status === 'running' && partial) items.push({ id: 'live:' + turnId, turnId, type: 'agentMessage', text: partial, status: 'inProgress' })
      const service = ctx.get('subagents')
      const readOnly = row.mode !== 'continuable' || typeof service?.prompt !== 'function'
      const agent = ctx.agents.get(threadId)
      const target = !readOnly && turnId && status === row.status && !row.waiting &&
        (status !== 'running' || agent && agent.status !== 'idle') ? { mode: status === 'running' ? 'steer' : 'start', turnId } : null
      if (command.type === 'child-read') return { type: 'history', status: row.waiting ? 'waiting' : row.status, target, readOnly,
        history: childHistory(items, command.history) }
      if (!target || command.type !== 'child-send' || command.target.turnId !== turnId || command.target.mode !== target.mode) return { type: 'blocked' }
      const result = await service.prompt({ requestId: command.id, childSessionId: threadId, delivery: target.mode === 'steer' ? 'steer' : 'queue',
        content: [{ type: 'text', text: command.text }] }, globalThis.AbortSignal.timeout(8000))
      return result?.messageId ? { type: 'sent', turnId: result.messageId } : { type: 'unknown' }
    },
    async wait(agent, next) {
      const row = rows.get(agent?.session?.id)
      if (!row) return next()
      row.waiting = (row.waiting ?? 0) + 1
      emit({ type: 'child', ...row, status: 'waiting' })
      try { return await next() }
      finally {
        row.waiting--
        if (!row.waiting) emit({ type: 'child', ...row })
      }
    },
  }
}
