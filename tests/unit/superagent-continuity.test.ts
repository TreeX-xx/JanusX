// weave:agent-superagent-continuity
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { SuperAgentWorkers } from '../../src/main/janus/superagent/workers'
import { SuperAgentEnvironments } from '../../src/main/janus/superagent/environments'
import { SuperAgentEnvironmentStore } from '../../src/main/janus/superagent/environment-store'
import { artifactVersion } from '../../src/main/janus/superagent/work-versions'
import { WorkGroups } from '../../src/main/janus/superagent/work-groups'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import { ManagedEngineFixture } from '../helpers/superagent-managed-fixture'
import type { WorkGroup } from '../../src/shared/work-continuity'

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close() })
const poll = { timeout: 20000, interval: 50 }
const origin = () => ({ conversationId: 'root', eventId: randomUUID(), text: 'Build Alpha, update Beta.' })
const request = (dependent = true) => ({ title: 'Engine update', steps: [
  { key: 'lib', workspaceId: 'alpha', title: 'Login', goal: 'Build engine', action: 'new',
    outputs: dependent ? ['library.tgz'] : [] },
  { key: 'app', workspaceId: 'beta', title: 'Login', goal: 'Update desktop', action: 'new',
    dependencies: dependent ? ['lib'] : [] },
] })
const approve = ({ id, revision }: WorkGroup) => ({ id, revision, action: 'approve' })
const done = async (engine: ManagedEngineFixture, label = 'Delivered') => {
  const reportId = randomUUID()
  await engine.tool('report_work', { reportId, kind: 'ready', summary: label, text: 'Runtime evidence for ' + label })
  engine.end()
  return reportId
}
async function setup(capacity = 2) {
  const f = await environmentFixture()
  cleanup.push(f.dispose)
  const beta = join(f.root, 'beta')
  await mkdir(beta)
  await f.git(['init', '-b', 'main'], beta)
  await f.git(['config', 'user.name', 'Fixture'], beta)
  await f.git(['config', 'user.email', 'fixture@example.invalid'], beta)
  await f.commit(beta, 'desktop')
  const projects = [{ id: 'alpha', name: 'Alpha', path: f.repo }, { id: 'beta', name: 'Beta', path: beta }]
  const repo = async (id: string) => projects.find(p => p.id === id)?.path
  const engines: ManagedEngineFixture[] = []
  const environments = new SuperAgentEnvironments(new SuperAgentEnvironmentStore(f.root), f.store, repo, () => [])
  const mcpEntry = join(f.root, 'worker-mcp.js')
  await writeFile(mcpEntry, '')
  const workers = new SuperAgentWorkers(f.store, environments, f.root, async backend => ({
    backend, command: 'fixture', env: {}, mcpCommand: process.execPath, mcpEntry,
  }), (_id, publish) => { const engine = new ManagedEngineFixture(publish); engines.push(engine); return engine }, 60_000)
  const host = new DesktopSuperAgentService(f.store, repo, environments, workers)
  const signal = new AbortController().signal
  const coordinator = createCoordinator()
  host.activation = { signal, active: true, declares: method => method === 'orchestration.decide',
    call: (method, value, s) => coordinator.call(method, value, s ?? signal) }
  host.workspaceDirectory = async () => projects
  cleanup.push(() => host.close())
  await host.configureCapacity(capacity)
  const group = async (id?: string) => (await host.groups.list()).find(g => !id || id === g.id)!
  return { ...f, host, engines, group, projects, beta }
}

it('resolves matching titles across projects and searches originals with no side effects or revoked results', async () => {
  const { host, engines, projects } = await setup()
  for (const item of projects) {
    const { input } = await host.submitInput({ workspaceId: item.id, text: 'Input for ' + item.name + '通知岛动效', conversationId: 'topic', eventId: randomUUID() })
    await host.store.createWork(item.id, { sourceInputId: input.id, creationId: input.id, title: '登录页面', goal: 'Build login' })
  }
  const result = await host.history.search({ query: '登录页面' }, undefined, 1)
  expect(result).toMatchObject({ total: 2, nextOffset: 1 })
  const first = result.works[0]
  const key = JSON.stringify([first.workspaceId, first.workId])
  const archived = { [key]: first.revision }
  const rest = await host.history.search({ list: { archived } }, undefined, 1)
  expect(rest).toMatchObject({ total: 1, nextOffset: null })
  expect(rest.works[0].workspaceId).not.toBe(first.workspaceId)
  expect((await host.history.search({ list: { archived, archivedOnly: true } })).works).toEqual([first])
  expect((await host.history.search({ list: { archived: {}, unread: [key] } })).works).toEqual([first])
  expect((await host.history.search({ list: { archived: { [key]: first.revision + 1 } } })).total).toBe(2)
  expect((await host.history.search({ query: '通知岛动画' })).total).toBe(2)
  expect((await host.history.search({ query: 'alpha通知岛动效' })).works[0]).toMatchObject({ workspaceId: 'alpha', matched: 'input' })
  const stale = [...projects]
  host.workspaceDirectory = vi.fn().mockResolvedValueOnce(stale).mockResolvedValue([projects[1]])
  expect((await host.history.search({ query: '登录页面' })).works.map(w => w.workspaceId)).toEqual(['beta'])
  expect(engines).toHaveLength(0)
})

