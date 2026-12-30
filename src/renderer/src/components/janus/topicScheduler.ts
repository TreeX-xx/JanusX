import type { JanusChatMessage, PersistedJanusConversation } from '../../../../shared/ipc/janus-chat'
import type { TopicRoute, TopicRouteRequest } from '../../../../shared/conversation-topics'
import type { AgentApprovalMode } from '../../../../shared/ipc/agent-runtime'
import type { ChatSteerResult } from '../../../../shared/ipc/llm'
import type { SuperAgentScheduleSnapshot } from '../../../../shared/superagent-scheduling'
import { capabilityPromptParts, unspecifiedPreview } from '../../../../shared/conversation-capabilities'

import { hasSettledGroup, latestReport, recentTopics, routingText, topicBrief } from './topicIndex'
import type { ChatTimings } from '../../../../shared/chat-timeline'

type Conversation = PersistedJanusConversation
export const preparationTimings = new WeakMap<JanusChatMessage, ChatTimings>()

// An inspection owns its transcript and read-only tools. Only its original
// topic can receive the next instruction, including after a restart.
function lastTarget(scope: Conversation[]) {
  const last = scope.at(-1)
  if (!last?.topic?.inspect) return last
  if (last.topic.state !== 'ready' || last.topic.inputs.length || last.topic.diagnostic ||
    last.pendingActions?.length || last.activeRunRefs?.length) return
  return scope.find(c => c.id === last.topic!.inspect)
}

export function completedInspections(target: Conversation, all: Conversation[]) {
  if (!target.topic || target.topic.inspect || target.topic.direct || target.topic.waitFor) return []
  return all.filter(c => c.topic?.inspect === target.id && c.topic.rootId === target.topic!.rootId &&
    c.topic.workspaceId === target.topic!.workspaceId && c.topic.state === 'ready' && !c.topic.inputs.length &&
    !c.topic.diagnostic && !c.pendingActions?.length && !c.activeRunRefs?.length)
}

function reusable(c?: Conversation): c is Conversation {
  return !!c?.topic && c.topic.state === 'ready' && !c.topic.direct && !c.topic.fork && !c.topic.inspect &&
    !c.topic.waitFor && !c.topic.afterGroup && !c.topic.inputs.length
}

// Ordinary turns rebuild their prefix in history(). Storing each old copy
// makes alternating projects quadratic. Forks own a frozen prefix, and a
// checkpoint, an unfinished input or a failed turn can still refer to it.
function releaseSettledPrefix(c: Conversation): Conversation {
  const topic = c.topic
  if (!topic?.base.length || topic.fork || topic.state !== 'ready' || topic.inputs.length
    || topic.diagnostic || c.contextCheckpoint || c.pendingActions?.length || c.activeRunRefs?.length) return c
  return { ...c, topic: { ...topic, base: [] } }
}

function appendTopic(all: Conversation[], next: Conversation) {
  return [...all.map(c => c.topic?.rootId === next.topic!.rootId ? releaseSettledPrefix(c) : c), next]
}

// A workspace prediction must cover all eligible topics when the FIFO
// lane opens. A new input or report invalidates it.
interface ScopedRoute {
  workspaceId: string
  route: TopicRoute
  seen: Map<string, Conversation>
}

export interface TopicPorts {
  read(): Conversation[]
  update(change: (current: Conversation[]) => Conversation[]): void
  save(): Promise<void>
  sameBody?(a: JanusChatMessage, b: JanusChatMessage): boolean
  route(request: TopicRouteRequest): Promise<TopicRoute>
  schedule?(workspaceId: string): Promise<SuperAgentScheduleSnapshot>
  resolveWorkspace?(root: Conversation, focusedId: string | null, text: string, boundId?: string): Promise<string | null | ScopedRoute>
  run(conversation: Conversation, message: JanusChatMessage): Promise<void>
  steer(conversation: Conversation, message: JanusChatMessage): Promise<ChatSteerResult>
  stop(id: string): void
  direct?(conversation: Conversation, message: JanusChatMessage): Promise<void>
  settings?(root: Conversation): { providerId?: string; modelId?: string; approvalMode?: AgentApprovalMode }
  pendingReply?(id: string): string
}

