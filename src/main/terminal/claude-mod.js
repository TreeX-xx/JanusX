// Loaded by Claude Code, not by Electron. Kept as source so the native Mods
// validator sees the original module, and never an Electron bundle.
import { endpoint, token, terminalId } from './connection.js'

let sessionId = null
let sequence = 0
let events = []
let eventBytes = 0
let overflow = false
let flushing = false
let currentTurn = null
const blocked = new Set()
const executions = new Map()
const finishedTasks = new Map()
const activeTools = new Map()
// weave:workbench-conversation-agent-monitor. Only direct Agent tool calls
// are eligible. Team members, internal loops and plugin tasks stay separate.
const children = new Map()
let childTick = 0
const metaPrompts = new Set()
let userPrompts = []
let settings = null
let originalEffort
let settingsBusy = false
let ultracodeDirty = true
let internalEffortArgs = null

// Native Mods has no runtime getSettings API. Read only the local command's
// paired transcript output, never assistant text or terminal escape sequences.
// Pinned native protocol and limits: weave:workbench-conversation-native-chat
async function effortCommand($, args) {
  const before = (await $.session.messages()).length
  internalEffortArgs = args
  try {
    await $.command.run({ command: 'effort', args })
    const rows = (await $.session.messages()).slice(before)
    for (let i = 0; i < rows.length - 1; i++) {
      if (rows[i].role !== 'user' || !rows[i].text.includes('<command-name>/effort</command-name>') ||
        !rows[i].text.includes(`<command-args>${args}</command-args>`)) continue
      const output = rows[i + 1]
      const match = output.role === 'user' && output.text.match(/^<local-command-stdout>([\s\S]*)<\/local-command-stdout>$/)
      if (match) return match[1]
    }
    throw new Error('Claude did not confirm the native effort command; check the terminal before retrying')
  } finally { internalEffortArgs = null }
}

async function readUltracode($) {
  const help = await effortCommand($, 'help')
  const status = await effortCommand($, 'status')
  if (!help.startsWith('Usage: /effort [') || !/^(?:Effort level: auto(?: \(currently (?:low|medium|high|xhigh|max)(?:, set by your organization)?\))?|Current effort level: (?:low|medium|high|xhigh|max) \([^\n]*\))(?: · Ultracode on)?$/.test(status)) {
    throw new Error('Unsupported native Claude effort status')
  }
  const value = { enabled: status.endsWith(' · Ultracode on'),
    available: help.split('\n')[0].includes('|ultracode [on|off]'), model: await $.session.model() }
  record('ultracode', value)
  return value
}
let planSource = null
let lastTodos = null
let planReads = Promise.resolve()
let displayMode = 'terminal'
const questions = new Map()

function releaseQuestions(turnId, native = false) {
  for (const pending of questions.values()) if (!turnId || pending.turnId === turnId) {
    if (!pending.reply) pending.reply = native ? { native: true } : { cancelled: true }
  }
}

async function askQuestion($, e, signal) {
  const id = `question:${e.tool_use_id}`
  const pending = { turnId: currentTurn, reply: null }
  questions.set(id, pending)
  record('question', { id, toolUseId: e.tool_use_id, turnId: currentTurn, questions: e.questions })
  try {
    // Mods API waits do not spend the Hook's own execution budget. A local
    // Promise (or clock.sleep) does, and expires while a human reads the question.
    // Each HTTP wait is bounded; the question itself has no idle timeout.
    while (!pending.reply && !signal?.aborted) {
      const response = await $.http.fetch(endpoint + '/question-wait', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JanusX-Token': token },
        body: JSON.stringify({ terminalId, sessionId, requestId: id }) })
      if (!response.ok) return pending.reply ?? { native: true }
    }
    return signal?.aborted ? { cancelled: true } : pending.reply
  } catch {
    return signal?.aborted ? { cancelled: true } : pending.reply ?? { native: true }
  } finally {
    questions.delete(id)
    // An answer is resolved by tool.complete, not by the bridge accepting it.
    if (signal?.aborted) record('question.resolved', { id })
  }
}

