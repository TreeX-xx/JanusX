import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { truncateModelText } from '@janus-agent/agent-core'
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { ContextReadEvidence } from '@janus-agent/janus-agent/superagent/context-reader'
import { attachOnDemandTools } from '../../src/main/llm/on-demand-tools'
import { createCoordinator } from '../../plugins/superagent/src/coordinator'
import { createSuperAgentChatTurn } from '../../src/main/janus/superagent/desktop-chat-turn'
import { DesktopSuperAgentService } from '../../src/main/janus/superagent/desktop-service'
import { WorkerSettingsStore } from '../../src/main/janus/superagent/worker-settings'
import { SuperAgentWorkers } from '../../src/main/janus/superagent/workers'
import type { SuperAgentWorkflowPlan } from '../../src/shared/superagent-workflow'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import { ManagedEngineFixture } from '../helpers/superagent-managed-fixture'
import { createWork, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close() })

it('bounds the initial coordinator directory while keeping every older item searchable and pageable', async () => {
  const f = await superAgentFixture()
  cleanups.push(f.dispose)
  const service = new DesktopSuperAgentService(f.store, async () => workspace.workspacePath)
  cleanups.push(() => service.close())
  const id = workspace.workspaceId
  for (let i = 0; i < 25; i++) await createWork(f.store, 'Scope item ' + i)
  const front = await service.listWorks(id, '', 0, 25)
  expect(front).toMatchObject({ total: 25, truncated: true, nextOffset: 20, end: 20 })
  expect(front.works).toHaveLength(20)
  const rest = await service.listWorks(id, '', front.nextOffset!)
  expect(rest.works).toHaveLength(5)
  expect(new Set([...front.works, ...rest.works].map(row => row.id)).size).toBe(25)
  expect((await service.listWorks(id, rest.works[0].id)).works).toEqual([rest.works[0]])
  expect((await service.listWorks(id, 'Scope item', 0, 25)).works).toHaveLength(25)
})

async function fixture() {
  const f = await environmentFixture()
  cleanups.push(f.dispose)
  const scope = f.workspace.workspaceId, entry = join(f.root, 'worker-mcp.js')
  await writeFile(entry, '')
  const workers = new SuperAgentWorkers(f.store, f.service, f.root,
    async () => ({ command: 'fixture', env: {}, mcpCommand: process.execPath, mcpEntry: entry }),
    (_id, publish) => new ManagedEngineFixture(publish), 60_000, () => 1000)
  const service = new DesktopSuperAgentService(f.store, async () => f.repo, f.service, workers)
  cleanups.push(() => service.close())
  const policy = service.workerPolicy = new WorkerSettingsStore(f.root)
  const check = service.requireBackend = vi.fn(async () => {})
  const { input } = await service.submitInput({ workspaceId: scope, conversationId: 'topic', eventId: randomUUID(), text: 'Prepare a release' })
  const plan: SuperAgentWorkflowPlan = {
    inputId: input.id, key: 'release', title: 'Release', goal: 'Prepare a release',
    environmentSelection: { mode: 'reuse', path: f.repo, branch: 'main', includeChanges: true },
    nodes: ['hero', 'speed', 'a11y', 'widths', 'verify', 'release'].map((key, i) => ({
      key, title: key, goal: 'Implement ' + key, label: key, role: i < 2 ? 'develop' : i === 4 ? 'test' : 'other',
      workerBackend: i % 2 ? 'claude' : undefined,
      dependencies: i < 2 ? [] : i < 4 ? ['hero'] : i === 4 ? ['speed', 'a11y', 'widths'] : ['verify'],
    })),
  }
  return { service, scope, policy, check, plan }
}

it('preflights six nodes against one policy and two backends without losing user-selected roles', async () => {
  const { service, scope, policy, check, plan } = await fixture()
  const read = vi.spyOn(policy, 'policy')
  const flow = await service.createWorkflow(scope, plan)
  expect(flow.diagnostic).toBeUndefined()
  expect(read).toHaveBeenCalledTimes(1)
  expect(check.mock.calls).toEqual([['codex'], ['claude']])
  expect(flow.nodes.map(node => node.workerBackend)).toEqual(['codex', 'claude', 'codex', 'claude', 'codex', 'claude'])
  expect(flow.nodes.map(node => node.dependencies)).toEqual(plan.nodes.map(node => node.dependencies))
  expect(new Set(flow.nodes.map(node => node.workId)).size).toBe(6)
}, 20_000)

