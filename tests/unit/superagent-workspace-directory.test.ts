import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { routeWorkspace, workspaceDirectoryTool } from '../../src/main/janus/superagent/workspace-directory'
import { SuperAgentService } from '../../src/main/janus/superagent/service'
import { createWork, superAgentFixture, workspace } from '../helpers/superagent-fixture'

const generate = vi.hoisted(() => vi.fn())
vi.mock('../../src/main/llm/ai-runtime', () => ({ generateText: generate }))
vi.mock('../../src/main/llm/LlmService', () => ({ llmService: { getLanguageModel: async () => 'fixture-model' } }))
const projects = [
  { id: 'a', name: 'Alpha', path: '/alpha' },
  { id: 'b', name: 'Beta', path: '/beta' },
]
const request = { text: 'Fix Beta', focusedId: 'a', recent: [], providerId: 'fixture', modelId: 'fixture' }
afterEach(() => vi.clearAllMocks())

describe('SuperAgent workspace directory', () => {
  it('accepts a joint answer only inside the revalidated project and eligible topic set', async () => {
    const topics = ['a', 'b', 'revoked'].map(workspaceId => ({
      workspaceId, id: workspaceId + '-id', title: '[report] ' + workspaceId, messages: [],
    }))
    for (const targetId of ['b-id', 'a-id', 'unknown']) {
      const topic = { kind: 'report', targetId }
      generate.mockResolvedValueOnce({ text: JSON.stringify({ kind: 'workspace', workspaceId: 'b', topic }) })
      const result = await routeWorkspace({ ...request, topics }, async () => projects)
      expect(result).toEqual({ kind: 'workspace', workspaceId: 'b', ...(targetId === 'b-id' ? { topic } : {}) })
    }
    expect(JSON.parse(generate.mock.calls[0][0].prompt).topics).toEqual(topics.slice(0, 2))
  })

  it('only infers a unique analysis project, regardless of focus, and rechecks revocation', async () => {
    const f = await superAgentFixture()
    try {
      const catalog = projects.map(p => ({ ...p, path: join(f.root, p.name) }))
      const directory = vi.fn(async () => catalog)
      generate.mockResolvedValue({ text: '{"kind":"analysis"}' })
      const analyze = () => routeWorkspace({ ...request, text: '分析SuperAgent关于codex的推理强度' }, directory)
      expect(await analyze()).toEqual({ kind: 'clarify' })
      await mkdir(join(catalog[1].path, 'plugins', 'superagent'), { recursive: true })
      expect(await analyze()).toEqual({ kind: 'workspace', workspaceId: 'b' })
      directory.mockResolvedValueOnce(catalog).mockResolvedValueOnce(catalog.slice(0, 1))
      expect(await analyze()).toEqual({ kind: 'clarify' })
      await mkdir(join(catalog[0].path, 'plugins', 'superagent'), { recursive: true })
      expect(await analyze()).toEqual({ kind: 'clarify' })
    } finally { await f.dispose() }
  })
  it('does not accept a sidebar guess when the user names another project', async () => {
    const directory = async () => [{ ...projects[0], name: 'AICAM' }, { ...projects[1], name: 'JanusX' }]
    const analyze = () => routeWorkspace({ ...request, text: '我想要优化JanusX 拖动的交互效果' }, directory)
    generate.mockResolvedValueOnce({ text: '{"kind":"workspace","workspaceId":"a"}' })
    expect(await analyze()).toEqual({ kind: 'clarify' })
    generate.mockResolvedValueOnce({ text: '{"kind":"workspace","workspaceId":"b"}' })
    expect(await analyze()).toEqual({ kind: 'workspace', workspaceId: 'b' })
    expect(JSON.parse(generate.mock.calls[0][0].prompt)).not.toHaveProperty('focusedId')
    generate.mockResolvedValue({ text: '{"kind":"focused"}' })
    expect(await routeWorkspace({ ...request, text: '分析当前项目' }, directory)).toEqual({ kind: 'workspace', workspaceId: 'a' })
    expect(await routeWorkspace({ ...request, focusedId: null, text: '分析当前项目' }, directory)).toEqual({ kind: 'clarify' })
  })

  it('keeps targets intact and asks for a scope if the auxiliary request cannot fit', async () => {
    const result = await routeWorkspace({ ...request, text: '调研'.repeat(10000) }, async () => projects)
    expect(result).toEqual({kind:'clarify'})
    expect(generate).not.toHaveBeenCalled()
  })
  it('routes a multi-project change to global planning only after checking all distinct project identities', async () => {
    const directory = vi.fn(async () => projects)
    const plan = (ids: string[]) => generate.mockResolvedValueOnce({ text: JSON.stringify({ kind: 'projects', workspaceIds: ids }) })
    plan(['a', 'b'])
    expect(await routeWorkspace({ ...request, text: 'Build Alpha then integrate in Beta' }, directory)).toEqual({ kind: 'global' })
    for (const ids of [['a', 'a'], ['a', 'unknown']]) {
      plan(ids)
      expect(await routeWorkspace(request, directory)).toEqual({ kind: 'clarify' })
    }
    plan(['a', 'b'])
    directory.mockResolvedValueOnce(projects).mockResolvedValueOnce(projects.slice(0, 1))
    expect(await routeWorkspace(request, directory)).toEqual({ kind: 'clarify' })
  })

  it('uses the current catalog and scoped history and validates the returned identity again before admission', async () => {
    const directory = vi.fn(async () => projects)
    generate.mockResolvedValue({ text: '{"kind":"workspace","workspaceId":"b"}' })
    expect(await routeWorkspace({ ...request, focusedId: 'revoked', recent: [
      { workspaceId: 'revoked', role: 'user', content: 'excluded' }, { workspaceId: 'b', role: 'user', content: 'continued' },
    ] }, directory)).toEqual({ kind: 'workspace', workspaceId: 'b' })
    expect(JSON.parse(generate.mock.calls[0][0].prompt)).toEqual({ projects,
      recent: [{ workspaceId: 'b', role: 'user', content: 'continued' }], text: 'Fix Beta' })
    directory.mockResolvedValueOnce(projects).mockResolvedValueOnce(projects.slice(0, 1))
    expect(await routeWorkspace(request, directory)).toEqual({ kind: 'clarify' })
    for (const text of ['incomplete', '{"kind":"workspace","workspaceId":"missing"}', '{"kind":"clarify"}', '{"kind":"global"}']) {
      generate.mockResolvedValueOnce({ text })
      expect(await routeWorkspace(request, directory)).toEqual({ kind: text.includes('global') ? 'global' : 'clarify' })
    }
  })

  it('lists registered projects and reads only work belonging to a currently accessible project', async () => {
    const fixture = await superAgentFixture()
    try {
      const service = new SuperAgentService(fixture.store, async id => id === workspace.workspaceId ? workspace.workspacePath : undefined)
      const work = await createWork(fixture.store, 'Scoped work')
      const catalog = [{ id: workspace.workspaceId, name: 'Alpha', path: workspace.workspacePath }, projects[1]]
      const directory = vi.fn(async () => catalog)
      const list = vi.spyOn(service, 'listWorks')
      const tool = workspaceDirectoryTool(directory, service)
      const read = (args: Record<string, unknown>) => tool.execute({ id: 'call', name: tool.name, arguments: args }, new AbortController().signal)
      expect(tool.coordinatorAccess).toBe('read')
      expect(JSON.parse((await read({})).content).workspaces).toEqual(catalog)
      expect((await read({ workspaceId: 'removed' })).isError).toBe(true)
      expect(list).not.toHaveBeenCalled()
      expect(JSON.parse((await read({ workspaceId: workspace.workspaceId })).content).works).toContainEqual(expect.objectContaining({ workId: work.id, title: 'Scoped work' }))
      directory.mockResolvedValueOnce(catalog).mockResolvedValueOnce([])
      expect((await read({ workspaceId: workspace.workspaceId })).isError).toBe(true)
    } finally { await fixture.dispose() }
  })
})

it('uses only the selected Codex model for project selection even on quota errors', async () => {
  const codexText = vi.fn().mockResolvedValueOnce({text:'{"kind":"workspace","workspaceId":"b"}'}).mockRejectedValueOnce(Error('quota'))
  vi.doMock('../../src/main/janus/superagent/codex-engine', () => ({ codexText }))
  try {
    const native = { ...request, providerId:'janusx:codex-chatgpt', modelId:'selected' }
    expect(await routeWorkspace(native,async () => projects)).toMatchObject({ kind:'workspace',workspaceId:'b' })
    expect(codexText.mock.calls[0][0]).toBe('selected')
    await expect(routeWorkspace(native,async () => projects)).rejects.toThrow('quota')
    expect(generate).not.toHaveBeenCalled()
  } finally { vi.doUnmock('../../src/main/janus/superagent/codex-engine') }
})