it('locates the matching published reply without returning its text or reading a worker log', async () => {
  const { host, repo, engines } = await setup()
  const workspaceId = 'alpha'
  const { input } = await host.submitInput({ workspaceId, text:'Review navigation', conversationId:'topic', eventId: randomUUID() })
  const work = await host.store.createWork(workspaceId, { sourceInputId:input.id, creationId:input.id, title:'Navigation', goal:'Review layout' })
  const run = await host.store.recordExecution(workspaceId, { executionId:randomUUID(), workId:work.id,
    expectedRevision:work.revision, instanceId:randomUUID(), cwd:repo, providerSessionId:'thread', nativeTurnId:'first' })
  const report = await host.store.recordReport(workspaceId, { reportId:randomUUID(), executionId:run.id,
    kind:'ready', summary:'Done', text:'Evidence' })
  host.replies.observe({ workspaceId, workId:work.id, executionId:run.id, report, phase:'ready', conversation:{
    threadId:'thread', turnId:null, items:[
      { id:'a', turnId:'first', type:'reasoning', status:'completed', text:'PRIVATE_THOUGHT' },
      { id:'b', turnId:'first', type:'agentMessage', status:'completed', text:'ResponsiveToolbar is ready' },
    ],
  } } as Parameters<typeof host.replies.observe>[0])
  const log = vi.spyOn(host,'workerLog')
  const list = { archived:{} }
  const result = await host.history.search({ query:'ResponsiveToolbar', list })
  expect(result.works).toMatchObject([{ workId:work.id, matched:'reply', matchedReportId:report.id, rounds:1 }])
  expect(JSON.stringify(result)).not.toContain('ResponsiveToolbar')
  expect((await host.history.search({ query:'PRIVATE_THOUGHT', list })).total).toBe(0)
  expect(log).not.toHaveBeenCalled()
  expect(engines).toHaveLength(0)
})