it('rejects disabled and cancelled plans before work is created', async () => {
  const { service, scope, policy, check, plan } = await fixture()
  await policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex'] })
  await expect(service.createWorkflow(scope, plan)).rejects.toThrow('Worker backend disabled: claude')
  expect(check).not.toHaveBeenCalled()
  await policy.updatePolicy({ defaultBackend: 'codex', enabled: ['codex', 'claude'] })
  const controller = new AbortController()
  check.mockImplementationOnce(async () => { controller.abort(new Error('cancel plan')) })
  await expect(service.createWorkflow(scope, plan, controller.signal)).rejects.toThrow('cancel plan')
  expect((await service.listWorks(scope)).total).toBe(0)
  expect((await service.workflowSnapshot(scope)).workflows).toEqual([])
})

it.each([10000, 2300])('pages originals and revisions before the loop can cut JSON or evidence at %i tokens', async limit => {
  const f = await superAgentFixture()
  cleanups.push(f.dispose)
  const service = new DesktopSuperAgentService(f.store, async () => workspace.workspacePath)
  cleanups.push(() => service.close())
  const controller = new AbortController(), coordinator = createCoordinator()
  service.activation = { signal: controller.signal, active: true,
    call: (method, value, signal) => coordinator.call(method, value, signal ?? controller.signal) }
  const source = '保留窄屏主峰 🏔️\n'.repeat(2750) + 'original-tail'
  const id = workspace.workspaceId
  const { input } = await f.store.receiveInput(workspace, { workspaceId: id, conversationId: 'origin', eventId: randomUUID(), text: source })
  const work = await f.store.createWork(id, { creationId: randomUUID(), sourceInputId: input.id, title: 'Alpine', goal: 'Align headline' })
  const turn = await createSuperAgentChatTurn({ service, workspaceId: id, conversationId: 'follow-up', eventId: randomUUID(),
    text: 'Continue Alpine', signal: controller.signal, ...(limit < 10000 ? {getToolRoom: () => limit} : {}) })
  cleanups.push(async () => { await turn.close() })
  turn.configure({ contextWindow: 128_000, maxOutputTokens: 4_096 })
  const ports = { localTools: [] } as unknown as ChatTurnPorts
  const messages = [{ role: 'system', content: await turn.attach(ports) }]
  const visible = new ContextReadEvidence(service.context.evidenceKey)
  const call = async (name: string, args: unknown) => {
    turn.observeModelMessages(messages)
    const tool = ports.localTools!.find(row => row.name === name)!
    const result = await tool.execute({ id: randomUUID(), name, arguments: args } as never, controller.signal)
    expect(result.isError).toBeFalsy()
    expect(truncateModelText(result.content, 'Narrow the range', limit)).toBe(result.content)
    messages.push({ role: 'tool', content: result.content })
    visible.observe(messages)
    return JSON.parse(result.content)
  }
  let page = await call('work_read_resource', { resourceId: input.resourceId })
  expect(page.truncated).toBe(true)
  let body = page.text
  while (page.continuation) {
    const end = page.end
    page = await call('work_read_resource', page.continuation)
    expect(page.offset).toBe(end)
    expect(page.end).toBeGreaterThan(end)
    body += page.text
  }
  expect(body).toBe(source)
  expect(visible.unread(page)).toBeFalsy()
  const card = await call('work_read', { workId: work.id })
  expect(card.work.revision).toBe(work.revision)
  expect(visible.card(work.id)).toBeDefined()
  expect(card.inputs[0].original.continuation.offset).toBeGreaterThan(0)
})

it('offers work_plan immediately for parallel work and explicit engine handoffs, keeping ordinary chat light', () => {
  const schemas = (text: string, allowed = true) => {
    const ports = { localTools: [], streamTextFn: vi.fn() } as unknown as ChatTurnPorts
    attachOnDemandTools(ports, text)
    const offered = { work_route: {}, workflow_save: {}, tool_search: {}, ...(allowed ? { work_plan: {} } : {}) }
    return Object.keys(ports.selectModelTools!(offered as never)).sort()
  }
  for (const text of ['两项并行修改，最后一起验收', '修复后安排另一个 Worker 验收', '分给两个 Worker 做', '请拆分任务，最后验收', '请拆分为两个子任务',
    '前端让 Claude 负责，后端交给 Codex', '[[engine:codex]] 负责首页，[[engine:claude]] 负责窄屏', 'Run those in parallel']) {
    expect(schemas(text)).toEqual(['tool_search','work_plan','work_route'])
  }
  for (const text of ['什么是首图预加载', '帮我适配首页的手机和平板布局，优化首图加载，同时进行回归测试。',
    '先开发首页再测试', '不要安排另一个 Worker 验收', '请只用一个 Worker 并行检查各尺寸', '不要拆分任务，修好再验收', '修复并发请求的错误',
    '优化多 Worker 卡片的布局', '统一 Claude 和 Codex 图标颜色']) {
    expect(schemas(text)).toEqual(['tool_search','work_route'])
  }
  expect(schemas('并行处理', false)).toEqual(['tool_search','work_route'])
})
