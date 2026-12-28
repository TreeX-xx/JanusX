import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SuperAgentWorkflows } from '@janus-agent/janus-agent/superagent/workflows'
import { SuperAgentWorkflowStore, validateWorkflowGraph } from '@janus-agent/janus-agent/superagent/workflow-store'
import { workflowCheckpoint } from '@janus-agent/janus-agent/superagent/workflow-checkpoint'
import { workflowDecisionState, type SuperAgentWorkflow, type SuperAgentWorkflowPlan, type WorkflowDecision } from '../../src/shared/superagent-workflow'
import type { SuperAgentWorkerSnapshot } from '../../src/shared/superagent-worker'
import type { SuperAgentWorkers } from '../../src/main/janus/superagent/workers'
import type { SuperAgentStore } from '../../src/main/janus/superagent/store'
import type { SuperAgentEnvironments } from '../../src/main/janus/superagent/environments'
import { SuperAgentScheduler } from '../../src/main/janus/superagent/scheduler'
import { conversationState } from '../../src/main/terminal/conversation-session'
import { superAgentFixture, submission, workspace } from '../helpers/superagent-fixture'

class Native {
  rows = new Map<string, SuperAgentWorkerSnapshot>()
  starts: string[] = []
  listeners = new Set<(row: SuperAgentWorkerSnapshot) => void>()
  constructor(private store: SuperAgentStore, private path: string) {}
  subscribe(listener: (row: SuperAgentWorkerSnapshot) => void) { this.listeners.add(listener); return () => this.listeners.delete(listener) }
  setContinuation() {}
  snapshots(scope: string) { return [...this.rows.values()].filter(row => row.workspaceId === scope).map(row => structuredClone(row)) }
  publish(row: SuperAgentWorkerSnapshot) { for (const listener of this.listeners) listener(structuredClone(row)) }
  async start(workspaceId: string, workId: string) {
    const detail = await this.store.workDetail(workspaceId, workId), id = randomUUID(), conversation = conversationState(id, 'codex')
    conversation.connection = 'ready'; conversation.threadId = randomUUID(); conversation.turnId = randomUUID()
    await this.store.recordExecution(workspaceId, { executionId: id, instanceId: id, workId, cwd: this.path, expectedRevision: detail.work.revision,
      providerSessionId: conversation.threadId, nativeTurnId: conversation.turnId })
    const row: SuperAgentWorkerSnapshot = { workspaceId, workId, executionId: id, instanceId: id, conversationId: 'conversation-a', phase: 'running', conversation, disabledExtensions: [], stopConfirmed: false }
    this.rows.set(workId, row)
    for (const delivery of detail.deliveries.filter(row => row.status === 'pending')) await this.store.updateDelivery(workspaceId, { deliveryId: delivery.id, executionId: id, status: 'delivered' })
    this.starts.push(workId); this.publish(row); return row
  }
  async append() { throw new Error('Not used by this fixture') }
  async stopWork(_scope: string, workId: string) { const row = this.rows.get(workId); if (row) { row.stopConfirmed = true; row.phase = 'stopped'; this.publish(row) } }
  async settleReady(scope: string, workId: string) { await this.stopWork(scope, workId); const row = this.rows.get(workId)!; row.phase = 'ready'; this.publish(row) }
  async report(workId: string, kind: 'ready' | 'failure', revision?: number) {
    const row = this.rows.get(workId)!, detail = await this.store.workDetail(row.workspaceId, workId)
    await this.store.recordReport(row.workspaceId, { reportId: randomUUID(), executionId: row.executionId, kind, summary: kind === 'ready' ? 'Delivered' : 'Test failed', text: 'Reproducible report with evidence', assignmentRevision: revision ?? detail.work.assignment?.revision })
    row.phase = kind === 'ready' ? 'ready' : 'idle'; row.conversation.turnId = null; this.publish(row)
  }
}
const poll: typeof expect.poll = (actual, options) => expect.poll(actual, { timeout: 10000, ...options })
const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })
async function setup(readCheckpoint?: typeof workflowCheckpoint) {
  const f = await superAgentFixture(); cleanups.push(f.dispose)
  const checkout = join(f.root, 'checkout'); await mkdir(checkout)
  const git = (args: string[]) => execFileSync('git', args, { cwd: checkout, windowsHide: true, stdio: 'pipe' })
  git(['init', '-b', 'test']); git(['config', 'user.name', 'Fixture']); git(['config', 'user.email', 'fixture@example.test'])
  await writeFile(join(checkout, 'app.txt'), 'initial'); git(['add', '.']); git(['commit', '-m', 'fixture'])
  const scope = { ...workspace, workspacePath: checkout }
  const native = new Native(f.store, checkout), scheduler = new SuperAgentScheduler(f.store, native as unknown as SuperAgentWorkers, undefined, readCheckpoint)
  await scheduler.initialize()
  const bindings: Array<{ workId: string; checkout: { path: string }; removedAt: null }> = []
  const environments = { store: { snapshot: async () => ({ environments: bindings }) } } as unknown as SuperAgentEnvironments
  const connect = () => new SuperAgentWorkflows(f.store, scheduler, native as unknown as SuperAgentWorkers, environments, async (work, inputId) => {
    if (!bindings.some(row => row.workId === work.id)) bindings.push({ workId: work.id, checkout: { path: checkout }, removedAt: null })
    await scheduler.request(scope.workspaceId, work.id, inputId)
  })
  const workflows = connect()
  cleanups.push(async () => { await workflows.close(); await scheduler.close() })
  const snapshot = async () => (await workflows.snapshot(scope.workspaceId)).workflows[0]
  return { ...f, checkout, scope, native, scheduler, workflows, snapshot, connect,
    async plan(nodes?: SuperAgentWorkflowPlan['nodes'], rules: Pick<SuperAgentWorkflowPlan, 'decisions' | 'weaveRefs' | 'description'> = {}) {
      const receipt = await f.store.receiveInput(scope, submission('Arrange one developer and one tester'))
      return workflows.create(scope.workspaceId, { ...rules, inputId: receipt.input.id, key: 'feature', title: 'Feature delivery', goal: 'Implement and verify', nodes: nodes ?? [
        { key: 'dev', role: 'develop', label: 'Developer', title: 'Implement', goal: 'Change app.txt', dependencies: [] },
        { key: 'test', role: 'test', label: 'Tester', title: 'Verify', goal: 'Verify app.txt without editing source', dependencies: ['dev'] },
      ] })
    },
    async control(action: 'pause' | 'resume' | 'stop') {
      if (action === 'pause') await poll(async () => (await snapshot()).nodes.some(node => node.state === 'running'), { timeout: 10000 }).toBe(true)
      const flow = await snapshot(); return workflows.control({ workspaceId: scope.workspaceId, workflowId: flow.id, expectedRevision: flow.revision, action })
    },
  }
}