it('confirms one proposal once and hands off only the approved version after upstream settlement', async () => {
  const { host, group, engines, repo, beta } = await setup()
  const input = origin()
  const draft = await host.groups.propose(input, request())
  expect((await host.groups.propose(input, request())).id).toBe(draft.id)
  expect(engines).toHaveLength(0)
  const confirmations = await Promise.allSettled([host.groups.control(approve(draft)), host.groups.control(approve(draft))])
  expect(confirmations.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  expect(engines[0].options!.cwd).toBe(repo)
  expect(engines[0].inputs[0].text).not.toContain('Update desktop')
  await writeFile(join(repo, 'library.tgz'), 'new package')
  await engines[0].tool('report_work', { reportId: randomUUID(), kind: 'ready', summary: 'Lib ready', report: {
    completed: ['Built library'], artifacts: [], questions: [], details: '', limitations: ['Optional check failed'],
    checks: [{ method: 'Optional check', status: 'failed', result: 'Unavailable', evidence: [] }] } })
  expect((await group()).steps[1].state).toBe('waiting')
  engines[0].end()
  await expect.poll(async () => (await group()).steps[1].state, poll).toBe('active')
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  expect(engines[1].options!.cwd).toBe(beta)
  const file = await artifactVersion(repo, 'library.tgz')
  expect(engines[1].inputs[0].text).toContain(file.sha256)
  expect(engines[1].inputs[0].text).toContain('Optional check failed')
  await done(engines[1])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  const saved = await group()
  expect(saved.steps[0].result?.artifacts).toEqual([file])
  const review = await host.history.inspect({ workspaceId: 'alpha', workId: saved.steps[0].workId! })
  expect(review.checkpoints[0]).toMatchObject({ kind: 'ready', version: { dirty: true, branch: 'main' } })
  expect(review.checkpoints[0].version?.fingerprint).toMatch(/^[a-f0-9]{64}$/)
  expect(review.changes).toContain('library.tgz')
  expect(engines).toHaveLength(2)
  const check = { action: 'verify', id: saved.id, revision: saved.revision }
  await host.groups.control(check)
  await host.history.checkDirectContinuation('alpha', saved.steps[0].workId!)
  await writeFile(join(repo, 'library.tgz'), 'Changed by a later user')
  await expect(host.history.checkDirectContinuation('alpha', saved.steps[0].workId!)).rejects.toThrow(/work_group/)
  await expect(host.groups.control(check)).rejects.toThrow(/changed/)
  expect((await group()).state).toBe('stale')
  expect((await group()).steps.map(row => row.state)).toEqual(['stale', 'stale'])
  expect((await group()).steps[0].result?.artifacts).toEqual([file])
  expect(engines).toHaveLength(2)
})

it('respects global capacity, handles independent work, and preserves a scoped handoff on another engine', async () => {
  const { host, group, engines } = await setup(1)
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  expect(engines).toHaveLength(1)
  expect((await host.scheduleSnapshot('beta')).queued).toBe(1)
  expect((await group()).steps[1]).toMatchObject({ schedule: 'queued', queuePosition: 1 })
  const id = (await group()).steps[0].workId!
  const handoff = async () => host.groups.forHistory({ conversationId: 'review', eventId: randomUUID(), workspaceId: 'alpha', workId: id,
    revision: (await host.workDetail('alpha', id)).work.revision, action: 'handoff', instruction: 'Improve caching', target: 'current', workerBackend: 'claude' })
  await expect(handoff()).rejects.toThrow(/active/)
  await done(engines[0], 'Already built')
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  await done(engines[1])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  const handoffPlan = await handoff()
  await host.groups.control(approve(handoffPlan))
  await expect.poll(() => engines[2]?.inputs.length, poll).toBe(1)
  expect(engines[2].state.engine).toBe('claude')
  expect(engines[2].inputs[0].text).toContain('Already built')
  expect(engines[2].inputs[0].text).toContain('Improve caching')
  expect((await group(handoffPlan.id)).steps[0].workId).not.toBe(id)
  expect((await host.workDetail('alpha', id)).work.latestReportId).toBeTruthy()
  expect(() => host.groups.assertTransferFree('alpha', id)).toThrow(/handoff/)
  const running = await group(handoffPlan.id)
  await host.groups.control({ action: 'cancel', id: running.id, revision: running.revision })
  expect((await group(handoffPlan.id)).state).toBe('cancelled')
  expect((await host.history.inspect({ workspaceId: 'alpha', workId: id })).transferBusy).toBe(true)
  expect(() => host.groups.assertTransferFree('alpha', id)).toThrow(/handoff/)
  await done(engines[2])
  await expect.poll(() => host.groups.hasActiveHandoff('alpha', id), poll).toBe(false)
})

it('rejects cycles, unapproved paths, code changes, or permission loss before dispatch', async () => {
  const { host, engines, projects, repo } = await setup()
  const graph = request()
  graph.steps[0].dependencies = ['app']
  await expect(host.groups.propose(origin(), graph)).rejects.toThrow(/acyclic/)
  await expect(artifactVersion(repo, '../beta/feature.txt')).rejects.toThrow()
  await expect(artifactVersion(repo, '.env')).rejects.toThrow()
  if (process.platform !== 'win32') {
    await symlink('feature.txt', join(repo, 'link'))
    await expect(artifactVersion(repo, 'link')).rejects.toThrow(/Linked/)
    // The next assertion compares the complete list of changed files.
    await unlink(join(repo, 'link'))
  }
  const plan = await host.groups.propose(origin(), request())
  await writeFile(join(repo, 'feature.txt'), 'unexpected change')
  await host.groups.control(approve(plan))
  const changed = (await host.groups.list())[0]
  expect(changed.review).toMatchObject({ required: true, changes: [{ reason: 'files', files: ['feature.txt'] }] })
  projects.pop()
  await expect(host.groups.control({ ...approve(changed), action: 'refresh' })).rejects.toThrow(/accessible/)
  expect(await host.groups.list()).toEqual([])
  expect(engines).toHaveLength(0)
})

it('rechecks a dirty checkout without dispatching or replaying an earlier confirmation', async () => {
  const { host, repo, group, engines } = await setup()
  const edit = (text: string) => writeFile(join(repo, 'feature.txt'), text)
  await edit('draft')
  const plan = await host.groups.propose(origin(), request())
  await edit('another local edit')
  await host.groups.control(approve(plan))
  const blocked = await group()
  expect(blocked).toMatchObject({ state: 'proposed', review: { required: true, changes: [{ reason: 'files' }] } })
  await expect(host.groups.control(approve(blocked))).rejects.toThrow(/changed/)
  const refresh = { ...approve(blocked), action: 'refresh' }
  await host.groups.control(refresh)
  await expect(host.groups.control(refresh)).rejects.toThrow(/changed/)
  const ready = await group()
  expect(ready.review?.required).toBe(false)
  expect(ready.steps[0].target.fingerprint).not.toBe(plan.steps[0].target.fingerprint)
  expect(ready.steps[1]).toEqual(plan.steps[1])
  expect(engines).toHaveLength(0)
  await edit('changed again')
  await host.groups.control(approve(ready))
  const again = await group()
  expect(again.review?.required).toBe(true)
  await host.groups.control({ ...approve(again), action: 'refresh' })
  expect(engines).toHaveLength(0)
  await host.groups.control(approve(await group()))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
})

it('follows live edits only for restricted analysis and still requires review on a branch change', async () => {
  const { host, repo, group, git, engines } = await setup()
  const steps = request(false).steps.map(step => ({ ...step, workspaceId: 'alpha', accessMode: 'read-only' }))
  const plan = await host.groups.propose(origin(), { title: 'Inspect', steps })
  await git(['switch', '-c', 'review'])
  await host.groups.control(approve(plan))
  const blocked = await group()
  expect(blocked.review).toMatchObject({ required: true, changes: [{ reason: 'branch' }] })
  await host.groups.control({ ...approve(blocked), action: 'refresh' })
  const ready = await group()
  expect(ready.steps.map(step => step.target.branch)).toEqual(['review', 'review'])
  expect(engines).toHaveLength(0)
  await writeFile(join(repo, 'feature.txt'), 'latest')
  await host.groups.control(approve(ready))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const current = await group()
  expect(current.steps[0].target.dirty).toBe(true)
  expect((await host.store.workDetail('alpha', current.steps[0].workId!)).work.environmentSelection?.includeChanges).not.toBe(true)
  expect(await host.workDetail('alpha', current.steps[0].workId!)).toMatchObject({ accessMode: 'read-only' })
})

it('lets the user restrict a legacy proposal without inferring permissions from its title', async () => {
  const { host, engines, group, repo } = await setup()
  const output = await host.groups.propose(origin(), request())
  await expect(host.groups.control({ ...approve(output), action: 'restrict' })).rejects.toThrow(/access/)
  const plan = await host.groups.propose(origin(), { ...request(false), title: '只读分析' })
  await writeFile(join(repo, 'feature.txt'), 'live changes')
  await host.groups.control(approve(plan))
  const stale = await group(plan.id)
  expect(stale.review?.required).toBe(true)
  await host.groups.control({ ...approve(stale), action: 'restrict' })
  const restricted = await group(plan.id)
  expect(restricted.steps.every(step => step.accessMode === 'read-only')).toBe(true)
  await expect(host.groups.control(approve(stale))).rejects.toThrow(/changed/)
  await host.groups.control({ ...approve(restricted), action: 'refresh' })
  const updated = await group(plan.id)
  expect(updated.review?.required).toBe(false)
  expect(updated.steps[0].target.dirty).toBe(true)
  expect(engines).toHaveLength(0)
})

it('keeps interrupted runs inert across restart and never replays a missing receipt', async () => {
  const { host, root, engines } = await setup()
  const plan = await host.groups.propose(origin(), request())
  await host.groups.control(approve(plan))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const disk = JSON.parse(await readFile(join(root, 'work-groups.json'), 'utf8'))
  expect(disk.groups[0].state).toBe('running')
  disk.groups[0].steps[0].state = 'dispatching'
  delete disk.groups[0].steps[0].inputId
  delete disk.groups[0].steps[0].workId
  await writeFile(join(root, 'work-groups.json'), JSON.stringify(disk))
  const next = new WorkGroups(host)
  try {
    const [pending] = await next.list()
    expect(pending.state).toBe('interrupted')
    expect(pending.steps[0].state).toBe('unknown')
    await next.control({ action: 'resume', id: pending.id, revision: pending.revision })
    expect((await next.list())[0].state).toBe('blocked')
    expect(engines).toHaveLength(1)
  } finally { await next.close() }
})

it('continues the original ID across new commits, then requires explicit reopening and preserves the full timeline', async () => {
  const { host, group, engines, repo, commit } = await setup()
  const initial = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(initial))
  await expect.poll(() => engines.filter(e => e.inputs.length).length, poll).toBe(2)
  for (const engine of engines) await done(engine)
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  const first = (await group()).steps[0]
  const ref = { workspaceId: 'alpha', workId: first.workId! }
  const detail = () => host.workDetail(ref.workspaceId, ref.workId)
  const followup = async (action: 'continue' | 'reopen') => host.groups.forHistory({ eventId: randomUUID(),
    conversationId: 'new-chat', ...ref, action, revision: (await detail()).work.revision, target: 'current', instruction: 'Add regression coverage' })
  await host.history.checkDirectContinuation(ref.workspaceId, ref.workId)
  await commit(repo, 'Newer user edit. Preserve it.')
  await expect(host.history.checkDirectContinuation(ref.workspaceId, ref.workId)).rejects.toThrow(/work_group/)
  const inspect = await host.history.inspect(ref)
  expect(inspect.original?.head).toBe(first.target.head)
  expect(inspect.current?.head).not.toBe(first.target.head)
  expect(inspect.changes).toContain('feature.txt')
  const continued = await followup('continue')
  expect(continued.parentId).toBe(initial.id)
  expect(continued.steps[0].target.head).toBe(inspect.current?.head)
  await host.groups.control(approve(continued))
  await expect.poll(() => engines[2]?.inputs.length, poll).toBe(1)
  expect(engines[2].inputs[0].text).toContain('Add regression coverage')
  expect((await group(continued.id)).steps[0].workId).toBe(ref.workId)
  expect((await group(initial.id)).state).toBe('stale')
  expect((await detail()).work.assignment?.goal).toBe(first.goal)
  expect(await readFile(join(repo, 'feature.txt'), 'utf8')).toBe('Newer user edit. Preserve it.')
  await done(engines[2])
  await expect.poll(async () => (await group(continued.id)).state, poll).toBe('completed')
  await host.controlWork({ ...ref, action: 'close', conversationId: 'root', expectedRevision: (await detail()).work.revision })
  await expect(followup('continue')).rejects.toThrow(/explicit reopening/)
  const reopen = await followup('reopen')
  await host.groups.control(approve(reopen))
  await expect.poll(() => engines[3]?.inputs.length, poll).toBe(1)
  await done(engines[3])
  await expect.poll(async () => (await group(reopen.id)).state, poll).toBe('completed')
  expect((await detail()).reports).toHaveLength(3)
  expect((await detail()).work.closedAt).toBeNull()
  expect((await host.history.inspect(ref)).checkpoints).toHaveLength(3)
  expect((await host.history.search({ workspaceId: 'alpha', status: 'open', backend: 'codex' })).total).toBe(1)
}, 45000)