function recordPlan(turnId, rows, source) {
  if (!turnId || turnId !== currentTurn) return
  if (!Array.isArray(rows) || rows.length > 100 || !rows.every(row => row &&
    typeof (source === 'tasks' ? row.subject : row.content) === 'string' && ['pending', 'in_progress', 'completed'].includes(row.status))) {
    record('plan.unavailable', { turnId }); return
  }
  const plan = rows.map(row => ({ step: (source === 'tasks' ? row.subject : row.content).slice(0, 2000),
    status: row.status === 'in_progress' ? 'inProgress' : row.status }))
  planSource = source
  if (source === 'todos') lastTodos = rows.map(row => ({ content: row.content.slice(0, 2000), status: row.status }))
  record('plan.updated', { turnId, plan })
}

function refreshTasks($, turnId) {
  planSource = 'tasks'
  // Serialize readbacks so slower reads cannot replace a newer native list.
  planReads = planReads.then(async () => {
    if (turnId !== currentTurn) return
    try {
      const result = await $.tool.call({ tool: 'TaskList' })
      if (result.deny || result.isError) throw new Error('Native task list unavailable')
      recordPlan(turnId, result.result?.tasks, 'tasks')
    } catch { if (turnId === currentTurn) record('plan.unavailable', { turnId }) }
  })
  return planReads
}

async function resetSettings($) {
  if (!settings) return
  const restored = await $.env.set('CLAUDE_CODE_EFFORT_LEVEL', originalEffort)
  if (restored.deny) throw new Error(restored.deny)
  settings = null
  record('settings', { model: await $.session.model(), effort: null, override: false })
  $.ui.invalidate('ui.render')
}

function record(type, data) {
  if (overflow) return
  const event = { seq: ++sequence, type, data }
  const size = JSON.stringify(event).length
  if (events.length >= 4000 || eventBytes + size > 2000000) { overflow = true; return }
  events.push(event); eventBytes += size
}

// Completion belongs to the native lifecycle, not transcript visibility.
// See weave:workbench-conversation-native-chat.
function finishTask(taskId, status, toolUseId) {
  if (typeof taskId !== 'string' || !['completed', 'failed', 'killed', 'missing'].includes(status)) return
  if (!finishedTasks.has(taskId) || (finishedTasks.get(taskId) === 'missing' && status !== 'missing')) {
    finishedTasks.set(taskId, status)
    if (finishedTasks.size > 1000) finishedTasks.delete(finishedTasks.keys().next().value)
    record('task.complete', { taskId, toolUseId, status })
  }
  for (const [id, tool] of activeTools) if (tool.taskId === taskId || id === toolUseId) activeTools.delete(id)
}

function observeTaskNotification(e) {
  if (e.origin.kind !== 'task-notification' || typeof e.text !== 'string') return
  // The pinned CLI's machine envelope, never an assistant answer or user text.
  for (const match of e.text.matchAll(/<task-notification>\s*([\s\S]*?)<\/task-notification>/g)) {
    const envelope = match[1].split('<summary>')[0]
    const taskId = envelope.match(/<task-id>([\w-]+)<\/task-id>/)?.[1]
    const status = envelope.match(/<status>(completed|failed|killed)<\/status>/)?.[1]
    const toolUseId = envelope.match(/<tool-use-id>([\w-]+)<\/tool-use-id>/)?.[1]
    if (taskId && status) finishTask(taskId, status, toolUseId)
  }
}

function taskMissing(error, taskId) {
  const text = String(error).replace(/^(?:Error:\s*)+/, '').trim()
  const message = `No task found with ID: ${taskId}`
  return text === message || text === `<tool_use_error>${message}</tool_use_error>`
}

async function childState($, id, agents) {
  const child = children.get(id)
  if (!child) return null
  const agent = (agents ?? await $.agent.list()).find(row => row.id === id)
  if (!agent || agent.kind !== 'local_agent' || agent.parentId || agent.spawnedBy) return null
  const status = agent.status === 'killed' ? 'interrupted' : agent.status === 'idle' ? 'completed' : agent.status
  if (child.status !== status) {
    child.status = status
    record('child.status', { agentId: id, status })
  }
  const mode = status === 'running' ? 'steer' : ['completed', 'failed', 'interrupted'].includes(status) ? 'start' : null
  return { status, target: mode ? { mode, turnId: child.turnId } : null }
}

async function observeChildren($) {
  if (!children.size || ++childTick % 10) return
  const live = [...children].filter(([, child]) => ['pending', 'running', 'waiting'].includes(child.status))
  if (!live.length) return
  const agents = await $.agent.list()
  for (const [id] of live) await childState($, id, agents)
}

