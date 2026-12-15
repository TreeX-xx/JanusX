import { afterEach, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AutomationService, type AutomationPorts } from '../../src/main/automations/service'
import { git } from '../../src/main/automations/git'
import { automationInputSchema, folderReviewTemplate, reminderTemplate, type AutomationRun } from '../../src/shared/automations'

const cleanups: Array<() => Promise<void>> = []
afterEach(async () => { for (const fn of cleanups.splice(0).reverse()) await fn() })

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'janusx-folders-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  const root = join(dir, 'plain'), ledger = join(dir, 'ledger'), other = join(dir, 'other')
  await mkdir(root); await mkdir(other)
  const now = { value: Date.now() }
  const review = vi.fn<AutomationPorts['review']>(async (_task, _definition, context) =>
    ({ summary: 'Done', coveredFiles: context.files, incomplete: false, findings: [] }))
  const ports: AutomationPorts = {
    resolveWorkspace: async id => id === 'plain' || id === 'alias' ? root : id === 'other' ? other : undefined,
    review, now: () => now.value, changed() {},
  }
  const start = async () => {
    const service = new AutomationService(ledger, ports)
    await service.initialize(false); cleanups.push(() => service.stop())
    return service
  }
  const input = { ...folderReviewTemplate('plain'), providerId: 'provider', modelId: 'model' }
  return { root, ledger, dir, other, review, input, now, start, service: await start() }
}
async function finish(service: AutomationService, run: AutomationRun) {
  const current = () => service.history(run.definitionId).find(item => item.id === run.id)!
  await vi.waitFor(() => expect(current().finishedAt).toBeTruthy(), { interval: 10, timeout: 10000 })
  return current()
}

it('reviews existing text then tracks content changes, deletions and new files after restart without a Git repo', async () => {
  const f = await fixture()
  await mkdir(join(f.root, 'docs'))
  await writeFile(join(f.root, 'docs', '计划.md'), 'original sample')
  await writeFile(join(f.root, 'code.ts'), 'const a = 1')
  const initial = await f.service.preview(f.input)
  expect(initial.files).toEqual(['code.ts', 'docs/计划.md'])
  expect(JSON.stringify(initial)).not.toContain('original sample')
  expect(f.review).not.toHaveBeenCalled()
  const task = await f.service.save({ ...f.input, schedule: 'interval', intervalMinutes: 1, enabled: true })
  f.now.value += 60000
  await f.service.tick()
  const run = await finish(f.service, f.service.history(task.id)[0])
  expect(run.state).toBe('succeeded')
  expect(run.report?.ruleVersion).toBe('folder-review/1')
  expect(f.review.mock.calls[0][2].contents['docs/计划.md']).toBe('original sample')
  expect(JSON.stringify(run)).not.toContain('original sample')
  expect(await readFile(join(f.ledger, task.id, 'cursor.json'), 'utf8')).not.toContain('original sample')
  await f.service.stop()
  const next = await f.start()
  await writeFile(join(f.root, 'code.ts'), 'const a = 1')
  expect((await finish(next, await next.run(task.id, 'same'))).reason).toBe('no_file_changes')
  expect(f.review).toHaveBeenCalledOnce()
  await writeFile(join(f.root, 'code.ts'), 'const a = 2')
  await writeFile(join(f.root, 'table.csv'), 'a,b')
  await rm(join(f.root, 'docs', '计划.md'))
  expect((await next.preview(f.input, task.id)).folder?.changes.map(({ path, kind }) => [path, kind])).toEqual([
    ['code.ts', 'modified'], ['table.csv', 'added'], ['docs/计划.md', 'deleted'],
  ])
  const updated = await finish(next, await next.run(task.id, 'updated'))
  expect(updated.cursorCommitted).toBe(true)
  expect(f.review.mock.calls[1][2].contents).toEqual({ 'code.ts': 'const a = 2', 'table.csv': 'a,b' })
  expect((await next.preview(f.input, task.id)).noChanges).toBe(true)
  expect((await next.preview(f.input, task.id, ['reset'])).files).toEqual(['code.ts', 'table.csv'])
})