it('isolates reviewed steps from sibling messages, then rejects a checkout changed while queued', async () => {
  const { host, group, engines, beta, commit } = await setup(1)
  await host.submitInput({ workspaceId: 'alpha', eventId: randomUUID(), conversationId: 'root', text: 'Unrelated chat content' })
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const current = await group()
  expect((await host.workDetail('alpha', current.steps[0].workId!)).inputs).toHaveLength(1)
  await commit(beta, 'user update')
  await done(engines[0])
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  expect((await group()).steps[1].diagnostic).toMatch(/changed|lease|identity/)
  expect(engines).toHaveLength(1)
})

it('does not accept a downstream report after the referenced file was replaced', async () => {
  const { host, group, engines, repo } = await setup()
  const draft = await host.groups.propose(origin(), request())
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  await writeFile(join(repo, 'library.tgz'), 'approved')
  await done(engines[0])
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  await writeFile(join(repo, 'library.tgz'), 'replaced')
  await done(engines[1])
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  expect((await group()).steps[1].diagnostic).toMatch(/Upstream .*changed/)
})

it('cancels the pending dependency without killing its producer or replaying the request', async () => {
  const { host, group, engines } = await setup()
  const source = origin()
  const draft = await host.groups.propose(source, request())
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const row = await group()
  await host.groups.control({ action: 'cancel', id: row.id, revision: row.revision })
  await done(engines[0])
  expect((await host.groups.propose(source, request())).state).toBe('cancelled')
  await expect(host.groups.control(approve(draft))).rejects.toThrow(/changed/)
  expect((await host.snapshot('beta')).works).toEqual([])
  expect(engines).toHaveLength(1)
})