async function childCommand($, command) {
  if (sessionId !== command.sessionId || displayMode !== 'conversation') return { blocked: true }
  const agentId = command.agentId
  const state = await childState($, agentId)
  if (command.type === 'child-state') return state ? { ...state, partial: children.get(agentId)?.partial } : { readOnly: true }
  if (!state?.target || state.target.mode !== command.target.mode || state.target.turnId !== command.target.turnId ||
      sessionId !== command.sessionId || displayMode !== 'conversation' || await $.session.id() !== command.sessionId) return { blocked: true }
  // Do not use prompt.submit here: that would send the message to the parent.
  const receipt = await $.session.send({ to: { agentId }, text: command.text })
  if (receipt?.isDelivered === true) {
    const child = children.get(agentId)
    if (child && state.target.mode === 'start' && child.turnId === state.target.turnId) {
      child.status = 'pending'
      child.turnId = command.id
      record('child.status', { agentId, status: 'pending' })
    }
    return { delivered: true }
  }
  return { blocked: receipt?.isDelivered === false }
}

async function execute($, command) {
  try {
    let result
    if (command.type === 'child-state' || command.type === 'child-send') {
      result = await childCommand($, command)
    } else if (command.type === 'send') {
      result = await $.prompt.submit({ text: command.text, asUser: true })
      if (result?.drop === 'the session was stopped and nobody has sent input since') {
        throw new Error('Claude paused plugin input after a stop. Send the next message in the terminal to continue.')
      }
      if (result?.drop) throw new Error(String(result.drop))
    } else if (command.type === 'invoke') {
      if (command.name !== 'clear' || command.arguments) throw new Error('Use the native terminal for this command')
      if (currentTurn || settingsBusy) throw new Error('Wait until Claude is idle')
      await resetSettings($)
      result = await $.command.run({ command: command.name, args: command.arguments })
    } else if (command.type === 'display-mode') {
      displayMode = command.mode
      if (displayMode === 'conversation') ultracodeDirty = true
      if (displayMode === 'terminal') releaseQuestions(undefined, true)
    } else if (command.type === 'answer') {
      const pending = questions.get(command.requestId)
      if (!pending || pending.reply) throw new Error('Question expired')
      pending.reply = command.answer
    } else if (command.type === 'settings') {
      if (currentTurn || settingsBusy) throw new Error('Wait until Claude is idle before changing settings')
      settingsBusy = true
      try {
        const modelRow = (await $.config.list()).find(row => row.key === 'model')
        if (modelRow?.isLocked) throw new Error('Claude model is controlled by managed settings')
        const levels = ['low', 'medium', 'high', 'xhigh', 'max']
        const layers = await Promise.all(['user', 'project', 'local', 'flag', 'policy'].map(source => $.settings.read({ source })))
        const limits = layers.flatMap(layer => {
          const perModel = Object.entries(layer.modelSettings ?? {})
            .filter(([key]) => command.model.toLowerCase().includes(key.toLowerCase()))
            .map(([, value]) => value.maxEffortLevel).filter(cap => levels.includes(cap))
          return perModel.length ? perModel : [layer.maxEffortLevel]
        })
        if (command.effort !== null && (!levels.includes(command.effort) || limits.some(cap => levels.includes(cap) && levels.indexOf(command.effort) > levels.indexOf(cap)))) {
          throw new Error('Claude effort exceeds the model or organization limit')
        }
        // Native turn.step compares a rewritten effort with the incoming one.
        // On a model change an equal level can otherwise fall back to the new
        // model default. The worker-local env makes that explicit too.
        const applied = await $.env.set('CLAUDE_CODE_EFFORT_LEVEL', command.effort ?? originalEffort)
        if (applied.deny) throw new Error(applied.deny)
        settings = { model: command.model, effort: command.effort }
        record('settings', { ...settings, override: true })
        $.ui.invalidate('ui.render')
        result = settings
      } finally { settingsBusy = false }
    } else if (command.type === 'ultracode') {
      if (currentTurn || settingsBusy) throw new Error('Wait until Claude is idle before changing settings')
      if (typeof command.enabled !== 'boolean') throw new Error('Invalid Ultracode setting')
      settingsBusy = true
      let pending = false
      try {
        const state = await readUltracode($)
        if (command.enabled && (!state.available || settings && settings.model !== state.model)) {
          throw new Error('Ultracode requires a supported native session model; select it with /model in the terminal')
        }
        pending = true
        const output = await effortCommand($, command.enabled ? 'ultracode on' : 'ultracode off')
        result = await readUltracode($)
        pending = false
        if (result.enabled !== command.enabled) throw new Error(output.slice(0, 1000))
        ultracodeDirty = false
      } catch (error) {
        if (pending) record('ultracode', {})
        throw error
      } finally { settingsBusy = false }
    } else if (command.type === 'stop') {
      releaseQuestions(command.turnId)
      blocked.add(command.turnId)
      const toolIds = [...new Set([...command.toolIds, ...[...activeTools].filter(([, tool]) => tool.turnId === command.turnId).map(([id]) => id)])]
      try { await $.turn.abort({ turnId: command.turnId }) } catch (error) {
        const detail = String(error).replace(/^(?:Error: )?(?:HooksError: )?(?:janusx-conversation: )?/, '')
        if (detail === `$.turn.abort: no turn is running (asked for ${command.turnId})`) {
          if (currentTurn === command.turnId) currentTurn = null
          record('turn.inactive', { turnId: command.turnId })
        } else if (currentTurn === command.turnId) throw error
        // A finished turn can still have background tasks to stop.
      }
      // abort schedules foreground Bash backgrounding; its result can arrive
      // after abort resolves. Wait for the selected tools' structured outcomes.
      let history = []
      for (let attempt = 0; attempt < 60; attempt++) {
        history = await $.session.messages()
        const finished = history.flatMap(row => row.toolUses ?? []).filter(tool =>
          toolIds.includes(tool.tool_use_id) && (tool.result || tool.deny || tool.isError))
        if (toolIds.every(id => finished.some(tool => tool.tool_use_id === id))) break
        await $.clock.sleep(100)
      }
      const tasks = new Set(command.taskIds)
      for (const row of history) for (const tool of row.toolUses ?? []) {
        if (toolIds.includes(tool.tool_use_id) && tool.result?.backgroundTaskId) tasks.add(tool.result.backgroundTaskId)
      }
      const stopped = []
      const settled = []
      for (const taskId of tasks) {
        let status = finishedTasks.get(taskId)
        if (!status) {
          let outcome
          try {
            outcome = await $.tool.call({ tool: 'TaskStop', task_id: taskId })
          } catch (error) {
            if (!taskMissing(error, taskId)) throw error
            status = 'missing'
          }
          if (outcome?.deny) throw new Error(outcome.deny)
          if (outcome?.isError) {
            if (!taskMissing(outcome.text, taskId)) throw new Error(outcome.text ?? 'Task stop failed')
            status = 'missing'
          } else if (!status) { status = 'killed'; stopped.push(taskId) }
          // Publish each confirmed result even if stopping a later task fails.
          finishTask(taskId, status)
        }
        settled.push({ taskId, status: finishedTasks.get(taskId) })
      }
      const selected = history.flatMap(row => row.toolUses ?? []).filter(tool => toolIds.includes(tool.tool_use_id))
      if (toolIds.some(id => !selected.some(tool => tool.tool_use_id === id && (tool.result || tool.deny || tool.isError)))) {
        throw new Error('Tool termination is unknown. Check the native terminal.')
      }
      for (const id of toolIds) activeTools.delete(id)
      result = { stopped, settled, history: selected.map(tool => ({ tool_use_id: tool.tool_use_id,
        result: tool.result ? { backgroundTaskId: tool.result.backgroundTaskId, interrupted: tool.result.interrupted } : undefined,
        deny: tool.deny, isError: tool.isError })) }
    } else throw new Error('Unsupported controller command')
    executions.set(command.id, { id: command.id, ok: true, result })
  } catch (error) { executions.set(command.id, { id: command.id, ok: false, error: String(error) }) }
}

