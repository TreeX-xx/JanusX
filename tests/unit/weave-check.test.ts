import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { checkTopicReferences, readWeaveIndex } from '../../scripts/check-weave.mjs'
import { createBlueprintSample } from '../../scripts/plugins/blueprint-sample.mjs'
import { main as migrateLegacy } from '../../scripts/migrate-agent-notes.mjs'

const roots: string[] = []
async function project() {
  const root = await mkdtemp(join(tmpdir(), 'janusx-check-'))
  roots.push(root)
  return root
}
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

it('reads progress from the pinned MCP, rejects invalid topics and never initializes a missing workspace', async () => {
  const root = await project()
  await expect(readWeaveIndex(root)).rejects.toThrow('module.md')
  expect(await readdir(root)).toEqual([])
  await mkdir(join(root, '.weave'))
  await writeFile(join(root, '.weave/module.md'), '---\nid: project\nrole: module\nstate: confirmed\n---\n# Project\n')
  await expect(migrateLegacy(['--root', root, '--report', '.agents/.local/r2-migration-preview.json'])).rejects.toThrow('legacy checkout')
  const path = join(root, '.weave/issue.md')
  const content = '---\nid: issue\nrole: requirement\nstate: draft\nprogress:\n  stage: active\n  summary: Work started\n---\n# Issue\n'
  await writeFile(path, content)
  const index = await readWeaveIndex(root)
  expect(index.writable).toBe(false)
  expect(index.topics).toContainEqual(expect.objectContaining({ id: 'issue', progress: { stage: 'active', summary: 'Work started' } }))
  await writeFile(path, content.replace('stage: active', 'stage: invalid'))
  await expect(readWeaveIndex(root)).rejects.toThrow('issue.md')
  expect(await readdir(root)).toEqual(['.weave'])
})

it('checks references in tracked files and new files including resource scripts', async () => {
  const root = await project()
  execFileSync('git', ['init', '--quiet'], { cwd: root })
  await mkdir(join(root, 'resources'))
  const prefix = 'weave:'
  await writeFile(join(root, 'resources/host.py'), '# ' + prefix + 'runtime\n')
  execFileSync('git', ['add', 'resources'], { cwd: root })
  expect(checkTopicReferences([{ id: 'runtime' }], root)).toBe(1)
  await writeFile(join(root, 'resources/new.py'), '# ' + prefix + 'unknown\n')
  expect(() => checkTopicReferences([{ id: 'runtime' }], root)).toThrow('new.py')
})

it('copies real Weave sources and assets without importing legacy data or merging a project', async () => {
  const root = await project()
  const stats = await createBlueprintSample(root)
  expect(stats.modules).toBeGreaterThan(0)
  expect(stats.activeRequirements).toBeGreaterThan(0)
  expect(await readdir(root)).toEqual(['.weave'])
  for (const path of ['.weave/module.md', '.weave/blueprint/documents/assets/requirements-373a503e.md']) {
    expect(await readFile(join(root, path))).toEqual(await readFile(path))
  }
  await expect(createBlueprintSample(root)).rejects.toThrow('EEXIST')
})