it('binds project tools to admitted input and engine labels and prevents a second routing path', async () => {
  const { host, engines } = await setup()
  const signal = new AbortController().signal
  const text = '[[engine:codex]] Build Alpha, [[engine:claude]] update Beta'
  const turn = await createSuperAgentChatTurn({ service: host, workspaceId: 'alpha', conversationId: 'root',
    eventId: randomUUID(), text, signal })
  try {
    const ports = { localTools: [] } as unknown as ChatTurnPorts
    const context = await turn.attach(ports)
    turn.observeModelMessages([{ role: 'system', content: context }, { role: 'user', content: text }])
    const inputId = JSON.parse(context.split('\n').find(line => line.startsWith('Current host input: '))!
      .split('Current host input: ')[1]).inputId
    const run = (name: string, args: object) => ports.localTools!.find(t => t.name === name)!
      .execute({ id: randomUUID(), name, arguments: args } as never, signal)
    const plan = request(false)
    const steps = plan.steps.map((node, index) => ({ ...node, engineLabel: index + 1 }))
    expect((await run('work_group', { ...plan, steps, inputId: randomUUID() })).isError).toBe(true)
    expect((await run('work_group', { ...plan, inputId })).isError).toBe(true)
    const proposed = await run('work_group', { ...plan, inputId, steps })
    expect(proposed.isError, proposed.content).toBeFalsy()
    const group = (await host.groups.list())[0]
    expect(group.steps.map(step => step.workerBackend)).toEqual(['codex', 'claude'])
    const history = await run('work_history', { groupId: group.id })
    expect(JSON.parse(history.content).groups[0].state).toBe('proposed')
    const split = await run('work_parallel', { inputId, request: { kind: 'plan', title: 'Again', goal: text, reason: 'Double dispatch',
      nodes: ['a', 'b'].map(key => ({ key, label: key, title: key, goal: key, role: 'develop', dependencies: [] })) } })
    expect(split.isError).toBe(true)
    expect(split.content).toContain('Already proposed')
    expect((await run('work_route', { inputId, action: 'new', key: 'again', title: 'duplicate', goal: 'Duplicate' })).isError).toBe(true)
    expect(engines).toHaveLength(0)
    expect((await host.snapshot('alpha')).works).toEqual([])
  } finally { await turn.close() }
})

it('restores an applied receipt only after explicit resume without repeating the producer', async () => {
  const { host, group, engines, root } = await setup()
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines.filter(e => e.inputs.length).length, poll).toBe(2)
  for (const engine of engines) await done(engine)
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  const file = join(root, 'work-groups.json')
  const data = JSON.parse(await readFile(file, 'utf8'))
  const row = data.groups[0]
  row.state = 'running'
  row.steps[0].state = 'dispatching'
  delete row.steps[0].result
  delete row.steps[0].workId
  await writeFile(file, JSON.stringify(data))
  const next = new WorkGroups(host)
  try {
    const [pending] = await next.list()
    expect(pending.state).toBe('interrupted')
    expect(pending.steps[0].state).toBe('unknown')
    await next.control({ id: pending.id, revision: pending.revision, action: 'resume' })
    const [resumed] = await next.list()
    expect(resumed.state).toBe('completed')
    expect(resumed.steps[0].workId).toBe((await group()).steps[0].workId)
    expect(engines).toHaveLength(2)
  } finally { await next.close() }
})

it('cancels an admitted but queued member while leaving the active execution in place', async () => {
  const { host, engines, group } = await setup(1)
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const current = await group()
  await host.groups.control({ action: 'cancel', id: current.id, revision: current.revision })
  expect((await host.scheduleSnapshot('beta')).entries[0].status).toBe('cancelled')
  expect((await group()).steps[1].state).toBe('cancelled')
  expect((await host.scheduleSnapshot('alpha')).occupied).toBe(1)
  await done(engines[0])
  await expect.poll(async () => (await host.scheduleSnapshot('alpha')).occupied, poll).toBe(0)
  expect(engines).toHaveLength(1)
})

it('bounds a long handoff, retains active constraints and never exports unrelated context to another project', async () => {
  const { host, group, engines } = await setup()
  const submit = async (text: string) => (await host.submitInput({ workspaceId: 'alpha', conversationId: 'older', eventId: randomUUID(), text })).input
  const unrelated = await submit('Private unrelated conversation')
  const original = await submit('Initial condition ' + '一'.repeat(45000) + ' final condition')
  const work = await host.store.createWork('alpha', { sourceInputId: original.id, creationId: original.id, title: 'Existing target', goal: 'Maintain compatibility' })
  const record = await host.store.prepareDispatch('alpha', work.id, original.id, { goal: work.goal, constraints: ['Keep APIs'], backgroundInputIds: [unrelated.id] })
  const source = { workspaceId: 'alpha', workId: work.id, revision: record.revision }
  const first = await host.groups.forHistory({ ...source, eventId: randomUUID(), conversationId: 'followup', action: 'fix',
    instruction: 'Repair the dashboard', target: 'current' })
  const context = first.steps[0].background!
  expect(context.instruction?.excerpt).toBe(true)
  expect(context.instruction?.text).toMatch(/^Initial condition.*final condition$/s)
  expect(context.constraints).toEqual(['Keep APIs'])
  expect(JSON.stringify(context)).not.toContain('Private unrelated')
  expect((await host.readResource('alpha', original.resourceId)).text).toHaveLength(45034)
  const ref = { workspaceId: 'alpha', workId: work.id }
  expect(await host.history.materials(ref)).toMatchObject({ resources: [{ id: original.resourceId }] })
  await expect(host.history.materials(ref, unrelated.resourceId)).rejects.toThrow(/does not belong/)
  expect(await host.history.materials(ref, original.resourceId)).toMatchObject({ nextOffset: 3500 })
  expect(await host.history.materials(ref, original.resourceId, 45018)).toMatchObject({ text: ' final condition', nextOffset: null })
  const cross = { title: 'Use the result', steps: [{ key: 'fix', workspaceId: 'beta', action: 'reference',
    title: 'Adapt the desktop', goal: 'Use the Alpha design', source }] }
  await expect(host.groups.propose(origin(), { ...cross, steps: [{ ...cross.steps[0], action: 'fix' }] })).rejects.toThrow(/Only a reference/)
  const plan = await host.groups.propose(origin(), cross)
  const material = (await group(plan.id)).steps[0].background!
  expect(material.title).toBe(work.title)
  expect(material.instruction).toBeUndefined()
  expect(material.constraints).toBeUndefined()
  expect(engines).toHaveLength(0)
})

