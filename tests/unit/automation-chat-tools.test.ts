import { beforeEach, expect, it, vi } from 'vitest'
import { runChatTurn, type ChatTurnPorts } from '@janus-agent/janus-agent'
import { dailyReviewTemplate, type AutomationDefinition } from '../../src/shared/automations'
import { attachReviewChatTools } from '../../src/main/automations/review-chat-tools'
import { attachAutomationTools } from '../../src/main/automations/chat-tools'
import { automationNotification } from '../../src/renderer/src/components/janus/islandNotifications'

const host = vi.hoisted(() => ({ list: vi.fn(), input: vi.fn(), preview: vi.fn(), run: vi.fn(), history: vi.fn() }))
vi.mock('../../src/main/automations/host', () => ({ automationService: async () => host }))
beforeEach(() => { vi.clearAllMocks(); host.list.mockReturnValue([]) })
function attach() {
  const ports = { tools: { registry: { list: () => [] }, executeFunctionCall: vi.fn() } } as unknown as ChatTurnPorts
  const onDraft = vi.fn(), controller = new AbortController()
  attachAutomationTools(ports, { workspaceId: 'project', providerId: 'provider', modelId: 'model', sessionIds: ['session'], signal: controller.signal, onDraft })
  const invoke = (name: string, input: object = {}, sessionId = 'session') => ports.tools.executeFunctionCall({ sessionId, call: { toolName: `automation.${name}`, input } }, 'caller')
  return { ports, onDraft, invoke, controller }
}
it('proposes a validated disabled draft, never silently saving or scheduling it', async () => {
  const { onDraft, invoke } = attach()
  expect((await invoke('propose', { input: { name: 'Daily review', enabled: true } })).status).toBe('completed')
  expect(onDraft.mock.calls[0][0].input).toMatchObject({ enabled: false, workspaceId: 'project', providerId: 'provider', modelId: 'model' })
  expect(host.run).not.toHaveBeenCalled(); expect(host.preview).not.toHaveBeenCalled()
})
it('refuses an unavailable workspace session and invalid task bindings', async () => {
  const { invoke, onDraft } = attach()
  expect((await invoke('propose', {}, 'other')).status).toBe('failed')
  expect((await invoke('propose', { input: { tasks: [{ id: 'shell', kind: 'command', command: 'rm' }] } })).status).toBe('failed')
  expect(onDraft).not.toHaveBeenCalled()
})
it('requires the exact saved revision when staging edits and never broadens run authorization', async () => {
  const card: AutomationDefinition = { ...dailyReviewTemplate('project'), providerId: 'p', modelId: 'm', id: 'card', revision: 2, root: '/fixture', createdAt: '', nextRunAt: null }
  host.list.mockReturnValue([card]); host.input.mockReturnValue({ ...dailyReviewTemplate('project'), providerId: 'p', modelId: 'm' })
  const { invoke, onDraft } = attach()
  expect((await invoke('update', { id: 'card', revision: 1, input: { name: 'Changed' } })).status).toBe('failed')
  expect((await invoke('run', { id: 'card' })).status).toBe('failed'); expect(host.run).not.toHaveBeenCalled()
  expect((await invoke('update', { id: 'card', revision: 2, input: { enabled: true } })).status).toBe('completed')
  expect(onDraft.mock.calls[0][0]).toMatchObject({ id: 'card', revision: 2, input: { enabled: true } })
})
it('routes approved saved runs with an idempotency key and publishes only a result action', async () => {
  host.list.mockReturnValue([{ id: 'card', enabled: true }]); const { invoke } = attach()
  expect((await invoke('run', { id: 'card' })).status).toBe('completed'); expect(host.run).toHaveBeenCalledWith('card', expect.any(String))
  const notice = automationNotification({ id: 'run', state: 'needs_attention', snapshot: { ...dailyReviewTemplate('project'), name: 'Review' }, finishedAt: '2026-11-02T00:00:00Z', reason: 'baseline_conflict' } as never)
  expect(notice).toMatchObject({ id: 'automation:run', kind: 'automation', severity: 'attention', actions: [{ id: 'open-automation', primary: true }] })
})