async function flush($) {
  if (flushing) return
  flushing = true
  try {
    const nativeSessionId = await $.session.id()
    if (nativeSessionId !== sessionId) {
      const changed = await $.http.fetch(endpoint + '/session', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-JanusX-Token': token },
        body: JSON.stringify({ terminalId, previousSessionId: sessionId, sessionId: nativeSessionId, seq: sequence }) })
      if (!changed.ok) { displayMode = 'terminal'; releaseQuestions(undefined, true); return }
      sessionId = nativeSessionId
      events = []; eventBytes = 0; overflow = false; currentTurn = null
      releaseQuestions(); activeTools.clear(); finishedTasks.clear(); blocked.clear(); children.clear()
      userPrompts = []; metaPrompts.clear(); planSource = null; lastTodos = null
      ultracodeDirty = true
      record('session.start', { model: await $.session.model() })
    }
    const batch = events.slice(0, 48)
    const response = await $.http.fetch(endpoint + '/exchange', { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-JanusX-Token': token },
      body: JSON.stringify({ terminalId, sessionId, overflow, events: batch, acks: [...executions.values()].filter(Boolean) }) })
    if (!response.ok) { displayMode = 'terminal'; releaseQuestions(undefined, true); return }
    const reply = JSON.parse(response.text)
    if (reply.mode === 'terminal' || reply.mode === 'conversation') {
      displayMode = reply.mode
      if (displayMode === 'terminal') releaseQuestions(undefined, true)
    }
    events = events.filter(event => event.seq > reply.seq)
    eventBytes = events.reduce((sum, event) => sum + JSON.stringify(event).length, 0)
    for (const id of reply.acks ?? []) executions.delete(id)
    for (const command of reply.commands ?? []) {
      if (executions.has(command.id)) continue
      executions.set(command.id, null)
      void execute($, command)
    }
    await observeChildren($).catch(() => {})
    if (ultracodeDirty && !currentTurn && !settingsBusy && displayMode === 'conversation') {
      ultracodeDirty = false
      settingsBusy = true
      // Read outside lifecycle hooks: command.run cannot run under a held turn.
      try { await readUltracode($) } catch { record('ultracode', {}) }
      finally { settingsBusy = false }
    }
  } catch {
    // Let the native UI handle an unanswered question after losing its host.
    // Buffered events reconcile it on reconnect; consumed answers are never resent.
    displayMode = 'terminal'; releaseQuestions(undefined, true)
  }
  finally { flushing = false }
}

