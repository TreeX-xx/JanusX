import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { previewSources } from '../../src/main/design/preview-sources'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { WorkerPreviewBridge } from '../../src/main/janus/superagent/worker-preview'
import { designPreviewIntent } from '../../src/shared/conversation-capabilities'
import type { ManagedWorkerEngine } from '../../src/main/janus/superagent/workers'

vi.mock('electron', () => ({ app: { getAppPath: () => '/fixture' } }))
vi.mock('../../src/main/design/plugin', () => ({ designAvailable: () => true }))

it('recognizes a request to show a visual edit while respecting manual viewing and discussion', () => {
  expect(designPreviewIntent('请调整登录页面，改完给我看看')).toBe('show')
  expect(designPreviewIntent('Edit the login page, then show me')).toBe('show')
  expect(designPreviewIntent('设计首页，完成后不要打开预览')).toBe('manual')
  expect(designPreviewIntent("Edit the page, don't show me a preview")).toBe('manual')
  for (const text of ['讨论设计预览怎么使用', '设计一个首页', '优化性能，完成后给我看报告']) expect(designPreviewIntent(text)).toBeUndefined()
})

it('accepts a live Worker preview only for the current execution and its own worktree', async () => {
  const worktree = await mkdtemp(join(tmpdir(), 'janus-worker-preview-'))
  const id = randomUUID(), executionId = randomUUID(), requestId = randomUUID()
  const startManaged = vi.fn<(options: Parameters<ManagedWorkerEngine['startManaged']>[0]) => Promise<void>>(async () => {})
  const publish = vi.fn()
  const bridge = new WorkerPreviewBridge({
    workDetail: async () => ({ work: { latestExecutionId: executionId, title: 'Login page', closedAt: null, sourceInputId: 'origin' },
      inputs: [{ id: 'origin', conversationId: 'chat', resourceId: 'body' }], executions: [{ id: executionId, instanceId: id }] }),
    readResource: async () => ({ text: 'janusx-preview:' + requestId + ':' }),
  } as never, { validateLease: async () => {} } as never, publish)
  try {
    await writeFile(join(worktree, 'Login.html'), '<h1>Login</h1>')
    const engine = bridge.attach(id, { startManaged, dispose: async () => {} } as ManagedWorkerEngine)
    await engine.startManaged({ worker: { lease: { id: 'lease', workId: 'login', workspaceId: 'workspace',
      checkout: { path: worktree, branch: 'feat/login' } } } } as Parameters<ManagedWorkerEngine['startManaged']>[0])
    const env = startManaged.mock.calls[0][0].env!
    const send = async (source: string, token = env.JANUSX_HOOK_DESIGN_TOKEN, request: string | null = requestId) => {
      const response = await fetch(`http://127.0.0.1:${env.JANUSX_HOOK_PORT}/api/design/open`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-janusx-terminal': id },
        body: JSON.stringify({ source: request ? `janusx-preview:${request}:${source}` : source }),
      })
      await response.text()
      return response.status
    }
    expect(await send('Login.html', 'invalid')).toBe(403)
    for (const action of ['list', 'save', 'current', 'selection', 'status']) {
      const response = await fetch(`http://127.0.0.1:${env.JANUSX_HOOK_PORT}/api/design/${action}`, {
        method: 'POST', headers: { Authorization: `Bearer ${env.JANUSX_HOOK_DESIGN_TOKEN}`, 'x-janusx-terminal': id },
        body: JSON.stringify(action === 'save' ? { source: 'Login.html', name: 'Login' } : {}),
      })
      expect(response.status).toBe(403)
      await response.text()
    }
    expect(await send('../Login.html')).toBe(400)
    expect(await send('Login.html')).toBe(202)
    expect(publish).toHaveBeenCalledExactlyOnceWith({ workspaceId: 'workspace', workId: 'login', worktree, requestId,
      title: 'Login page', branch: 'feat/login', source: 'Login.html', executionId, conversationId: 'chat' })
    expect(await send('Login.html', undefined, randomUUID())).toBe(403)
    expect(await send('../Login.html', undefined, null)).toBe(400)
    expect(await send('Login.html', undefined, null)).toBe(202)
    expect(publish.mock.lastCall?.[0]).toMatchObject({ passive: true, source: 'Login.html', executionId, conversationId: 'chat' })
    await engine.dispose()
    expect(await send('Login.html')).toBe(403)
  } finally {
    await bridge.close()
    await rm(worktree, { recursive: true, force: true })
  }
})

it('locates project preview entries in plain folders and respects repository ignores in Git worktrees', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janus-design-lookup-'))
  try {
    await mkdir(join(root, 'design'))
    await writeFile(join(root, 'design', 'Phone.tsx'), '')
    await writeFile(join(root, 'Other.html'), '')
    await writeFile(join(root, 'Ignored.vue'), '')
    expect(await previewSources(root)).toEqual(['design/Phone.tsx', 'Ignored.vue', 'Other.html'])
    execFileSync('git', ['init', '-q', root])
    await writeFile(join(root, '.gitignore'), 'Ignored.vue')
    expect(await previewSources(root)).toEqual(['design/Phone.tsx', 'Other.html'])
  } finally { await rm(root, { recursive: true, force: true }) }
})
