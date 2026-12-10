import { afterEach, describe, expect, it, vi } from 'vitest'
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
  it('uses the current catalog and scoped history and validates the returned identity again before admission', async () => {
    const directory = vi.fn(async () => projects)
    generate.mockResolvedValue({ text: '{"kind":"workspace","workspaceId":"b"}' })
    expect(await routeWorkspace({ ...request, focusedId: 'revoked', recent: [
      { workspaceId: 'revoked', role: 'user', content: 'excluded' }, { workspaceId: 'b', role: 'user', content: 'continued' },
    ] }, directory)).toEqual({ kind: 'workspace', workspaceId: 'b' })
    expect(JSON.parse(generate.mock.calls[0][0].prompt)).toEqual({ projects, focusedId: null,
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