it('excludes links, generated directories, secrets, oversized and non-text files before model input', async () => {
  const f = await fixture()
  for (const folder of ['.git', 'node_modules', 'dist', '.hidden']) {
    await mkdir(join(f.root, folder))
    await writeFile(join(f.root, folder, 'hidden.md'), 'private')
  }
  for (const name of ['.env', '.env.txt', 'credentials.json', 'password.txt', 'secret.key', 'picture.png'])
    await writeFile(join(f.root, name), 'private')
  await writeFile(join(f.root, 'keys.txt'), '-----BEGIN RSA PRIVATE KEY-----')
  await writeFile(join(f.root, 'binary.txt'), Buffer.from([0, 1]))
  await writeFile(join(f.root, 'oversized.md'), 'a'.repeat(100001))
  await writeFile(join(f.other, 'outside.txt'), 'private')
  await symlink(f.other, join(f.root, 'link'), 'junction')
  if (process.platform !== 'win32') await symlink(join(f.other, 'outside.txt'), join(f.root, 'alias.md'))
  await writeFile(join(f.root, 'ok.txt'), 'allowed')
  const task = await f.service.save(f.input)
  const run = await finish(f.service, await f.service.run(task.id, 'scan'))
  expect(run.report?.files).toEqual(['ok.txt'])
  expect(run.report?.folder?.excluded).toBeGreaterThan(10)
  expect(f.review.mock.calls[0][2].text).not.toContain('private')
})

it('keeps Git and folder snapshots isolated across reordering and a failed review', async () => {
  const f = await fixture()
  await git(f.other, ['init', '-b', 'main'])
  const commit = async (n: number) => {
    await writeFile(join(f.other, 'main.ts'), 'export const n = ' + n)
    await git(f.other, ['add', 'main.ts'])
    await git(f.other, ['-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-m', 'sample'])
  }
  await commit(1)
  await writeFile(join(f.root, 'one.txt'), 'v1')
  const input = { ...f.input, additionalTargets: [{ workspaceId: 'other', branch: 'main' }] }
  const saved = await f.service.save(input)
  await commit(2)
  await f.service.run(saved.id, 'mixed')
  const runs = await Promise.all(f.service.history(saved.id).map(run => finish(f.service, run)))
  expect(runs.map(run => run.report?.ruleVersion).sort()).toEqual(['folder-review/1', 'incremental-review/1'])
  const swapped = { ...f.input, source: 'git' as const, workspaceId: 'other', branch: 'main',
    additionalTargets: [{ workspaceId: 'plain', source: 'folder' as const, branch: '' }] }
  const task = await f.service.save(swapped, saved.id, saved.revision)
  expect((await f.service.preview(swapped, task.id)).targets?.every(item => item.noChanges)).toBe(true)
  await writeFile(join(f.root, 'one.txt'), 'v2')
  f.review.mockRejectedValueOnce(new Error('failed to analyze'))
  f.now.value++
  const first = await f.service.run(task.id, 'failure')
  await Promise.all(f.service.history(task.id).filter(item => item.batchId === first.batchId).map(run => finish(f.service, run)))
  expect((await f.service.preview(swapped, task.id)).targets?.map(item => item.files)).toEqual([[], ['one.txt']])
  const retry = await finish(f.service, await f.service.retry(task.id, first.batchId!, 'retry'))
  expect(retry.snapshot.source).toBe('folder')
  expect(retry.cursorCommitted).toBe(true)
  expect(f.review).toHaveBeenCalledTimes(4)
}, 20_000)

it('validates target mode, registration, aliases, branch rules and Git-only commands', async () => {
  const f = await fixture()
  expect(automationInputSchema.safeParse({ ...reminderTemplate('test'), source: 'folder' }).success).toBe(false)
  expect(automationInputSchema.safeParse({ ...f.input, branch: 'main' }).success).toBe(false)
  expect(automationInputSchema.safeParse({ ...f.input, source: 'git' }).success).toBe(false)
  const tasks = [...f.input.tasks]
  tasks.splice(1, 0, { kind: 'command', id: 'check', input: 'range', command: 'diff-check' })
  await expect(f.service.save({ ...f.input, tasks })).rejects.toThrow(/diff --check/)
  await expect(f.service.save(f.input, undefined, undefined, 'a'.repeat(40))).rejects.toThrow(/baseline/)
  await expect(f.service.save({ ...f.input, workspaceId: 'unknown' })).rejects.toThrow(/registered/)
  await expect(f.service.save({ ...f.input, additionalTargets: [{ source: 'folder', workspaceId: 'alias', branch: '' }] })).rejects.toThrow(/Duplicate/)
  expect(f.service.list()).toEqual([])
})

it('defers work over the per-run limit and advances only reviewed paths', async () => {
  const f = await fixture()
  for (let index = 0; index < 6; index++) await writeFile(join(f.root, index + '.md'), 'a'.repeat(100000))
  const task = await f.service.save(f.input)
  const run = await finish(f.service, await f.service.run(task.id, 'one'))
  expect(run.report?.folder?.remaining).toBe(1)
  expect((await f.service.preview(f.input, task.id)).files).toEqual(['5.md'])
  expect((await finish(f.service, await f.service.run(task.id, 'two'))).report?.files).toEqual(['5.md'])
  expect((await f.service.preview(f.input, task.id)).noChanges).toBe(true)
})
