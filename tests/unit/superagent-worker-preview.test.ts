import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { previewSources } from '../../src/main/design/preview-sources'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { WorkerPreviewBridge } from '../../src/main/janus/superagent/worker-preview'
import type { ManagedWorkerEngine } from '../../src/main/janus/superagent/workers'

vi.mock('electron', () => ({ app: { getAppPath: () => '/fixture' } }))
vi.mock('../../src/main/design/plugin', () => ({ designAvailable: () => true }))

it('accepts a live Worker preview only for the current execution and its own worktree', async () => {
  const worktree = await mkdtemp(join(tmpdir(), 'janus-worker-preview-'))
  const id = randomUUID(), executionId = randomUUID(), requestId = randomUUID()
  const startManaged = vi.fn<(options: Parameters<ManagedWorkerEngine['startManaged']>[0]) => Promise<void>>(async () => {})
  const publish = vi.fn()
  const bridge = new WorkerPreviewBridge({
    workDetail: async () => ({ work: { latestExecutionId: executionId, title: 'Login page', closedAt: null }, executions: [{ id: executionId, instanceId: id }] }),
  } as never, { validateLease: async () => {} } as never, publish)
  try {
    await writeFile(join(worktree, 'Login.html'), '<h1>Login</h1>')
    const engine = bridge.attach(id, { startManaged, dispose: async () => {} } as ManagedWorkerEngine)
    await engine.startManaged({ worker: { lease: { id: 'lease', workId: 'login', workspaceId: 'workspace',
      checkout: { path: worktree, branch: 'feat/login' } } } } as Parameters<ManagedWorkerEngine['startManaged']>[0])
    const env = startManaged.mock.calls[0][0].env!
    const send = async (source: string, token = env.JANUSX_HOOK_DESIGN_TOKEN) => {
      const response = await fetch(`http://127.0.0.1:${env.JANUSX_HOOK_PORT}/api/design/open`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'x-janusx-terminal': id },
        body: JSON.stringify({ source: `janusx-preview:${requestId}:${source}` }),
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
      title: 'Login page', branch: 'feat/login', source: 'Login.html' })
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