const decision: WorkflowDecision = { key: 'pick', question: 'Which design?', targets: ['dev'],
  options: [{ key: 'a', label: 'Compact', sourceKey: 'left' }, { key: 'b', label: 'Spacious', sourceKey: 'right' }] }
const step = (key: string, dependencies: string[] = [], role: 'other' | 'develop' | 'test' = 'other') =>
  ({ key, role, label: key, goal: key, title: key, dependencies })
const choose = (flow: SuperAgentWorkflow, gate = decision) => ({
  workspaceId: flow.workspaceId, workflowId: flow.id, eventId: randomUUID(), expectedRevision: flow.revision,
  decisionKey: gate.key, optionKey: 'b', reportIds: workflowDecisionState(flow, gate).reportIds,
})

describe('durable Worker workflows', () => {
  it('holds only the decision consumers, restores a pending choice and serializes conflicting confirmations', async () => {
    const f = await setup(), workspaceId = f.scope.workspaceId
    const nodes = [step('left'), step('right'), step('dev', ['left', 'right'], 'develop'), step('independent', ['left']), step('test', ['dev'], 'test')]
    await expect(f.plan(nodes, { decisions: [{ ...decision, targets: ['independent'] }] })).rejects.toThrow('depend directly')
    const flow = await f.plan(nodes, { decisions: [decision] })
    const [left, right, dev, independent, test] = flow.nodes.map(row => row.workId!)
    const initial = await f.store.workDetail(workspaceId, dev)
    await poll(() => f.native.starts).toEqual([left, right])
    await f.native.report(left, 'ready')
    await poll(() => f.native.starts).toEqual([left, right, independent])
    await expect(f.workflows.decide(choose(await f.snapshot()))).rejects.toThrow(/changed/)
    await f.native.report(independent, 'ready')
    await f.native.report(right, 'ready')
    await poll(async () => (await f.snapshot()).history.length).toBe(3)
    await poll(async () => (await f.scheduler.snapshot(workspaceId)).occupied).toBe(0)
    const pending = await f.snapshot()
    expect(pending.nodes).toHaveLength(5)
    expect(await f.workflows.admission(workspaceId, dev, true)).toBe(false)
    expect((await f.store.workDetail(workspaceId, dev)).deliveries).toEqual(initial.deliveries)
    expect((await f.scheduler.snapshot(workspaceId)).entries.some(row => row.workId === dev)).toBe(false)
    await f.workflows.control({ workspaceId, workflowId: flow.id, action: 'pause', expectedRevision: pending.revision })
    await expect(f.workflows.decide(choose(await f.snapshot()))).rejects.toThrow('paused')
    await f.workflows.close()
    const restored = f.connect()
    cleanups.push(() => restored.close())
    const current = async () => (await restored.snapshot(workspaceId)).workflows[0]
    expect((await current()).state).toBe('interrupted')
    await expect(restored.decide(choose(await current()))).rejects.toThrow('paused')
    await restored.control({ workspaceId, workflowId: flow.id, expectedRevision: (await current()).revision, action: 'resume' })
    expect(f.native.starts).toEqual([left, right, independent])
    const selection = choose(await current())
    await expect(restored.decide({ ...selection, reportIds: [randomUUID()] })).rejects.toThrow('changed')
    await expect(restored.decide({ ...selection, workspaceId: 'other' })).rejects.toThrow('Unknown workflow')
    await expect(restored.decide({ ...selection, optionKey: 'unknown' })).rejects.toThrow('Unknown decision')
    const [first, retry, conflict] = await Promise.allSettled([restored.decide(selection), restored.decide(selection),
      restored.decide({ ...selection, eventId: randomUUID(), optionKey: 'a' })])
    expect([first.status, retry.status, conflict.status]).toEqual(['fulfilled', 'fulfilled', 'rejected'])
    await expect(restored.decide({ ...selection, optionKey: 'a' })).rejects.toThrow('different options')
    await poll(() => f.native.starts).toEqual([left, right, independent, dev])
    const delivered = async (workId: string) => {
      const row = (await current()).nodes.find(row => row.workId === workId)!
      const resource = (await f.store.snapshot(workspaceId)).inputs.find(input => input.id === row.inputId)!.resourceId
      return (await f.store.readResource(workspaceId, resource)).text
    }
    expect(await delivered(independent)).not.toContain('Spacious')
    expect(await delivered(dev)).toContain('Spacious')
    await f.native.report(dev, 'ready')
    await poll(() => f.native.starts.at(-1)).toBe(test)
    expect(await delivered(test)).toContain('Spacious')
    await f.native.report(test, 'failure')
    await poll(() => f.native.starts.filter(id => id === dev).length).toBe(2)
    expect((await current()).choices).toHaveLength(1)
    expect(await delivered(dev)).toContain('Spacious')
    await f.native.report(dev, 'ready')
    await poll(() => f.native.starts.filter(id => id === test).length).toBe(2)
    await f.native.report(test, 'ready')
    await poll(async () => (await current()).state).toBe('completed')
    expect((await new SuperAgentWorkflowStore(f.root).snapshot()).workflows[0].choices).toMatchObject([{ round: 1, optionKey: 'b' }])
  }, 30000)
  it('requires a fresh explicit decision when repair replaces the proposal, even with the same labels', async () => {
    const f = await setup()
    const gate = { ...decision, targets: ['test'], options: decision.options.map(row => ({ ...row, sourceKey: 'dev' })) }
    const [dev, test] = (await f.plan(undefined, { decisions: [gate] })).nodes.map(node => node.workId!)
    await poll(() => f.native.starts).toEqual([dev])
    await f.native.report(dev, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    const first = choose(await f.snapshot(), gate)
    await f.workflows.decide(first)
    await poll(() => f.native.starts).toEqual([dev, test])
    await f.native.report(test, 'failure')
    await poll(() => f.native.starts).toEqual([dev, test, dev])
    await f.native.report(dev, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    const next = choose(await f.snapshot(), gate)
    expect(next.reportIds).not.toEqual(first.reportIds)
    await f.workflows.decide(first)
    expect(f.native.starts).toEqual([dev, test, dev])
    await expect(f.workflows.decide({ ...next, reportIds: first.reportIds })).rejects.toThrow('changed')
    await f.workflows.decide({ ...next, optionKey: 'a' })
    await poll(() => f.native.starts).toEqual([dev, test, dev, test])
    expect((await f.snapshot()).choices?.map(row => [row.optionKey, row.round])).toEqual([['b', 1], ['a', 2]])
  }, 20000)
  it('pins required Weave evidence through handoff and repair and rechecks authorization before release', async () => {
    const f = await setup(), workspaceId = f.scope.workspaceId
    let enabled = true, version = 'v1', reads = 0
    const rules = { weaveRefs: ['weave:agent-superagent-handoff#transfer'], description: 'Retain keyboard access across all steps.' }
    await expect(f.plan(undefined, rules)).rejects.toThrow('Weave required by Developer, Tester')
    expect((await f.store.snapshot(workspaceId)).works).toHaveLength(0)
    f.workflows.knowledgeSource = {
      async resolve(scope, refs) {
        expect(scope).toBe(workspaceId)
        reads++
        return refs.map(ref => ({ ref, version, workspacePath: f.checkout, text: 'Use keyboard ' + version }))
      },
      async authorize(scope, path) {
        if (scope !== workspaceId || path !== f.checkout || !enabled) throw new Error('revoked')
      },
    }
    const flow = await f.plan(undefined, rules)
    const [dev, test] = flow.nodes.map(node => node.workId!)
    const assignment = async (workId: string) => {
      const node = (await f.snapshot()).nodes.find(row => row.workId === workId)!
      const resource = (await f.store.snapshot(workspaceId)).inputs.find(row => row.id === node.inputId)!.resourceId
      return (await f.store.readResource(workspaceId, resource)).text
    }
    await poll(() => f.native.starts).toEqual([dev])
    expect(await assignment(dev)).toContain('Use keyboard v1')
    expect(await assignment(dev)).toContain(rules.description)
    version = 'v2'
    enabled = false
    await f.native.report(dev, 'ready')
    await poll(async () => (await f.snapshot()).diagnostic).toContain('Weave required by Tester')
    expect(f.native.starts).toEqual([dev])
    await expect(f.control('resume')).rejects.toThrow('revoked')
    enabled = true
    await f.control('resume')
    await poll(() => f.native.starts).toEqual([dev, test])
    expect(await assignment(test)).toContain('Use keyboard v1')
    await f.native.report(test, 'failure')
    await poll(() => f.native.starts).toEqual([dev, test, dev])
    expect(await assignment(dev)).toContain('Use keyboard v1')
    expect(reads).toBe(1)
    const next = await f.plan(undefined, rules)
    expect(next.knowledge?.[0].version).toBe('v2')
    expect(reads).toBe(2)
  })
  it('rejects duplicate, missing and cyclic dependency keys before creating work', () => {
    expect(() => validateWorkflowGraph([{ key: 'a', dependencies: [] }, { key: 'a', dependencies: [] }])).toThrow('Duplicate')
    expect(() => validateWorkflowGraph([{ key: 'a', dependencies: ['missing'] }])).toThrow('Unknown')
    expect(() => validateWorkflowGraph([{ key: 'a', dependencies: ['b'] }, { key: 'b', dependencies: ['a'] }])).toThrow('cycle')
  })
  it('starts the developer only, hands off the actual checkout and completes after the tester stops', async () => {
    const f = await setup(), flow = await f.plan(), [dev, test] = flow.nodes
    await poll(() => f.native.starts).toEqual([dev.workId])
    expect((await f.scheduler.snapshot(f.scope.workspaceId)).entries).toHaveLength(1)
    await writeFile(join(f.checkout, 'app.txt'), 'developed')
    await f.native.report(dev.workId!, 'ready')
    await poll(async () => ({ starts: f.native.starts, diagnostic: (await f.snapshot()).diagnostic }), { timeout: 10000 }).toEqual({ starts: [dev.workId, test.workId], diagnostic: undefined })
    const tester = await f.store.workDetail(f.scope.workspaceId, test.workId!)
    expect(tester.work.environmentSelection).toMatchObject({ path: f.checkout, includeChanges: true })
    expect((await f.snapshot()).nodes[1].checkpoint?.sha256).toHaveLength(64)
    await f.native.report(test.workId!, 'ready')
    await poll(async () => (await f.snapshot()).state).toBe('completed')
    expect((await f.snapshot()).history).toHaveLength(2)
  })
  it('blocks a ready report when the worker was stopped before its turn succeeded', async () => {
    const f = await setup(), [dev, test] = (await f.plan()).nodes
    await poll(() => f.native.starts).toEqual([dev.workId])
    const waiting = await f.store.workDetail(f.scope.workspaceId, test.workId!)
    const execution = f.native.rows.get(dev.workId!)!
    const { work } = await f.store.workDetail(f.scope.workspaceId, dev.workId!)
    await f.store.recordReport(f.scope.workspaceId, {
      reportId: randomUUID(), executionId: execution.executionId, kind: 'ready', summary: 'Ready',
      text: 'Reported before native exit', assignmentRevision: work.assignment!.revision,
    })
    await f.native.stopWork(f.scope.workspaceId, dev.workId!)
    await poll(async () => (await f.snapshot()).state).toBe('blocked')
    expect((await f.snapshot()).nodes[0].diagnostic).toMatch(/stopped/i)
    expect((await f.store.workDetail(f.scope.workspaceId, test.workId!)).deliveries).toEqual(waiting.deliveries)
    expect(f.native.starts).toEqual([dev.workId])
  })
  it.each(['handoff', 'report'] as const)('stops during the %s scan and ignores its late result', async stage => {
    let scans = 0, notify!: () => void, finish!: () => void, signal: AbortSignal | undefined
    const started = new Promise<void>(resolve => { notify = resolve })
    const release = new Promise<void>(resolve => { finish = resolve })
    const f = await setup(async (path, abort) => {
      const result = await workflowCheckpoint(path, abort)
      if (++scans === (stage === 'handoff' ? 1 : 3)) { signal = abort; notify(); await release }
      return result
    })
    try {
      const flow = await f.plan(), [dev, test] = flow.nodes
      await poll(() => f.native.starts).toEqual([dev.workId])
      await f.native.report(dev.workId!, 'ready')
      if (stage === 'report') {
        await poll(() => f.native.starts).toEqual([dev.workId, test.workId])
        await f.native.report(test.workId!, 'ready')
      }
      await started
      await f.control('stop')
      expect(signal?.aborted).toBe(true)
      finish()
      await poll(async () => (await f.snapshot()).state).toBe('stopped')
      expect((await f.snapshot()).nodes[1].state).toBe('stopped')
      expect(f.native.starts.length).toBe(stage === 'handoff' ? 1 : 2)
    } finally { finish() }
  }, 15000)
  it('pauses future steps and resumes without restarting a completed developer', async () => {
    const f = await setup(), flow = await f.plan(), [dev, test] = flow.nodes
    await poll(() => f.native.starts.length).toBe(1); await f.control('pause')
    await f.native.report(dev.workId!, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    expect(f.native.starts).toEqual([dev.workId]); expect(await f.workflows.admission(f.scope.workspaceId, test.workId!)).toBe(false)
    await f.control('resume'); await poll(() => f.native.starts).toEqual([dev.workId, test.workId])
  })
  it('shares capacity between independent nodes and preserves queued work on pause', async () => {
    const f = await setup(); await f.scheduler.configure(1)
    const flow = await f.plan(['a', 'b', 'c'].map(key => ({ key, role: 'develop', label: key, title: key, goal: key, dependencies: [] })))
    await poll(() => f.native.starts.length).toBe(1); await f.control('pause')
    await f.native.report(flow.nodes[0].workId!, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    expect(f.native.starts.length).toBe(1)
    expect((await f.scheduler.snapshot(f.scope.workspaceId)).paused).toBe(2)
    await f.control('resume'); await poll(() => f.native.starts).toEqual(flow.nodes.slice(0, 2).map(node => node.workId))
  })
  it('stops only its own children, including dependency-waiting work', async () => {
    const f = await setup(), flow = await f.plan()
    const receipt = await f.store.receiveInput(f.scope, submission('Unrelated'))
    const other = await f.store.createWork(f.scope.workspaceId, { creationId: randomUUID(), sourceInputId: receipt.input.id, title: 'Other', goal: 'Other' })
    await f.scheduler.request(f.scope.workspaceId, other.id, receipt.input.id)
    await poll(() => f.native.starts.length).toBe(2); await f.control('stop')
    await poll(async () => (await f.snapshot()).state).toBe('stopped')
    expect(f.native.rows.get(other.id)?.stopConfirmed).toBe(false)
    expect((await f.store.workDetail(f.scope.workspaceId, flow.nodes[1].workId!)).deliveries.every(row => row.status === 'cancelled')).toBe(true)
  })
  it('updates a paused queue entry for supplemental input without losing its FIFO position', async () => {
    const f = await setup(); await f.scheduler.configure(1)
    const flow = await f.plan(['a', 'b'].map(key => ({ key, role: 'develop', label: key, title: key, goal: key, dependencies: [] })))
    await poll(() => f.native.starts.length).toBe(1); await f.control('pause')
    const second = flow.nodes[1].workId!, before = (await f.scheduler.snapshot(f.scope.workspaceId)).entries.find(row => row.workId === second)!
    const receipt = await f.store.receiveInput(f.scope, submission('Additional explicit constraint'))
    await f.store.prepareDispatch(f.scope.workspaceId, second, receipt.input.id, { goal: 'b with additional constraint', constraints: ['Preserve current behavior'], backgroundInputIds: [flow.sourceInputId] })
    await f.native.report(flow.nodes[0].workId!, 'ready'); await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    await f.control('resume'); await poll(() => f.native.starts.length).toBe(2)
    const after = (await f.scheduler.snapshot(f.scope.workspaceId)).entries.find(row => row.workId === second)!
    expect(after.order).toBe(before.order); expect(after.inputId).toBe(receipt.input.id)
    await f.native.report(second, 'ready'); await poll(async () => (await f.snapshot()).state).toBe('completed')
  })
  it('repairs once after a failed test, then blocks a second failure', async () => {
    const f = await setup(), flow = await f.plan(), [dev, test] = flow.nodes
    await poll(() => f.native.starts.length).toBe(1); await f.native.report(dev.workId!, 'ready')
    await poll(() => f.native.starts.length).toBe(2); await f.native.report(test.workId!, 'failure')
    await poll(() => f.native.starts).toEqual([dev.workId, test.workId, dev.workId])
    await f.native.report(dev.workId!, 'ready'); await poll(() => f.native.starts.length).toBe(4)
    await f.native.report(test.workId!, 'failure'); await poll(async () => (await f.snapshot()).state).toBe('blocked')
    expect((await f.snapshot()).repairRound).toBe(1); expect(f.native.starts.length).toBe(4)
  })
  it('does not revive a stopped dependency-waiting child when its developer finishes', async () => {
    const f = await setup(), flow = await f.plan(), [dev, test] = flow.nodes
    await poll(() => f.native.starts.length).toBe(1)
    await f.workflows.stopChild(f.scope.workspaceId, test.workId!)
    const detail = await f.store.workDetail(f.scope.workspaceId, test.workId!)
    await f.store.controlWork(f.scope.workspaceId, test.workId!, detail.work.revision, 'stop')
    await f.scheduler.cancel(f.scope.workspaceId, test.workId!)
    await f.native.report(dev.workId!, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    expect((await f.snapshot()).state).toBe('blocked'); expect(f.native.starts).toEqual([dev.workId])
    await f.control('resume'); await poll(() => f.native.starts).toEqual([dev.workId, test.workId])
  })
  it('does not advance on a stale assignment report', async () => {
    const f = await setup(), flow = await f.plan()
    await poll(() => f.native.starts.length).toBe(1); await f.native.report(flow.nodes[0].workId!, 'ready', 999)
    await poll(async () => (await f.scheduler.snapshot(f.scope.workspaceId)).occupied).toBe(0)
    expect((await f.snapshot()).nodes[1].state).toBe('waiting'); expect(f.native.starts.length).toBe(1)
  })
  it('blocks a verification report if source bytes changed during testing', async () => {
    const f = await setup(), flow = await f.plan()
    await poll(() => f.native.starts.length).toBe(1); await f.native.report(flow.nodes[0].workId!, 'ready')
    await poll(() => f.native.starts.length).toBe(2); await writeFile(join(f.checkout, 'app.txt'), 'changed during test')
    await f.native.report(flow.nodes[1].workId!, 'ready')
    await poll(async () => (await f.snapshot()).state).toBe('blocked')
    expect((await f.snapshot()).diagnostic).toContain('Code changed')
  })
  it('isolates a future decision without erasing its record or preventing old workflows from being saved', async () => {
    const f = await setup(), { workspaceId } = f.scope
    const flow = await f.plan()
    await f.control('pause')
    await f.workflows.close()
    const ledger = new SuperAgentWorkflowStore(f.root)
    const original = JSON.parse(await readFile(ledger.path, 'utf8'))
    const future = { ...original.workflows[0], decisions: [{ ...decision, newCondition: 'review-by-owner' }] }
    const older = { ...original.workflows[0], id: randomUUID(), nodes: flow.nodes.map(node => ({ ...node, workId: randomUUID() })) }
    await writeFile(ledger.path, JSON.stringify({ ...original, workflows: [future, older] }))
    const [locked, old] = (await ledger.snapshot()).workflows
    expect(locked).toMatchObject({ state: 'interrupted', unsupportedDecision: true, diagnostic: expect.stringMatching(/upgrade/i) })
    expect(old.state).toBe('interrupted')
    expect(old.unsupportedDecision).toBeUndefined()
    const restored = f.connect()
    cleanups.push(() => restored.close())
    expect(await restored.admission(workspaceId, flow.nodes[0].workId!, true)).toBe(false)
    await expect(restored.control({ workspaceId, workflowId: flow.id, expectedRevision: locked.revision, action: 'resume' })).rejects.toThrow('Upgrade')
    await expect(restored.validateSupplement(workspaceId, flow.nodes[1].workId!)).rejects.toThrow('Upgrade')
    await ledger.save({ ...old, title: 'Restored' })
    const disk = JSON.parse(await readFile(ledger.path, 'utf8'))
    expect(disk.workflows[0]).toEqual(future)
    expect(disk.workflows[1].title).toBe('Restored')
  })
  it('restores active plans as interrupted without replay and preserves corrupted records', async () => {
    const f = await setup(); await f.plan()
    const restored = new SuperAgentWorkflowStore(f.root)
    expect((await restored.snapshot()).workflows[0].state).toBe('interrupted')
    await f.workflows.close(); await writeFile(restored.path, '{damaged')
    await expect(new SuperAgentWorkflowStore(f.root).snapshot()).rejects.toThrow('preserved')
    expect(await readFile(restored.path, 'utf8')).toBe('{damaged')
  })
  it('identifies dirty and untracked handoff bytes without writing Git history', async () => {
    const f = await setup(), before = await workflowCheckpoint(f.checkout)
    await writeFile(join(f.checkout, 'untracked.txt'), 'new')
    expect((await workflowCheckpoint(f.checkout)).sha256).not.toBe(before.sha256)
  })
  it('frames file boundaries so concatenating a removed file cannot preserve the checkpoint', async () => {
    const f = await setup(), extra = join(f.checkout, 'zz-extra.txt')
    await writeFile(extra, 'payload')
    const before = await workflowCheckpoint(f.checkout), metadata = await lstat(extra)
    await writeFile(join(f.checkout, 'app.txt'), 'initial' + JSON.stringify(['zz-extra.txt', metadata.mode]) + 'payload')
    await unlink(extra)
    expect((await workflowCheckpoint(f.checkout)).sha256).not.toBe(before.sha256)
  })
})

describe('approved changes during execution', () => {
  it('adds a prerequisite while a developer runs, without restarting it or releasing the test early', async () => {
    const f = await setup()
    const flow = await f.plan(), workspaceId = flow.workspaceId
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('running')
    const approval = await f.store.receiveInput(f.scope, submission('Add translation check, then test'))
    const change = { eventId: approval.input.eventId, workflowId: flow.id, workspaceId, inputId: approval.input.id,
      reason: 'Translation check', add: [step('i18n')], links: [{ target: 'test', requires: 'i18n' }],
      expectedRevision: (await f.snapshot()).revision }
    const [updated, repeat] = await Promise.all([f.workflows.amend(change), f.workflows.amend(change)])
    expect(repeat.nodes).toHaveLength(3)
    expect(updated.nodes[1].dependencies).toEqual(['dev', 'i18n'])
    await poll(() => f.native.starts.length).toBe(2)
    await f.native.report(flow.nodes[0].workId!, 'ready')
    await poll(async () => (await f.snapshot()).nodes[0].state).toBe('done')
    expect(f.native.starts).toHaveLength(2)
    await f.native.report(updated.nodes[2].workId!, 'ready')
    await poll(() => f.native.starts[2]).toBe(flow.nodes[1].workId)
    expect((await new SuperAgentWorkflowStore(f.root).snapshot()).workflows[0].amendments).toEqual([change])
    await expect(f.workflows.amend({ ...change, eventId: randomUUID() })).rejects.toThrow('changed')
  })
  it('rejects cycles and changed dependencies on live steps before creating any work', async () => {
    const f = await setup()
    const flow = await f.plan(), workspaceId = flow.workspaceId
    await f.control('pause')
    const approval = await f.store.receiveInput(f.scope, submission('Adjust'))
    const change = { eventId: approval.input.eventId, workflowId: flow.id, workspaceId, inputId: approval.input.id,
      reason: 'Adjust', add: [step('next', ['test'])], links: [{ target: 'test', requires: 'next' }],
      expectedRevision: (await f.snapshot()).revision }
    await expect(f.workflows.amend({ ...change, eventId: randomUUID() })).rejects.toThrow('new approval')
    await expect(f.workflows.amend(change)).rejects.toThrow('cycle')
    await expect(f.workflows.amend({ ...change, links: [{ target: 'dev', requires: 'next' }] })).rejects.toThrow('unstarted')
    expect((await f.store.snapshot(workspaceId)).works).toHaveLength(2)
    expect((await f.snapshot()).nodes).toHaveLength(2)
  })
})