export function register(on) {
  on('agent.spawn', async ($, e, next) => {
    const owner = sessionId
    const tool = activeTools.get(e.tool_use_id)
    const result = await next(e)
    if (!tool || !['Agent', 'Task'].includes(tool.name) || e.parentAgentId || e.fork || e.resume || result?.teammateId ||
      owner !== sessionId || !result?.agentId || children.has(result.agentId)) return result
    const agentId = result.agentId
    children.set(agentId, { status: 'pending', turnId: e.tool_use_id })
    record('child.start', { toolUseId: e.tool_use_id, turnId: tool.turnId, agentId, description: e.description?.slice(0, 160) })
    return result
  })
  on('command.run', async ($, e, next) => {
    if (e.command === 'effort' && e.args === internalEffortArgs) return next(e)
    if (!['model', 'effort', 'config'].includes(e.command)) return next(e)
    while (settingsBusy) await $.clock.sleep(20)
    settingsBusy = true
    record('native.settings', { pending: true })
    try {
      await resetSettings($)
      const result = await next(e)
      record('settings', { model: await $.session.model(), effort: null, override: false })
      return result
    } finally { ultracodeDirty = true; settingsBusy = false; record('native.settings', { pending: false }) }
  })
  on('classic.PostModelSwitch', async ($, e, next) => {
    if (!e.agent_id) { await resetSettings($); ultracodeDirty = true }
    return next(e)
  })
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const original = await next(e)
    if (!settings) return original
    return { type: 'Box', props: { flexDirection: 'column' }, children: [original,
      { type: 'Text', props: { dimColor: true }, children: [`JanusX session: ${settings.model} · ${settings.effort ?? 'default'} effort (/model or /effort to use native settings)`] }] }
  })
  on('prompt.submit', async ($, e, next) => {
    observeTaskNotification(e)
    if (e.isMeta || e.origin.kind === 'task-notification') {
      metaPrompts.add(e.text)
      if (metaPrompts.size > 100) metaPrompts.delete(metaPrompts.values().next().value)
    }
    const prompt = !e.isMeta && e.origin.kind !== 'task-notification'
      ? { text: e.text, nativeText: e.text, turnId: e.turnId, origin: e.origin.kind } : null
    if (prompt) {
      userPrompts.push(prompt)
      if (userPrompts.length > 100) userPrompts.shift()
    }
    try {
      const result = await next(e)
      if (prompt && typeof result?.drop === 'string') userPrompts = userPrompts.filter(value => value !== prompt)
      else if (prompt && typeof result?.text === 'string') prompt.nativeText = result.text
      return result
    } catch (error) {
      if (prompt) userPrompts = userPrompts.filter(value => value !== prompt)
      throw error
    }
  })
  on('session.append', { door: 'delivery' }, async ($, e, next) => {
    const turnId = currentTurn
    const result = await next(e)
    const row = result?.message
    if (!turnId || turnId !== currentTurn || e.agentId || row?.name !== 'queued_command' ||
      row.isMeta || !Array.isArray(row.content) || typeof result.uuid !== 'string' || !result.uuid) return result
    // This native row confirms one input was consumed inside the running turn.
    // Match the submitted text within its own block, without copying Claude's
    // model-facing reminder into the UI. A multiline prompt can contain another.
    const blocks = row.content.filter(block => block.type === 'text').map(block => '\n' + block.text + '\n')
    let delivered
    for (const prompt of userPrompts) {
      if (prompt.turnId !== turnId || prompt.origin !== e.origin.kind || !prompt.nativeText) continue
      if ((!delivered || prompt.nativeText.length > delivered.nativeText.length)
        && blocks.some(block => block.includes('\n' + prompt.nativeText + '\n'))) delivered = prompt
    }
    if (delivered) {
      userPrompts = userPrompts.filter(prompt => prompt !== delivered)
      record('turn.input', { turnId, id: result.uuid, text: delivered.text })
    }
    return result
  })
  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    const task = e.props.task
    if (task) finishTask(task.id, task.status, task.toolUseId)
    return next(e)
  })
  on('session.start', async ($, e, next) => {
    sessionId = await $.session.id()
    originalEffort = await $.env.get('CLAUDE_CODE_EFFORT_LEVEL')
    record('session.start', { model: await $.session.model() })
    $.clock.every(100, async () => { await flush($) })
    return next(e)
  })
  on('turn.start', async ($, e, next) => {
    const child = children.get(e.agentId)
    if (child) {
      child.turnId = e.turnId
      child.status = 'running'
      record('child.status', { agentId: e.agentId, status: 'running' })
    }
    if (!e.agentId) {
      blocked.clear(); currentTurn = e.turnId
      const inputs = userPrompts.map(value => value.text); userPrompts = []
      record('turn.start', { turnId: e.turnId, text: e.text, inputs, isMeta: metaPrompts.delete(e.text), model: await $.session.model() })
      // After /clear, the native turn can stream while the effort probe is still finishing.
      // Publish the prompt first so it precedes its answer in the conversation.
      while (settingsBusy) await $.clock.sleep(20)
      if (planSource === 'tasks') await refreshTasks($, e.turnId)
      else if (lastTodos?.some(row => row.status !== 'completed')) recordPlan(e.turnId, lastTodos, 'todos')
    }
    return next(e)
  })
  on('turn.step', async function* ($, e, next) {
    const selected = !e.agentId && settings
    const input = selected ? { ...e, model: selected.model, ...(selected.effort !== null ? { effort: selected.effort } : {}) } : e
    if (!e.agentId && !settings) record('settings', { model: e.model, effort: e.effort ?? null, override: false })
    const stream = next(input)
    const child = children.get(e.agentId)
    if (child) child.partial = ''
    let done = false
    try {
      while (true) {
        const item = await stream.next()
        if (item.done) {
          done = true
          // Native cancellation also returns normally, but with stopReason:null.
          // Leave that partial text open for turn.complete to mark interrupted.
          if (!e.agentId && item.value?.stopReason) record('step.complete', { turnId: e.turnId, step: e.index })
          return item.value
        }
        if (!e.agentId && ['text', 'tool'].includes(item.value.kind)) {
          record('chunk', { turnId: e.turnId, step: e.index, chunk: item.value })
        } else if (child && item.value.kind === 'text') {
          child.partial = (child.partial + item.value.text).slice(0, 32000)
        }
        yield item.value
      }
    } finally {
      if (child) child.partial = ''
      if (!done) await stream.return()
    }
  })
  on('turn.complete', ($, e, next) => {
    if (!e.agentId) {
      releaseQuestions(e.turnId)
      // A slow task-store read must not block native completion or leave a stale turn.
      record('turn.complete', { turnId: e.turnId, reason: e.reason, answer: e.answer?.slice(0, 32000) })
      if (currentTurn === e.turnId) currentTurn = null
    }
    return next(e)
  })
  on('tool.call', async ($, e, next) => {
    if (e.agentId || e.tool === 'TaskStop') return next(e)
    if (blocked.has(currentTurn)) return { deny: 'The user stopped this turn.' }
    const turnId = currentTurn
    activeTools.set(e.tool_use_id, { turnId, name: e.tool })
    // Only display known descriptive fields, never whole tool inputs or child prompts.
    const target = [e.command, e.file_path ?? e.path, e.pattern ?? e.query, e.description, e.subject]
      .find(value => typeof value === 'string' && value.trim())
    const permissionTarget = e.tool === 'WebSearch' ? e.query : e.tool === 'WebFetch' ? e.url
      : e.tool === 'mcp__weave__weave_write' ? e.reason
      : e.tool === 'mcp__weave__weave_init' ? e.previewId ?? 'preview' : undefined
    // Compare the full MCP input with the permission hook in the main process.
    // The private matching data must never become tool history.
    let mcpInput
    if (displayMode === 'conversation' && e.tool.startsWith('mcp__')) {
      const args = Object.fromEntries(Object.entries(e).filter(([key]) => key !== 'tool' && key !== 'tool_use_id'))
      if (JSON.stringify(args).length <= 16000) mcpInput = args
    }
    const activity = [e.tool, target].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 240)
    record('tool.start', { turnId, toolUseId: e.tool_use_id, tool: e.tool,
      activity, mcpInput,
      permissionTarget: typeof permissionTarget === 'string' ? permissionTarget.slice(0, 16000) : undefined,
      ...(!e.tool.startsWith('mcp__') && {
        command: e.command?.slice(0, 16000), path: e.file_path, old: e.old_string?.slice(0, 16000), text: (e.new_string ?? e.content)?.slice(0, 16000),
      }) })
    try {
      let input = e
      let cancelled = false
      if (e.tool === 'AskUserQuestion' && displayMode === 'conversation' && Array.isArray(e.questions) && e.questions.length > 0 && e.questions.length <= 20 && e.questions.every(q => typeof q?.question === 'string' && Array.isArray(q.options) && q.options.every(o => typeof o?.label === 'string'))) {
        const reply = await askQuestion($, e, next.signal)
        if (next.signal?.aborted) return { deny: 'The question was interrupted.' }
        if (reply.native) record('question.native', { toolUseId: e.tool_use_id })
        else if (reply.cancelled) cancelled = true
        else input = { ...e, answers: reply.answers }
      } else if (e.tool === 'AskUserQuestion') record('question.native', { toolUseId: e.tool_use_id })
      const result = cancelled ? { deny: 'The user cancelled this question.' } : await next(input)
      if (result.result?.backgroundTaskId && !finishedTasks.has(result.result.backgroundTaskId)) activeTools.set(e.tool_use_id, { turnId, taskId: result.result.backgroundTaskId })
      else activeTools.delete(e.tool_use_id)
      record('tool.complete', { turnId, toolUseId: e.tool_use_id, text: result.text?.slice(0, 24000), truncated: (result.text?.length ?? 0) > 24000,
        taskId: result.result?.backgroundTaskId, denied: Boolean(result.deny), failed: Boolean(result.isError) })
      if (!result.deny && !result.isError) {
        if (e.tool === 'TodoWrite') recordPlan(turnId, result.result?.newTodos, 'todos')
        else if ((e.tool === 'TaskCreate' && result.result?.task?.id) || (e.tool === 'TaskUpdate' && result.result?.success === true)) await refreshTasks($, turnId)
        else if (e.tool === 'TaskList' && Array.isArray(result.result?.tasks)) recordPlan(turnId, result.result.tasks, 'tasks')
      }
      return result
    } catch (error) { record('tool.error', { turnId, toolUseId: e.tool_use_id, text: String(error).slice(0, 2000) }); throw error }
  })
}