async function third(f: Awaited<ReturnType<typeof setup>>) {
  const path = join(f.root, 'gamma')
  await mkdir(path)
  await f.git(['init', '-b', 'main'], path)
  await f.git(['config', 'user.name', 'Fixture'], path)
  await f.git(['config', 'user.email', 'fixture@example.invalid'], path)
  await f.commit(path, 'third')
  f.projects.push({ id: 'gamma', path, name: 'Gamma' })
  return { key: 'docs', workspaceId: 'gamma', action: 'new', title: 'Write guidance', goal: 'Document installation' }
}

it('settles a closed producer silently and reads the legacy closed diagnostic without rewriting history', async () => {
  const { host, group, engines, root } = await setup()
  const draft = await host.groups.propose(origin(), request())
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const workId = (await group()).steps[0].workId!
  const { work } = await host.workDetail('alpha', workId)
  await host.controlWork({ workspaceId: 'alpha', workId, action: 'close', conversationId: 'root', expectedRevision: work.revision })
  await expect.poll(async () => (await group()).state, poll).toBe('cancelled')
  const closed = await group()
  expect(closed.steps.map(step => step.state)).toEqual(['cancelled', 'cancelled'])
  expect(closed.steps[0].stopReason).toBe('closed')
  expect(closed.steps[1].workId).toBeUndefined()
  expect(closed.retryable).toBeUndefined()
  expect(engines).toHaveLength(1)

  const file = join(root, 'work-groups.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  const row = saved.groups[0]
  row.state = 'blocked'
  for (const step of row.steps) step.state = 'blocked'
  delete row.steps[0].stopReason
  row.steps[0].title = 'Different step label'
  row.steps[0].diagnostic = 'Error: ' + work.title + ' · closed '
  row.steps[1].diagnostic = 'Required work did not produce a current result.'
  const other = structuredClone(row)
  other.id = randomUUID()
  other.steps[0].diagnostic = 'Error: connection · closed'
  saved.groups.push(other)
  const legacy = JSON.stringify(saved)
  await writeFile(file, legacy)
  const reopened = new WorkGroups(host)
  try {
    const rows = await reopened.list()
    const restored = rows.find(item => item.id === draft.id)!
    expect(restored.state).toBe('cancelled')
    expect(restored.steps[0].stopReason).toBe('closed')
    expect(restored.steps.every(step => !step.diagnostic)).toBe(true)
    expect(rows.find(item => item.id === other.id)?.state).toBe('blocked')
    expect(await readFile(file, 'utf8')).toBe(legacy)
  } finally { await reopened.close() }
})

it('keeps an independent failure visible when a sibling is closed', async () => {
  const { host, group, engines, repo } = await setup()
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines.filter(e => e.inputs.length).length, poll).toBe(2)
  const workId = (await group()).steps[0].workId!
  const { work } = await host.workDetail('alpha', workId)
  await host.controlWork({ workspaceId: 'alpha', workId, action: 'close', conversationId: 'root', expectedRevision: work.revision })
  await expect.poll(async () => (await group()).steps[0].stopReason, poll).toBe('closed')
  expect((await group()).state).toBe('running')
  const sibling = engines.find(engine => engine.options?.cwd !== repo)!
  await sibling.tool('report_work', { reportId: randomUUID(), kind: 'failure', summary: 'Connection closed', text: 'Unavailable' })
  sibling.end()
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  expect((await group()).steps.map(step => step.state)).toEqual(['cancelled', 'blocked'])
})

it('retries a confirmed failed step exactly once and preserves completed siblings', async () => {
  const { host, group, engines, repo } = await setup()
  const draft = await host.groups.propose(origin(), request(false))
  await host.groups.control(approve(draft))
  await expect.poll(() => engines.filter(e => e.inputs.length).length, poll).toBe(2)
  for (const engine of engines) {
    if (engine.options?.cwd !== repo) await done(engine)
    else {
      await engine.tool('report_work', { reportId: randomUUID(), kind: 'failure', summary: 'Try later', text: 'Unavailable' })
      engine.end()
    }
  }
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  const failed = await group()
  expect(failed.retryable).toBe(true)
  const failedWork = await host.workDetail('alpha', failed.steps[0].workId!)
  const retry = { ...approve(failed), action: 'retry' }
  await host.groups.control(retry)
  await expect(host.groups.control(retry)).rejects.toThrow(/changed/)
  await expect.poll(() => engines[2]?.inputs.length, poll).toBe(1)
  await done(engines[2])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  expect((await group()).steps[1].workId).toBe(failed.steps[1].workId)
  expect((await group()).steps[0].workId).not.toBe(failed.steps[0].workId)
  expect(host.groups.inputGoal('alpha', failedWork.work.sourceInputId)).toBe(failed.steps[0].goal)
  expect(engines).toHaveLength(3)
})

