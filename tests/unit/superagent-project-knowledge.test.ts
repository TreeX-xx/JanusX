// weave:agent-superagent-project-knowledge
import { randomUUID } from 'node:crypto'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, expect, it, vi } from 'vitest'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { serializeWorkerReport } from '@janus-agent/janus-agent/superagent/contracts/worker-report'
import { blueprintBrief } from '../../plugins/blueprint/src/main/brief'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { ProjectWorkflowKnowledge } from '../../src/main/janus/superagent/project-workflow-knowledge'
import type { KnowledgeTurn } from '../../src/main/janus/superagent/project-knowledge-tools'
import { WeaveWorkbench } from '../../src/main/plugins/weave-workbench'
import { configureBlueprintViews } from '../../src/main/plugins/workflow-chat'
import { workflowReadTools } from '../../src/main/plugins/session-mcp'
import { submission, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => {
  configureBlueprintViews(() => undefined)
  for (const close of cleanup.splice(0).reverse()) await close()
})

async function fixture() {
  const f = await superAgentFixture()
  const root = join(f.root, 'project'), script = join(f.root, 'weave.cjs')
  const life = new AbortController(), signal = life.signal
  const scope = workspace.workspaceId
  const policy = { enabled: true, granted: true, path: root }
  const resolve = async (id: string) => id === scope ? policy.path : undefined
  const service = new DesktopSuperAgentService(f.store, resolve)
  cleanup.push(async () => { life.abort(); await service.close(); await f.dispose() })
  await cp('docs/examples/weave/project', root, { recursive: true })
  await writeFile(script, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
  const launch = { command: process.execPath, args: [script], env: {} }
  const mcp = vi.fn(async (id: string) => policy.granted && id === scope ? launch : undefined)
  const source = new ProjectWorkflowKnowledge(resolve, async () => policy.enabled, mcp)
  const confirm = vi.fn(async (_preview: Parameters<NonNullable<KnowledgeTurn['confirm']>>[0]) => true)
  const open = async (options: Partial<KnowledgeTurn> = {}) => {
    const connection = await source.open(scope, signal, {
      ports: {} as ChatTurnPorts, service, scenario: false, mode: async () => 'per-action', confirm, ...options,
    })
    if (!connection) throw Error('Missing fixture connection')
    cleanup.push(connection.close)
    const call = async (name: string, args: Record<string, unknown>) =>
      connection.tools.find(t => t.name === name)!.execute({ id: randomUUID(), name, arguments: args }, signal)
    const get = async (ref: string) => JSON.parse((await call('weave_get', { ref })).content)
    return { call, get, names: connection.tools.map(t => t.name).sort(), instructions: connection.instructions }
  }
  const bridge = new WeaveWorkbench()
  const connect = vi.fn((id: string, path: string) => id === scope && path === root ? async (command: Parameters<WeaveWorkbench['call']>[1]) => {
    const payload = await bridge.call({ owner: 'blueprint', root, project: scope, lifetime: signal, launch }, command)
    return { revision: 0, result: blueprintBrief(payload) }
  } : undefined)
  const report = async (status: 'passed' | 'failed' | 'not_run') => {
    const { store } = f, reportId = randomUUID(), summary = 'Device checks'
    const { input } = await store.receiveInput({ ...workspace, workspacePath: root }, submission())
    const work = await store.createWork(scope, { creationId: randomUUID(), sourceInputId: input.id, title: 'Reconnect', goal: 'Verify' })
    await store.prepareDispatch(scope, work.id, input.id, { goal: 'Verify', constraints: [], backgroundInputIds: [],
      outcome: { target: 'Verify', acceptance: ['Revoked'], assumptions: [], maxRepairRounds: 0 } })
    const execution = await store.recordExecution(scope, { workId: work.id, expectedRevision: (await store.workDetail(scope, work.id)).work.revision,
      executionId: randomUUID(), instanceId: randomUUID(), cwd: root, providerSessionId: 'native', nativeTurnId: randomUUID() })
    const delivery = await store.routeInput(scope, input.id, work.id)
    await store.updateDelivery(scope, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
    const kind = status === 'failed' ? 'failure' : 'ready'
    const text = serializeWorkerReport({ reportId, kind, summary, report: {
      checks: [{ method: 'Test revoked device', status, result: 'Pairing test ' + status, evidence: ['device.log'] }],
      completed: [], questions: [], limitations: status === 'passed' ? [] : ['Pairing'], artifacts: [], details: '',
    } })
    await store.recordReport(scope, { executionId: execution.id, assignmentRevision: 1, reportId, kind, summary, text })
    return { workId: work.id, reportId, checkIndex: 0 }
  }
  return { open, source, policy, signal, scope, mcp, connect, confirm, report, root, store: f.store }
}

it('uses only installed, authorized capabilities and discards late replies after revocation or a checkout switch', async () => {
  const f = await fixture()
  f.policy.enabled = false
  expect(await f.source.open(f.scope, f.signal)).toBeUndefined()
  expect(f.mcp).not.toHaveBeenCalled()
  f.policy.enabled = true
  expect(await f.source.open('other', f.signal)).toBeUndefined()
  expect((await f.open({ confirm: undefined })).names).toEqual([...workflowReadTools].sort())
  configureBlueprintViews(() => { throw Error('Blueprint disabled') })
  const fallback = await f.open()
  expect(fallback.names).not.toContain('blueprint_brief')
  expect((await fallback.get('reconnect#revoked')).text).toContain('重新配对')
  configureBlueprintViews(() => async () => {
    f.policy.granted = false
    return { revision: 0, result: 'stale-content' }
  })
  const session = await f.open()
  expect(session.names).toEqual([...workflowReadTools, 'blueprint_brief', 'weave_record'].sort())
  const stale = await session.call('blueprint_brief', { question: 'reconnect' })
  expect(stale.isError).toBe(true)
  expect(stale.content).not.toContain('stale-content')
  f.policy.granted = true
  f.policy.path = join(f.root, 'src')
  expect((await session.call('weave_list', {})).isError).toBe(true)
  expect((await session.call('blueprint_brief', { question: 'other' })).isError).toBe(true)
})

it('shares progress and executed checks with the Blueprint Plus brief through the same Weave sources', async () => {
  const f = await fixture()
  configureBlueprintViews(f.connect)
  const { get, call } = await f.open()
  const ref = 'reconnect#revoked'
  const brief = async () => JSON.parse((await call('blueprint_brief', { question: '弱网自动重连', ref })).content).result
  const first = await brief()
  expect(first.review).toContain(ref)
  expect(first.confirmed[0].inputs).toContain('src/reconnect.js')
  expect(first.decisions).toContain('device-auth')
  expect((await call('blueprint_brief', { ref, question: 'other', root: f.root })).isError).toBe(true)
  const progress = { stage: 'active', summary: 'Checking device access' }
  const version = (await get('reconnect#work/progress')).hash
  const update = await call('weave_record', { ref: 'reconnect', version, progress })
  expect(update.isError, update.content).not.toBe(true)
  expect((await brief()).confirmed[0].progress).toMatchObject(progress)
  for (const status of ['not_run', 'failed', 'passed'] as const) {
    const evidence = await f.report(status)
    const version = (await get(ref)).basis
    const result = await call('weave_record', { ref, version, evidence })
    if (status === 'not_run') {
      expect(result.isError).toBe(true)
      expect(f.confirm).toHaveBeenCalledTimes(1)
      continue
    }
    expect(result.isError, result.content).not.toBe(true)
    expect(f.confirm.mock.calls.at(-1)?.[0].detail).toContain('device.log')
    const current = await get(ref)
    expect(current.status).toBe(status === 'failed' ? 'fail' : 'pass')
    expect(current.text).toContain(evidence.reportId)
  }
  const last = await brief()
  expect(last.revision).not.toBe(first.revision)
  expect(last.review).not.toContain(ref)
  expect(f.confirm).toHaveBeenCalledTimes(3)
})

it('rechecks both the tested inputs and the latest Worker delivery after confirmation', async () => {
  const f = await fixture()
  const { get, call } = await f.open()
  const ref = 'reconnect#revoked'
  const original = await get(ref)
  const evidence = await f.report('passed')
  const args = { ref, version: original.basis, evidence }
  f.confirm.mockImplementationOnce(async () => {
    const { work } = await f.store.workDetail(f.scope, evidence.workId)
    await f.store.recordReport(f.scope, { executionId: work.latestExecutionId!, assignmentRevision: 1,
      reportId: randomUUID(), kind: 'failure', summary: 'Superseded', text: 'A more recent result' })
    return true
  })
  expect((await call('weave_record', args)).content).toContain('latest delivery')
  f.confirm.mockImplementationOnce(async () => {
    await writeFile(join(f.root, 'src/reconnect.js'), '// changed while waiting')
    return true
  })
  const changed = await call('weave_record', { ...args, evidence: await f.report('passed') })
  expect(changed.content).toContain('inputs changed')
  expect(f.confirm).toHaveBeenCalledTimes(2)
  expect((await get(ref)).hash).toBe(original.hash)
})

it('never accepts raw writes or commits a declined, stale, read-only or revoked change', async () => {
  const f = await fixture()
  const { get, call } = await f.open()
  const version = (await get('reconnect#work/progress')).hash
  const args = { ref: 'reconnect', version, progress: { summary: 'Repaired', stage: 'done' } }
  for (const invalid of [{ ...args, path: 'other' }, { ...args, version: '0'.repeat(64) }, { ...args, ref: 'reconnect#resume' }]) {
    expect((await call('weave_record', invalid)).isError).toBe(true)
  }
  const read = await f.open({ mode: async () => 'plan' })
  expect((await read.call('weave_record', args)).isError).toBe(true)
  expect(f.confirm).not.toHaveBeenCalled()
  f.confirm.mockResolvedValueOnce(false)
  expect((await call('weave_record', args)).content).toContain('Cancelled')
  expect((await get('reconnect#work/progress')).hash).toBe(version)
  f.confirm.mockImplementationOnce(async () => { f.policy.enabled = false; return true })
  expect((await call('weave_record', args)).isError).toBe(true)
  f.policy.enabled = true
  expect((await get('reconnect#work/progress')).hash).toBe(version)
})