/** Busy-input routing follows weave:agent-superagent-work-items; the engine guards each active turn. */
export class TopicScheduler {
  private routes = new Map<string, Promise<void>>()
  private workspaceRoutes = new Map<string, Promise<void>>()
  private running = new Set<string>()
  private started = new Set<string>()
  private deliveries = new Map<string, Promise<void>>()
  private generations = new Map<string, number>()
  private cancelRouting = new Map<string, () => void>()
  private closed = false
  constructor(private ports: TopicPorts, private capacity = 4) {}
  private find(id: string) { return this.ports.read().find(c => c.id === id) }
  private siblings(c: Conversation) {
    return this.ports.read().filter(other => other.id !== c.id && other.topic?.rootId === c.topic?.rootId
      && !other.topic?.resolvingWorkspace && other.topic?.workspaceId === c.topic?.workspaceId)
  }
  private busy(c: Conversation) {
    return this.running.has(c.id) || c.topic?.inputs.some(i => !['paused', 'failed'].includes(i.state))
  }
  private history(c: Conversation): JanusChatMessage[] {
    if (c.topic?.waitFor) {
      const members = this.siblings(c).filter(other => c.topic!.waitFor!.includes(other.id)
        && other.topic!.fork?.id === c.topic!.afterGroup)
      if (members.length !== c.topic.waitFor.length) throw new Error('Selected parallel result is unavailable')
      const anchor = members[0]
      const base = [...anchor.topic!.base, ...anchor.messages.slice(0, anchor.topic!.fork!.start)]
      for (const member of members) {
        base.push(...member.messages.slice(member.topic!.fork!.start))
        for (const item of member.topic!.inputs.filter(i => i.state === 'paused' || i.state === 'failed')) {
          if (!base.some(m => m.id === item.message.id)) base.push(item.message)
          base.push({ id: 'status:' + item.message.id, role: 'assistant', timestamp: member.updatedAt,
            content: '[Execution ' + item.state + '. No completed result. ' + (member.topic!.diagnostic ?? '') + ']' })
        }
      }
      return base
    }
    const all = this.ports.read(), before = all.slice(0, all.findIndex(other => other.id === c.id))
    let workspaceId: string | null = null
    const history = (this.find(c.topic!.rootId)?.messages ?? []).filter(message => {
      // Root replies inherit the preceding user's scope in older saved conversations.
      if (message.role === 'user' || message.workspaceId !== undefined) workspaceId = message.workspaceId ?? null
      return workspaceId === null || workspaceId === c.topic!.workspaceId
    })
    const scoped = before.filter(other => other.topic?.rootId === c.topic!.rootId && !other.topic.resolvingWorkspace && other.topic.workspaceId === c.topic!.workspaceId)
    const resumed = new Map<string, JanusChatMessage[]>()
    const parents = new Map(scoped.map(row => [row.id, row]))
    for (const row of scoped) {
      const parent = row.topic?.inspect && parents.get(row.topic.inspect)
      if (parent && !parent.topic?.fork && completedInspections(parent, [row]).length)
        resumed.set(parent.id, [...resumed.get(parent.id) ?? [], ...row.messages])
    }
    for (const prior of scoped) {
      if (prior.topic!.fork?.request) history.push(prior.topic!.fork.request)
      const questions = resumed.get(prior.id)
      history.push(...(questions ? [...prior.messages, ...questions].sort((a, b) => a.timestamp - b.timestamp) : prior.messages))
      for (const input of prior.topic!.inputs.filter(i => i.state === 'failed' || i.state === 'paused')) {
        history.push(input.message, { id: `status:${input.message.id}`, role: 'assistant', timestamp: prior.updatedAt,
          content: `[Execution ${input.state}: ${prior.topic!.diagnostic || 'Stopped or paused; no completed result is available.'}]` })
      }
    }
    const seen = new Set<string>()
    return history.filter(m => !seen.has(m.id) && !!seen.add(m.id))
  }
  // Stopping a slow classifier releases its FIFO lane immediately. Late answers are ignored.
  private async classify<T>(id: string, run: () => Promise<T>) {
    const cancelled = new Promise<undefined>(resolve => this.cancelRouting.set(id, () => resolve(undefined)))
    try { return await Promise.race([run(), cancelled]) }
    finally { this.cancelRouting.delete(id) }
  }
  private change(id: string, change: (c: Conversation) => Conversation) {
    this.ports.update(all => all.map(c => c.id === id ? { ...change(c), updatedAt: Date.now() } : c))
  }
  private fail(id: string, error: unknown) {
    this.change(id, c => c.topic ? { ...c, topic: { ...c.topic,
      diagnostic: error instanceof Error ? error.message : String(error),
      state: c.topic.state === 'routing' ? 'choice' : c.topic.state,
      inputs: c.topic.inputs.map(i => ({ ...i, state: i.state === 'running' ? 'failed' : 'paused' })) } } : c)
  }
  async retryDirect(id: string): Promise<void> {
    const conversation = this.find(id), message = conversation?.messages[0]
    if (this.closed || !conversation?.topic?.direct || !message || this.deliveries.has(id)) return
    const run = async () => {
      try {
        if (!this.ports.direct) throw new Error('Direct Worker delivery is unavailable')
        if (message.context?.delivery !== 'sent') await this.ports.direct(conversation, message)
        this.change(id, c => ({ ...c, messages: c.messages.map(m => m.id === message.id ? { ...m, context: { ...m.context!, delivery: 'sent' } } : m), topic: { ...c.topic!, diagnostic: undefined } }))
      } catch (error) {
        this.change(id, c => ({ ...c, messages: c.messages.map(m => m.id === message.id ? { ...m, context: { ...m.context!, delivery: 'failed' } } : m), topic: { ...c.topic!, diagnostic: String(error) } }))
      }
      try { await this.ports.save() } catch (error) {
        // The pre-dispatch record already exists. Never restore the composer
        // and mint another input identity after delivery was attempted.
        this.change(id, c => ({ ...c, topic: { ...c.topic!, diagnostic: String(error) } }))
      }
    }
    const delivery = run(); this.deliveries.set(id, delivery)
    try { await delivery } finally { this.deliveries.delete(id) }
  }
  async submit(rootId: string, workspaceId: string | null, text: string, separate = false, context?: JanusChatMessage['context'], options?: {
    targetId?: string; resolveWorkspace?: boolean; eventId?: string; scope?: ScopedRoute; workspaceMs?: number
    prepare?: (workspaceId: string | null) => Promise<string | undefined>
  }): Promise<void> {
    if (!text.trim() || this.closed) return
    if (text.trim().length > 100_000) throw new Error('Conversation storage limit reached')
    if (options?.eventId && this.ports.read().some(c => c.topic?.rootId === rootId &&
        (c.messages.some(m => m.id === options.eventId) || c.topic.inputs.some(i => i.message.id === options.eventId)))) return
    if (options?.resolveWorkspace && this.ports.resolveWorkspace) {
      const resolve = this.ports.resolveWorkspace
      // A direct reply must not queue behind an unrelated model lookup. Keep FIFO per recipient.
      const bound = context?.worker?.kind === 'worker' ? [context.worker.workspaceId, context.worker.workId]
        : options.targetId ? [options.targetId] : []
      const lane = JSON.stringify([rootId, ...bound])
      const prior = this.workspaceRoutes.get(lane)
      const eventId = options.eventId ?? crypto.randomUUID()
      const pendingId = crypto.randomUUID(), now = Date.now()
      if (!this.find(rootId)) throw new Error('Conversation is no longer available')
      const pending: Conversation = { id: pendingId, title: text.slice(0, 80), createdAt: now, updatedAt: now,
        messages: [], attachedWorkspaceIds: [], toolTraces: [], topic: { resolvingWorkspace: true, rootId, workspaceId: null,
          pendingTargetId: options.targetId, separate,
          state: 'routing', base: [], inputs: [{ state: 'queued', message: { id: eventId, timestamp: now, role: 'user', workspaceId, content: text, context } }] } }
      // Capability lookups and view-only actions stay in the composer until prepared.
      // A restart must never deliver their raw question without the selected capability.
      const prepare = options.prepare
      if (!prepare) this.ports.update(all => [...all, pending])
      const remove = () => this.ports.update(all => all.filter(c => c.id !== pendingId))
      const saved = prepare ? null : this.ports.save().then(() => null, error => ({ error }))
      // Resolve consecutive inputs in submission order so a follow-up sees the preceding assignment.
      const route = async () => {
        const failure = await saved
        if (failure) throw failure.error
        if (!prepare && this.find(pendingId)?.topic?.state !== 'routing') return
        const root = this.find(rootId)
        if (this.closed || !root) throw new Error('Conversation is no longer available')
        const branch = options.targetId ? this.find(options.targetId)?.topic : undefined
        if (options.targetId && branch?.rootId !== rootId) throw new Error('Topic is no longer available')
        const boundId = context?.worker?.kind === 'worker' ? context.worker.workspaceId : context?.projectWorkflow?.workspaceId
        if (branch && boundId && branch.workspaceId !== boundId) throw new Error('Conflicting workspace targets')
        const lookup = () => resolve(root, workspaceId, text, branch?.workspaceId ?? boundId)
        const started = performance.now()
        const result = branch && !branch.workspaceId ? null : await (prepare ? lookup() : this.classify(pendingId, lookup))
        const workspaceMs = performance.now() - started
        if (result === undefined) return
        const scope = result && typeof result === 'object' ? result : undefined
        const scoped = typeof result === 'string' ? result : scope?.workspaceId ?? null
        if (this.closed) throw new Error('Conversation is no longer available')
        if (!prepare) {
          if (this.find(pendingId)?.topic?.state !== 'routing') return
          remove()
        }
        const content = prepare ? await prepare(scoped) : text
        if (content !== undefined) await this.submit(rootId, scoped, content, separate, context, {
          targetId: options.targetId, eventId, workspaceMs, scope: prepare ? undefined : scope,
        })
      }
      const next = (prior ?? Promise.resolve()).catch(() => {}).then(route)
      this.workspaceRoutes.set(lane, next)
      try { await next } catch (error) {
        if (!prepare) {
          remove()
          await this.ports.save()
        }
        throw error
      } finally { if (this.workspaceRoutes.get(lane) === next) this.workspaceRoutes.delete(lane) }
      return
    }
    if (this.closed) return
    const root = this.find(rootId), content = text.trim()
    if (!root || !content) return
    if (content.length > 100_000) throw new Error('Conversation storage limit reached')
    if (context?.projectWorkflow && (!workspaceId || context.projectWorkflow.workspaceId !== workspaceId || context.worker?.kind === 'worker')) throw new Error('Project workflow target conflicts with this input')
    const id = crypto.randomUUID(), now = Date.now()
    const settings = this.ports.settings?.(root) ?? root
    const message: JanusChatMessage = { id: options?.eventId ?? crypto.randomUUID(), role: 'user', content, timestamp: now, workspaceId, ...(context ? { context } : {}) }
    const timing: ChatTimings = {}
    if (options?.workspaceMs !== undefined) timing.workspace = Math.round(options.workspaceMs)
    preparationTimings.set(message, timing)
    if (options?.targetId) {
      const target = this.find(options.targetId)
      if (!target?.topic || target.topic.rootId !== rootId || target.topic.workspaceId !== workspaceId || target.topic.state !== 'ready' || target.topic.direct || target.topic.inspect || target.topic.afterGroup) throw new Error('Topic is no longer available')
      if (context?.worker?.kind === 'worker') throw new Error('Cancel the conversation branch target before sending directly to a Worker')
      this.change(target.id, c => ({...c,topic:{...c.topic!,inputs:[...c.topic!.inputs,{message,state:'queued'}]}}))
      try { await this.ports.save(); await this.deliver(target.id); this.pump() } catch (error) { this.fail(target.id,error) }
      return
    }
    if (context?.worker?.kind === 'worker') {
      if (!workspaceId || context.worker.workspaceId !== workspaceId) throw new Error('Worker workspace changed')
      const direct: Conversation = { id, title: context.worker.title, createdAt: now, updatedAt: now,
        messages: [{ ...message, context: { ...context, delivery: 'pending' } }], attachedWorkspaceIds: [workspaceId], toolTraces: [],
        topic: { rootId, workspaceId, base: [], inputs: [], state: 'ready', direct: true } }
      this.ports.update(all => appendTopic(all, direct))
      try { await this.ports.save() } catch (error) { this.ports.update(all => all.filter(c => c.id !== id)); throw error }
      await this.retryDirect(id)
      return
    }
    // Schedule membership affects routing only. It must never consume a chat slot,
    // hold up a parallel join, or make an idle conversation accept a stream steer.
    const scheduling = performance.now()
    const schedule = workspaceId && !separate && this.ports.schedule && this.ports.read().some(c =>
      c.topic?.rootId === rootId && !c.topic.resolvingWorkspace && c.topic.workspaceId === workspaceId)
      ? await this.ports.schedule(workspaceId) : undefined
    if (schedule) timing.schedule = Math.round(performance.now() - scheduling)
    if (this.closed || !this.find(rootId)) return
    const workers = new Set(schedule?.entries.filter(row => row.workspaceId === workspaceId &&
      ['queued', 'starting', 'running', 'waiting', 'awaiting-approval'].includes(row.status)).map(row => row.conversationId))
    const workerTopic = (c: Conversation) => workers.has(c.id) && !c.topic?.direct && !c.topic?.inspect && !c.topic?.afterGroup
    const scope = this.ports.read().filter(c => c.topic?.rootId === rootId && !c.topic.resolvingWorkspace && c.topic.workspaceId === workspaceId)
    const last = lastTarget(scope)
    const settledGroup = !separate && hasSettledGroup(scope, last)
    const needsRouting = settledGroup || scope.some(c => this.busy(c) || workerTopic(c) || c.topic!.state === 'routing')
    if (!separate && reusable(last) && scope.at(-1) === this.ports.read().filter(c => c.topic?.rootId === rootId && !c.topic.resolvingWorkspace).at(-1)
      && !needsRouting) {
      this.change(last.id, c => ({ ...c,
        topic: { ...c.topic!, inputs: [{ message, state: 'queued' }], diagnostic: undefined,
          approvalMode: 'approvalMode' in settings ? settings.approvalMode : c.topic!.approvalMode } }))
      try { await this.ports.save(); this.pump() } catch (error) { this.fail(last.id, error) }
      return
    }
    const provisional: Conversation = { id, title: (context?.text || content).replace(/\s+/g, ' ').slice(0, 80), createdAt: now, updatedAt: now,
      messages: [], attachedWorkspaceIds: workspaceId ? [workspaceId] : [], toolTraces: [],
      providerId: settings.providerId, modelId: settings.modelId, engineeringContext: structuredClone(root.engineeringContext),
      topic: { rootId, workspaceId, base: [],
        approvalMode: 'approvalMode' in settings ? settings.approvalMode : undefined,
        state: needsRouting ? 'routing' : 'ready', inputs: [{ message, state: 'queued' }] } }
    this.ports.update(all => appendTopic(all, provisional))
    if (!needsRouting) {
      try { await this.ports.save(); this.pump() } catch (error) { this.fail(id, error) }
      return
    }
    const key = `${rootId}:${workspaceId ?? ''}`
    const prior = this.routes.get(key) ?? Promise.resolve()
    const next = prior.then(async () => {
      if (this.find(id)?.topic?.state !== 'routing') return
      try {
        await this.ports.save()
        const siblings = this.siblings(provisional).filter(c => c.topic!.state === 'ready')
        const active = siblings.filter(c => this.busy(c) && !c.topic!.afterGroup && !c.topic!.inspect)
        const group = active.find(c => c.topic!.fork)?.topic!.fork?.id
        if (separate) { await this.resolve(id, { kind: 'new' }); return }
        const background = siblings.filter(workerTopic)
        const latest = lastTarget(siblings)
        const recent = recentTopics(siblings, latest)
        if (!active.length && !background.length && !hasSettledGroup(recent, latest)) {
          if (reusable(latest)) {
            await this.resolve(id, { kind: 'continue', targetId: latest.id }); return
          }
          await this.resolve(id, { kind: 'new' }); return
        }
        const candidates = siblings.filter(c => (group ? c.topic!.fork?.id === group && !c.topic!.inspect : active.includes(c))
          || recent.has(c) || workerTopic(c) || (c === latest && (!active.length || siblings.at(-1)?.topic?.inspect === c.id)
            && !c.topic!.direct && !c.topic!.inspect && !c.topic!.afterGroup))
          .sort((a, b) => b.updatedAt - a.updatedAt).map(c => {
            if (recent.has(c) && !workerTopic(c) && !this.busy(c) && siblings.at(-1)?.topic?.inspect !== c.id)
              return topicBrief(c)
            const seen = new Set(c.messages.map(m => m.id))
            const pending = c.topic!.inputs.filter(i => !seen.has(i.message.id))
            const reply = this.ports.pendingReply?.(c.id)
            const inspection = siblings.at(-1)
            const followUp = c === latest && inspection?.topic?.inspect === c.id ? inspection.messages : []
            const transcript = followUp.length ? [...c.messages, ...followUp].sort((a, b) => a.timestamp - b.timestamp) : c.messages
            return { id: c.id, title: workerTopic(c) ? '[active Worker] ' + c.title : c.title, messages: [...transcript,
              ...pending.filter(i => i.state === 'running').map(i => i.message),
              ...(reply ? [{ role: 'assistant', content: reply }] : []),
              ...pending.filter(i => i.state !== 'running').map(i => i.message)]
              .slice(-6).map(m => ({ role: m.role, content: 'id' in m ? routingText(m as JanusChatMessage) : m.content })) }
          })
        // Preserve the same choices if the classifier fails or a reply finishes while we wait.
        const choiceIds = candidates.map(row => row.id)
        this.change(id, c => ({ ...c, topic: { ...c.topic!, choiceIds } }))
        let result: TopicRoute | undefined = { kind: 'choice' }
        if (!(candidates.length > 1 && background.length && unspecifiedPreview(content))) {
          const hint = options?.scope
          const valid = hint && hint.workspaceId === workspaceId && hint.route.kind !== 'wait' &&
            ('targetId' in hint.route ? choiceIds.includes(hint.route.targetId) : choiceIds.length === hint.seen.size) &&
            choiceIds.every(key => hint.seen.get(key) === this.find(key))
          const started = performance.now()
          result = valid ? hint.route : await this.classify(id, () => this.ports.route({
            text: capabilityPromptParts(content).text, candidates,
            context: (active[0] ?? background[0] ?? latest)?.topic?.base.slice(-6).map(m => ({ role: m.role, content: routingText(m) })),
            providerId: provisional.providerId, modelId: provisional.modelId,
          }))
          timing.topic = valid ? 0 : Math.round(performance.now() - started)
        }
        if (!result || this.find(id)?.topic?.state !== 'routing') return
        if ('targetId' in result && !choiceIds.includes(result.targetId)) result = { kind: 'choice' }
        if (result.kind === 'report' && workers.has(result.targetId))
          result = { kind: 'inspect', targetId: result.targetId }
        if (result.kind === 'continue' && this.find(result.targetId)?.topic?.inputs.some(i => i.state === 'paused' || i.state === 'failed'))
          result = { kind: 'choice' }
        if (result.kind === 'wait' && (!group || (result.targetIds ?? choiceIds)
          .some(key => this.find(key)?.topic?.fork?.id !== group))) result = { kind: 'choice' }
        if (group && result.kind === 'wait') {
          const waitFor = result.targetIds?.slice().sort()
          if (waitFor?.some(key => !candidates.some(item => item.id === key))) throw new Error('Invalid parallel result')
          const waiting = siblings.find(c => c.topic!.afterGroup === group && c.topic!.inputs[0]?.state === 'queued'
            && JSON.stringify(c.topic!.waitFor) === JSON.stringify(waitFor))
          if (waiting) { await this.resolve(id, { kind: 'continue', targetId: waiting.id }); return }
          this.change(id, c => ({ ...c, topic: { ...c.topic!, afterGroup: group, waitFor } }))
        }
        await this.resolve(id, result)
      } catch (error) { if (this.find(id)?.topic?.state === 'routing') this.fail(id, error) }
    })
    this.routes.set(key, next)
    await next
    if (this.routes.get(key) === next) this.routes.delete(key)
  }
  async resolve(id: string, result: TopicRoute): Promise<void> {
    const source = this.find(id)
    if (!source?.topic || source.topic.state === 'ready' || source.topic.resolvingWorkspace) return
    try {
      if (result.kind === 'inspect' || result.kind === 'report') {
        const target = this.siblings(source).find(c => c.id === result.targetId && c.topic?.state === 'ready' && !c.topic.direct && !c.topic.inspect)
        if (!target) throw new Error('Topic is no longer available')
        const reportId = result.kind === 'report' && !this.busy(target) ? latestReport(target)?.workerReportId : undefined
        const base = [...target.topic!.base, ...target.messages]
        const active = target.topic!.inputs.find(i => i.state === 'running')?.message
        if (active && !base.some(m => m.id === active.id)) base.push(active)
        const reply = this.ports.pendingReply?.(target.id)
        if (reply) base.push({ id: crypto.randomUUID(), role: 'assistant', timestamp: Date.now(), content: '[In progress] ' + reply.slice(-8000) })
        this.change(id, c => ({ ...c, topic: { ...c.topic!, state: 'ready', inspect: target.id, reportId, base: structuredClone(base) } }))
        await this.ports.save()
      } else if (result.kind === 'continue') {
        if (source.topic.state === 'choice' && source.topic.choiceIds && !source.topic.choiceIds.includes(result.targetId)) throw new Error('Topic is no longer available')
        const target = this.find(result.targetId)
        if (!target?.topic || target.topic.direct || target.topic.inspect || target.id === id || target.topic.state !== 'ready'
          || target.topic.rootId !== source.topic.rootId || target.topic.workspaceId !== source.topic.workspaceId) throw new Error('Topic is no longer available')
        this.ports.update(all => all.filter(c => c.id !== id).map(c => c.id === target.id ? { ...c, updatedAt: Date.now(),
          topic: { ...c.topic!, ...(!this.busy(c)?{approvalMode:source.topic!.approvalMode??c.topic!.approvalMode}:{}), inputs: [...c.topic!.inputs, ...source.topic!.inputs.map(i => ({ ...i, state: 'queued' as const }))] } } : c))
        try { await this.ports.save() } catch (e) { this.fail(target.id, e); return }
        await this.deliver(target.id)
      } else {
        if (result.kind === 'new' && !source.topic.afterGroup) {
          const target = this.siblings(source).find(c => c.topic!.state === 'ready' && !c.topic!.afterGroup && !c.topic!.inspect && this.busy(c))
          if (target?.topic?.fork) {
            this.change(id, c => ({ ...c, topic: { ...c.topic!, base: structuredClone([
              ...target.topic!.base, ...target.messages.slice(0, target.topic!.fork!.start)]),
              fork: { id: target.topic!.fork!.id, start: 0 } } }))
          } else if (target) {
            const input = target.topic!.inputs[0]?.message
            const index = target.messages.findIndex(m => m.id === input?.id)
            const start = index < 0 ? target.messages.length : index
            const base = structuredClone([...target.topic!.base, ...target.messages.slice(0, start)])
            this.change(target.id, c => ({ ...c, title: input?.content.replace(/\s+/g, ' ').slice(0, 80) || c.title,
              topic: { ...c.topic!, fork: { id: target.id, start } } }))
            this.change(id, c => ({ ...c, topic: { ...c.topic!, base, fork: { id: target.id, start: 0 } } }))
          }
        }
        this.change(id, c => ({ ...c, topic: { ...c.topic!, diagnostic: undefined, choiceIds: result.kind === 'choice' ? c.topic!.choiceIds : undefined,
          state: result.kind === 'choice' ? 'choice' : 'ready', inputs: c.topic!.inputs.map(i => ({ ...i, state: 'queued' })) } }))
        await this.ports.save()
      }
      this.pump()
    } catch (error) { this.fail(id, error) }
  }
  /** The engine receipt, rather than the RPC acknowledgement, commits adoption. */
  consume(id: string, keys: string[]): void {
    this.change(id, c => {
      const inputs = c.topic!.inputs.map(i => keys.includes(i.message.id) && ['steering', 'accepted', 'paused'].includes(i.state)
        ? { ...i, state: 'consumed' as const, error: undefined } : i)
      return { ...c, topic: { ...c.topic!, inputs, diagnostic: inputs.find(i => i.error)?.error } }
    })
    void this.ports.save().catch(error => this.fail(id, error))
  }
  withdraw(id: string, entryId: string): void {
    this.change(id, c => ({ ...c, topic: { ...c.topic!, inputs: c.topic!.inputs.filter(i => i.message.id !== entryId) } }))
    void this.ports.save().catch(error => this.fail(id, error))
  }
  private deliver(id: string): Promise<void> {
    const pending = this.deliveries.get(id)
    if (pending) return pending
    if (!this.started.has(id)) return Promise.resolve()
    const generation = this.generations.get(id) ?? 0
    const current = () => (this.generations.get(id) ?? 0) === generation
    const delivery = Promise.resolve().then(async () => {
      while (current() && this.started.has(id)) {
        const input = this.find(id)?.topic?.inputs.find(i => i.state === 'queued')
        if (!input) return
        const change = (state: typeof input.state, error?: string) => this.change(id, c => {
          const entry = c.topic!.inputs.find(i => i.message.id === input.message.id)
          if (!entry || entry.state === 'consumed') return c
          return { ...c, topic: { ...c.topic!, inputs: c.topic!.inputs.map(i => i === entry ? { ...i, state, error } : i),
            ...(error ? { diagnostic: error } : {}) } }
        })
        change('steering')
        try {
          await this.ports.save()
          if (!current() || !this.started.has(id)) { if (current()) change('queued'); return }
          const result = await this.ports.steer(this.find(id)!, input.message)
          if (!current()) return
          if (!result.accepted && result.error === 'No active stream for this conversation') {
            change('queued'); await this.ports.save(); return
          }
          change(result.accepted ? 'accepted' : 'paused', result.accepted ? undefined : result.error || 'Follow-up was not accepted')
          await this.ports.save()
        } catch (error) {
          if (current() && this.find(id)?.topic?.inputs.find(i => i.message.id === input.message.id)?.state === 'consumed') continue
          if (current()) change('paused', error instanceof Error ? error.message : String(error))
          await this.ports.save().catch(() => undefined)
          return
        }
      }
    }).finally(() => { if (this.deliveries.get(id) === delivery) this.deliveries.delete(id) })
    this.deliveries.set(id, delivery)
    return delivery
  }
  stop(id: string): void {
    this.cancelRouting.get(id)?.()
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1)
    this.deliveries.delete(id)
    this.change(id, c => c.topic ? { ...c, topic: { ...c.topic, state: c.topic.state === 'routing' ? 'choice' : c.topic.state,
      inputs: c.topic.inputs.map(i => ({ ...i, state: 'paused' })) } } : c)
    this.ports.stop(id)
    void this.ports.save().then(() => this.pump()).catch(e => this.fail(id, e))
  }
  async retryWorkspace(id: string) {
    const row = this.find(id), input = row?.topic?.inputs[0]?.message
    if (!row?.topic?.resolvingWorkspace || row.topic.state !== 'choice' || !input) return
    this.ports.update(all => all.filter(c => c.id !== id))
    try {
      await this.submit(row.topic.rootId, input.workspaceId ?? null, input.content, !!row.topic.separate || !!input.context?.projectWorkflow,
        input.context, { eventId: input.id, resolveWorkspace: true, targetId: row.topic.pendingTargetId })
    } catch (error) {
      this.ports.update(all => [...all, { ...row, topic: { ...row.topic!, diagnostic: String(error) } }])
      await this.ports.save()
    }
  }
  async resume(id: string): Promise<void> {
    if (this.running.has(id) || this.find(id)?.topic?.resolvingWorkspace) return
    this.change(id, c => c.topic ? { ...c, topic: { ...c.topic, diagnostic: undefined,
      inputs: c.topic.inputs.map(i => ({ ...i, state: 'queued', error: undefined })) } } : c)
    try { await this.ports.save(); this.pump() } catch (e) { this.fail(id, e) }
  }
  private pump(): void {
    if (this.closed) return
    // One bounded foreground slot for read-only questions, independent of Worker capacity.
    const inspecting = () => [...this.running].some(id => this.find(id)?.topic?.inspect)
    for (const c of this.ports.read()) {
      if (c.topic?.inspect ? inspecting() : this.running.size - Number(inspecting()) >= this.capacity) continue
      if (!c.topic || c.topic.state !== 'ready' || c.topic.inputs[0]?.state !== 'queued' || this.running.has(c.id)) continue
      if (c.topic.afterGroup && this.siblings(c).some(other => other.topic!.fork?.id === c.topic!.afterGroup && (!c.topic!.waitFor || c.topic!.waitFor.includes(other.id)) && this.busy(other))) continue
      this.running.add(c.id)
      void this.execute(c.id)
    }
  }
  activate(): void { this.closed = false }
  dispose(): void {
    this.closed = true
    for (const c of this.ports.read()) if (c.topic?.inputs.length) this.stop(c.id)
  }
  private async execute(id: string): Promise<void> {
    const generation = this.generations.get(id) ?? 0
    const input = this.find(id)?.topic?.inputs[0]
    if (!input) { this.running.delete(id); return }
    try {
      this.change(id, c => {
        const base = c.topic!.fork || c.topic!.inspect || (c.topic!.waitFor && !c.topic!.afterGroup) ? c.topic!.base : this.history(c)
        const previous = c.topic!.base
        const changed = base !== previous && (base.length !== previous.length ||
          base.some((m, i) => m !== previous[i] && !this.ports.sameBody?.(m, previous[i]) &&
            JSON.stringify(m) !== JSON.stringify(previous[i])))
        return { ...c, ...(changed ? { contextCheckpoint: undefined, contextEpoch: (c.contextEpoch ?? 0) + 1 } : {}),
          topic: { ...c.topic!, base: changed ? base : previous, afterGroup: undefined,
            inputs: c.topic!.inputs.map(i => i.message.id === input.message.id ? { ...i, state: 'running' } : i) } }
      })
      const saving = performance.now()
      await this.ports.save()
      const timing = preparationTimings.get(input.message)
      if (timing) timing.persist = Math.round(performance.now() - saving)
      if ((this.generations.get(id) ?? 0) !== generation) return
      const current = this.find(id)
      if (!current) return
      this.started.add(id)
      const execution = this.ports.run(current, input.message)
      if (current.topic?.inputs.some(i => i.state === 'queued')) void this.deliver(id)
      await execution
      this.started.delete(id)
      await this.deliveries.get(id)
      if ((this.generations.get(id) ?? 0) !== generation) return
      this.change(id, c => {
        const inputs = c.topic!.inputs.filter(i => i.message.id !== input.message.id && i.state !== 'consumed')
          .map(i => ['steering', 'accepted'].includes(i.state) ? { ...i, state: 'paused' as const, error: 'Response ended before this follow-up was applied' } : i)
        return { ...c, topic: { ...c.topic!, inputs, diagnostic: inputs.find(i => i.error)?.error } }
      })
      await this.ports.save()
    } catch (error) {
      if ((this.generations.get(id) ?? 0) === generation) {
        this.generations.set(id, generation + 1)
        this.deliveries.delete(id)
        this.fail(id, error)
      }
    } finally { this.started.delete(id); this.running.delete(id); this.pump() }
  }
}

/** Reload never replays uncertain model/tool execution. Only an explicit resume can restart it. */
export function recoverTopics(conversations: Conversation[]): Conversation[] {
  const latest = new Map<string, string>()
  for (const c of conversations) if (c.topic) latest.set(c.topic.rootId, c.id)
  return conversations.map(c => {
    if (!c.topic) return c
    if (!c.topic.inputs.length && c.topic.state === 'ready') {
      return latest.get(c.topic.rootId) === c.id ? c : releaseSettledPrefix(c)
    }
    return { ...c, topic: { ...c.topic,
      state: c.topic.state === 'routing' ? 'choice' : c.topic.state,
      inputs: c.topic.inputs.map(i => ({ ...i, state: 'paused' })) } }
  })
}
