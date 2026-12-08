import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readTaskTranscript } from '../../src/main/harness/task-transcript'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
async function root() { const path = await mkdtemp(join(tmpdir(), 'harness-transcript-')); roots.push(path); return path }
const input = { taskUri: 'note://repo/task', baselineHash: 'baseline', attempt: 1, providerId: 'test', modelId: 'test' }
const file = (path: string) => join(path, '.agents/.local/runs/run-1/implementation.json')

describe('durable implementation observations', () => {
  it('reads historical observations, projects interrupted tools and leaves their source intact', async () => {
    const path = await root()
    expect(await readTaskTranscript(path, 'run-1')).toEqual({ runId: 'run-1', active: false, turns: [] })
    await mkdir(join(path, '.agents/.local/runs/run-1'), { recursive: true })
    const secret = 'sk-' + 'a'.repeat(48)
    const stored = JSON.stringify({ schema: 'harness-implementation/1', runId: 'run-1', turns: [
      { ...input, id: 'turn', startedAt: '2026-10-07', updatedAt: '2026-10-07', text: secret, truncated: false,
        status: 'running', tools: [{ id: 'call', name: 'workspace.edit', status: 'running' }] },
    ] })
    await writeFile(file(path), stored)
    const result = await readTaskTranscript(path, 'run-1')
    expect(result).toMatchObject({ active: false, turns: [{ status: 'interrupted', tools: [{ status: 'interrupted' }] }] })
    expect(result.turns[0].text).not.toContain(secret)
    expect(await readFile(file(path), 'utf8')).toBe(stored)
  })

  it('refuses corrupt history, traversal and linked local directories without overwriting', async () => {
    const path = await root()
    await mkdir(join(path, '.agents/.local/runs/run-1'), { recursive: true })
    await writeFile(file(path), '{corrupt')
    await expect(readTaskTranscript(path, 'run-1')).rejects.toMatchObject({ code: 'RECOVERY_REQUIRED' })
    expect(await readFile(file(path), 'utf8')).toBe('{corrupt')
    await expect(readTaskTranscript(path, '../outside')).rejects.toMatchObject({ code: 'SCHEMA_INVALID' })
    const linked = await root()
    const outside = await root()
    await mkdir(join(linked, '.agents'))
    await symlink(outside, join(linked, '.agents/.local'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(readTaskTranscript(linked, 'run-1')).rejects.toBeDefined()
    await expect(readFile(join(outside, 'runs/run-1/implementation.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