it('blocks dependents of an explicit failure while an independent project still finishes', async () => {
  const f = await setup()
  const { host, group, engines, repo } = f
  const graph = request(true)
  graph.steps.push(await third(f))
  const reviewer = vi.fn()
  host.groups.registerReviewer('root', reviewer)
  const draft = await host.groups.propose(origin(), graph)
  await host.groups.control(approve(draft))
  await expect.poll(() => engines.filter(e => e.inputs.length).length, poll).toBe(2)
  await writeFile(join(repo, 'library.tgz'), 'present')
  for (const engine of engines) {
    if (engine.options?.cwd !== repo) await done(engine)
    else {
      await engine.tool('report_work', { reportId: randomUUID(), kind: 'failure', summary: 'Missing required test', text: 'Could not complete' })
      engine.end()
    }
  }
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  expect((await group()).steps.map(step => step.state)).toEqual(['blocked', 'blocked', 'done'])
  expect((await group()).steps[0].diagnostic).toContain('Missing required test')
  expect((await host.snapshot('beta')).works).toHaveLength(0)
  expect(reviewer).not.toHaveBeenCalled()
  await expect(host.groups.control({ ...approve(await group()), action: 'retry' })).rejects.toThrow(/changed/)
  expect(engines).toHaveLength(2)
})

it('rechecks transitive evidence without propagating private upstream context to a third project', async () => {
  const f = await setup()
  const { host, group, engines, repo } = f
  const graph = request()
  graph.steps.push({ ...await third(f), dependencies: ['app'] })
  const draft = await host.groups.propose(origin(), graph)
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  await writeFile(join(repo, 'library.tgz'), 'frozen')
  await done(engines[0], 'Only for the direct consumer')
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  await done(engines[1], 'Public desktop result')
  await expect.poll(() => engines[2]?.inputs.length, poll).toBe(1)
  expect(engines[2].inputs[0].text).toContain('Public desktop result')
  expect(engines[2].inputs[0].text).not.toContain('Only for the direct consumer')
  await writeFile(join(repo, 'library.tgz'), 'changed')
  await done(engines[2])
  await expect.poll(async () => (await group()).state, poll).toBe('blocked')
  expect((await group()).steps.map(n => n.state)).toEqual(['stale', 'stale', 'blocked'])
})

it('does not dispatch into a revoked project between confirmation and the dependency becoming ready', async () => {
  const { host, engines, projects, repo } = await setup()
  const draft = await host.groups.propose(origin(), request())
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const removed = projects.pop()!
  await writeFile(join(repo, 'library.tgz'), 'approved')
  await done(engines[0])
  await expect.poll(async () => (await host.scheduleSnapshot('alpha')).occupied, poll).toBe(0)
  expect((await host.store.snapshot('alpha')).works[0].review).toBeUndefined()
  expect(await host.groups.list()).toEqual([])
  expect((await host.store.snapshot('beta')).works).toHaveLength(0)
  projects.push(removed)
  expect((await host.groups.list())[0].state).toBe('blocked')
  expect(engines).toHaveLength(1)
})

it('keeps an independent queued project after a scoped stop and rejects a mismatched native checkout or engine', async () => {
  const { host, engines, group, repo, beta } = await setup(1)
  const plan = request(false)
  const draft = await host.groups.propose(origin(), { ...plan, steps: plan.steps.map(s => ({ ...s, workerBackend: 'codex' })) })
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const queued = (await group(draft.id)).steps[1].workId!
  await expect(host.groups.beforeLaunch('beta', queued, repo, 'codex')).rejects.toThrow(/environment/)
  await expect(host.groups.beforeLaunch('beta', queued, beta, 'claude')).rejects.toThrow(/environment/)
  const { input } = await host.submitInput({ workspaceId: 'alpha', conversationId: 'root', eventId: randomUUID(), text: 'Stop Alpha only' })
  const stop = () => host.routeDecision('alpha', { action: 'stop-all', scope: 'workspace', inputId: input.id })
  await stop()
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  expect(engines[1].options!.cwd).toBe(beta)
  await done(engines[1])
  await expect.poll(async () => (await group(draft.id)).steps[1].state, poll).toBe('done')
  const next = await host.groups.propose(origin(), request(false))
  await stop()
  expect((await group(next.id)).state).toBe('proposed')
})

it('keeps original reports after an isolated worktree disappears and rebinds only the explicitly selected current checkout', async () => {
  const { host, group, root, engines, git, repo } = await setup()
  const path = join(root, 'retired')
  await git(['worktree', 'add', '-b', 'feature/old', path])
  const { input } = await host.submitInput({ workspaceId: 'alpha', conversationId: 'past', eventId: randomUUID(), text: 'Create the old feature' })
  await host.routeDecision('alpha', { inputId: input.id, action: 'new', key: 'original', title: 'Old work', goal: 'Original feature',
    workerBackend: 'codex', environmentSelection: { mode: 'reuse', path, branch: 'feature/old' } })
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  const reportId = await done(engines[0])
  await expect.poll(async () => (await host.scheduleSnapshot('alpha')).occupied, poll).toBe(0)
  const { works } = await host.snapshot('alpha')
  const work = works[0], ref = { workspaceId: 'alpha', workId: work.id }
  expect((await host.history.inspect(ref)).originalAvailable).toBe(true)
  await git(['worktree', 'remove', path])
  expect(await host.history.inspect(ref)).toMatchObject({ originalAvailable: false, original: { branch: 'feature/old' }, current: { branch: 'main' } })
  const action = { ...ref, conversationId: 'later', eventId: randomUUID(), revision: work.revision, action: 'continue', instruction: 'Continue on main' }
  await expect(host.groups.forHistory({ ...action, target: 'original' })).rejects.toThrow(/unavailable/)
  const draft = await host.groups.forHistory({ ...action, target: 'current' })
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  expect(engines[1].options!.cwd).toBe(repo)
  await done(engines[1])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  expect((await host.workDetail('alpha', work.id)).reports[0].id).toBe(reportId)
})

