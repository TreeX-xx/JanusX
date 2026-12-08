import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadTaskThread } from '../../src/main/harness/task-thread'
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'task-thread-'))
  roots.push(root)
  return root
}

describe('historical thread files', () => {
  it('reads absent and malformed threads without replacing them', async () => {
    const root = await makeRoot()
    expect(await loadTaskThread(root, 'run-1')).toBeNull()
    const dir = join(root, '.agents', '.local', 'runs', 'run-1')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'thread.json'), '{broken')
    expect(await loadTaskThread(root, 'run-1')).toBeNull()
    expect(await readFile(join(dir, 'thread.json'), 'utf8')).toBe('{broken')
  })
})