it('configures all targets in a single review draft from global chat and refuses stale edits or writes', async () => {
  const ports = {} as ChatTurnPorts, onDraft = vi.fn()
  const signal = new AbortController().signal
  const projects = [{ id: 'a', name: 'One' }, { id: 'b', name: 'Two' }]
  attachReviewChatTools(ports, { projects: async () => projects, signal, providerId: 'p', modelId: 'm', onDraft })
  const invoke = (args: object) => ports.localTools![0].execute({ id: 'c', name: 'automation_review', arguments: args }, signal)
  expect(JSON.parse((await invoke({ action: 'projects' })).content).projects).toEqual(projects)
  const targets = [{ workspaceId: 'a', branch: 'dev', baseline: 'a'.repeat(40) }, { workspaceId: 'b', branch: 'main' }]
  const args = { targets, name: 'Shared', schedule: 'weekly', weekday: 2, timezone: 'America/Los_Angeles', time: '10:30', enabled: true,
    executor: 'agent.cli', prompt: 'Check regressions' }
  host.preview.mockResolvedValue({ targets: targets.map(() => ({ head: 'h', base: 'b', files: ['file'] })) })
  expect(JSON.parse((await invoke({ ...args, action: 'preview' })).content).targets).toHaveLength(2)
  expect(onDraft).not.toHaveBeenCalled()
  expect(JSON.parse((await invoke({ ...args, action: 'propose' })).content).saved).toBe(false)
  const draft = onDraft.mock.calls[0][0]
  expect(draft.input).toMatchObject({ workspaceId: 'a', branch: 'dev', enabled: false, schedule: 'weekly', time: '10:30', additionalTargets: [targets[1]] })
  expect(draft.baselines).toEqual(['a'.repeat(40), ''])
  expect(draft.input.tasks[1]).toMatchObject({ kind: 'agent.cli', prompt: 'Check regressions' })
  expect(draft.input).not.toHaveProperty('baseline')
  host.list.mockReturnValue([{ ...draft.input, id: 'task', revision: 3 }])
  host.input.mockReturnValue(draft.input)
  for (const action of ['save', 'enable', 'run', 'delete']) expect((await invoke({ action })).isError).toBe(true)
  expect((await invoke({ action: 'propose', id: 'task', revision: 2 })).isError).toBe(true)
  expect(onDraft).toHaveBeenCalledTimes(1)
  await invoke({ action: 'propose', id: 'task', revision: 3, prompt: 'Check tests' })
  expect(onDraft.mock.calls[1][0].input.additionalTargets).toEqual([targets[1]])
  expect(host.run).not.toHaveBeenCalled()
})

it('also supports replacing the entire target list through the project automation API', async () => {
  const { invoke, onDraft } = attach()
  const targets = [{ workspaceId: 'one', branch: 'main' }, { workspaceId: 'two', branch: 'main' }]
  expect((await invoke('propose', { input: { targets, prompt: 'Review changes' } })).status).toBe('completed')
  expect(onDraft.mock.calls[0][0].input).toMatchObject({ workspaceId: 'one', additionalTargets: [targets[1]] })
})

it.each(['ordinary', 'superagent'] as const)('offers multi-target drafts to %s with no attached project', async agentMode => {
  let round = 0
  const onDraft = vi.fn()
  const ports: ChatTurnPorts = {
    model: { resolve: async () => ({ model: {}, modelId: 'fixture' }), getMaxTurns: () => 4 },
    sessions: { getSession: () => null },
    tools: { registry: { list: () => [] }, executeFunctionCall: async () => { throw new Error('Unexpected workspace call') } },
    streamTextFn: async options => {
      expect(Object.keys(options.tools as object)).toContain('automation_review')
      if (round++ === 0) return { textStream: (async function* () {})(), fullStream: (async function* () {
        yield { type: 'tool-call', toolCallId: 'review', toolName: 'automation_review', args: { action: 'propose', name: 'Two repos',
          targets: [{ workspaceId: 'first', branch: 'main' }, { workspaceId: 'second', branch: 'dev' }] } }
        yield { type: 'finish', finishReason: 'tool-calls' }
      })() }
      expect(JSON.stringify(options.messages)).toContain('saved')
      return { textStream: (async function* () { yield 'Review draft ready' })() }
    },
  }
  attachReviewChatTools(ports, { onDraft, signal: new AbortController().signal, projects: async () => [], providerId: 'fixture', modelId: 'model' })
  const result = await runChatTurn({ requestId: 'review', providerId: 'fixture', sourceTag: 'janus-chat', agentMode,
    messages: [{ role: 'user', content: '#自动化 每晚审查两个项目' }] }, ports)
  expect(result.toolTraces.map(trace => trace.toolName)).toEqual(['automation_review'])
  expect(onDraft).toHaveBeenCalledOnce()
  expect(onDraft.mock.calls[0][0].input).toMatchObject({ enabled: false, workspaceId: 'first', additionalTargets: [{ workspaceId: 'second', branch: 'dev' }] })
  expect(host.run).not.toHaveBeenCalled()
})

it('stages a mixed folder and Git review without requiring a branch for the folder or accepting arbitrary paths', async () => {
  const ports = {} as ChatTurnPorts, signal = new AbortController().signal, onDraft = vi.fn()
  attachReviewChatTools(ports, { onDraft, signal, projects: async () => [], providerId: 'fixture', modelId: 'model' })
  const invoke = (targets: object[]) => ports.localTools![0].execute({ id: 'c', name: 'automation_review', arguments: {
    action: 'propose', targets, prompt: 'Summarize changes', schedule: 'daily', time: '18:30', enabled: true,
  } }, signal)
  const folder = { workspaceId: 'plain', source: 'folder' }
  const branch = { workspaceId: 'git', branch: 'dev' }
  for (const invalid of [{ ...folder, path: '/tmp' }, { ...folder, branch: 'main' }, { ...folder, baseline: 'f'.repeat(40) }]) {
    expect((await invoke([invalid])).isError).toBe(true)
  }
  expect(onDraft).not.toHaveBeenCalled()
  expect((await invoke([folder, branch])).isError).toBeFalsy()
  expect(onDraft.mock.calls[0][0].input).toMatchObject({ ...folder, branch: '', enabled: false, time: '18:30', additionalTargets: [branch] })
  const old = attach()
  expect((await old.invoke('propose', { input: { targets: [branch, folder] } })).status).toBe('completed')
  expect(old.onDraft.mock.calls[0][0].input.additionalTargets[0]).toMatchObject({ ...folder, branch: '' })
  expect(host.run).not.toHaveBeenCalled()
})