it('previews plugin-defined history actions from the current package and gates both workers on approval and delivery', async () => {
  const { host, engines, group, repo } = await setup()
  const { input } = await host.submitInput({ workspaceId: 'alpha', conversationId: 'past', eventId: randomUUID(), text: 'Original browser requirement' })
  const work = await host.store.createWork('alpha', { sourceInputId: input.id, creationId: input.id, title: '登录页面', goal: 'Make it work' })
  const ref = { workspaceId: 'alpha', workId: work.id }
  expect((await host.history.search({ query: '登陆' })).works).toMatchObject([ref])
  expect((await host.history.inspect(ref)).recipes).toBeUndefined()
  const [item] = (await host.history.inspect(ref, true)).recipes!
  expect(item).toMatchObject({ id: 'fix-and-review', label: { 'zh-CN': '修复并复核' } })
  expect(item).not.toHaveProperty('followups')
  const recipe = { id: item.id, version: item.version, language: 'zh-CN' }
  const request = { ...ref, eventId: randomUUID(), conversationId: 'now', recipe, target: 'current',
    revision: work.revision, instruction: '修复登录问题', action: item.action }
  for (const changed of [{ recipe: { ...recipe, version: '0'.repeat(64) } }, { recipe: { ...recipe, goal: 'unreviewed' } },
    { action: 'continue' }, { target: 'original' }, { workerBackend: 'claude' }, { instruction: 'x'.repeat(5001) }])
    await expect(host.groups.forHistory({ ...request, ...changed })).rejects.toThrow()
  expect(await host.groups.list()).toHaveLength(0)
  const draft = await host.groups.forHistory(request)
  expect((await host.groups.forHistory(request)).id).toBe(draft.id)
  expect(draft.steps).toMatchObject([
    { action: 'fix', workspaceId: 'alpha', key: 'followup', goal: request.instruction, source: ref },
    { action: 'new', workspaceId: 'alpha', dependencies: ['followup'], title: '复核修复结果' },
  ])
  expect(draft.steps[1].goal).toContain('请独立核对')
  expect(engines).toHaveLength(0)
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  expect(engines[0].inputs[0].text).toContain('Original browser requirement')
  expect(engines).toHaveLength(1)
  await writeFile(join(repo, 'fixed.txt'), 'fixed')
  await done(engines[0])
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  expect(engines[1].inputs[0].text).toContain('请独立核对')
  expect(engines[1].inputs[0].text).toContain(request.instruction)
  await done(engines[1], 'Verified')
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  expect(engines).toHaveLength(2)
  vi.spyOn(host.activation!, 'call').mockResolvedValue(null)
  const evidence = await host.history.inspect(ref, true)
  expect(evidence).toMatchObject({ source: ref, recipes: [], diagnostic: expect.stringContaining('history.recipes') })
  await expect(host.groups.forHistory({ ...request, eventId: randomUUID() })).rejects.toThrow(/history.recipes/)
})

it('interrupts invalid batches before any launch and lets the user resume the existing group with a healthy plugin', async () => {
  const { host, group, engines, repo } = await setup()
  const draft = await host.groups.propose(origin(), request())
  const fault = vi.spyOn(host.activation!, 'call').mockResolvedValue({
    version: 1, operation: 'group.advance', result: { ready: [1], blocked: [] },
  })
  await host.groups.control(approve(draft))
  const stopped = await group()
  expect(stopped.state).toBe('interrupted')
  expect(stopped.steps[1].diagnostic).toContain('Invalid SuperAgent group decision')
  expect(engines).toHaveLength(0)
  fault.mockRestore()
  await host.groups.control({ ...approve(stopped), action: 'resume' })
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  await writeFile(join(repo, 'library.tgz'), 'current')
  await done(engines[0])
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  await done(engines[1])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  expect(engines).toHaveLength(2)
})

it('returns to a changed checkout through a transitive dependency without adding a second evidence recipient', async () => {
  const { host, group, engines, repo } = await setup()
  const graph = request()
  graph.steps.push({ key: 'verify', workspaceId: 'alpha', title: 'Review', goal: 'Check compatibility',
    action: 'new', dependencies: ['app'], outputs: [] })
  const draft = await host.groups.propose(origin(), graph)
  expect(draft.steps[2].dependencies).toEqual(['app'])
  await host.groups.control(approve(draft))
  await expect.poll(() => engines[0]?.inputs.length, poll).toBe(1)
  await writeFile(join(repo, 'library.tgz'), 'built')
  await done(engines[0], 'Private report for the direct consumer')
  await expect.poll(() => engines[1]?.inputs.length, poll).toBe(1)
  await done(engines[1], 'Current application')
  await expect.poll(() => engines[2]?.inputs.length, poll).toBe(1)
  expect(engines[2].options?.cwd).toBe(repo)
  expect(engines[2].inputs[0].text).toContain('Current application')
  expect(engines[2].inputs[0].text).not.toContain('Private report')
  await done(engines[2])
  await expect.poll(async () => (await group()).state, poll).toBe('completed')
  await host.groups.control({ ...approve(await group()), action: 'verify' })
})
