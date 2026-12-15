import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { SUPPORTED_HARNESS_PROFILE } from '@janus-agent/harness-node'
import { createDesktopTestEnv } from './desktop-test-env'

// Note: .agents/notes/blueprint/workflowx-v2-adoption.md
test('the desktop reads existing Task documents and transcripts without exposing the retired runner or scanner', async () => {
  const root = await mkdtemp(join(tmpdir(), 'janusx-task-history-'))
  const workspace = join(root, 'workspace')
  const notes = join(workspace, '.agents/notes')
  const run = join(workspace, '.agents/.local/runs/old-run')
  const repoId = '8fa19f17-c717-43a8-93a7-810a5e0cbc91'
  const taskId = '77777777-7777-4777-8777-777777777777'
  const moduleId = '22222222-2222-4222-8222-222222222222'
  const taskUri = 'note://' + repoId + '/' + taskId
  let application: ElectronApplication | undefined
  try {
    await mkdir(notes, { recursive: true })
    await mkdir(run, { recursive: true })
    await writeFile(join(workspace, '.agents/harness.json'), JSON.stringify({ schemaVersion: 1, repoId, name: 'Existing project', profile: SUPPORTED_HARNESS_PROFILE }))
    const meta = { schema: 'harness-note/2', lifecycle: 'accepted', created: '2026-10-08', updated: '2026-10-08T00:00:00Z' }
    await writeFile(join(notes, 'module.md'), '---\n' + JSON.stringify({ ...meta, id: moduleId, kind: 'module', role: 'project', moduleState: 'partial' }) + '\n---\n# Existing module\n')
    const task = '---\n' + JSON.stringify({ ...meta, id: taskId, kind: 'task', module: 'note://' + repoId + '/' + moduleId }) + '\n---\n# Saved task\n\n## Scope\n\nRead the stored result.\n'
    await writeFile(join(notes, 'task.md'), task)
    const history = JSON.stringify({ schema: 'harness-implementation/1', runId: 'old-run', turns: [{
      id: 'turn', taskUri, attempt: 1, baselineHash: 'baseline', providerId: 'old', modelId: 'old', status: 'completed',
      text: 'Saved implementation result', tools: [], truncated: false, startedAt: meta.updated, updatedAt: meta.updated,
    }] })
    await writeFile(join(run, 'implementation.json'), history)
    application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_MAIN ?? 'out/main/index.js'), '--user-data-dir=' + join(root, 'profile')], env: createDesktopTestEnv(root) })
    const page = await application.firstWindow()
    await page.waitForFunction(() => Boolean(window.electron?.harness))
    const result = await page.evaluate(async ({ workspace, taskUri }) => {
      const { harness } = window.electron
      return {
        hasScanner: 'workflowx' in window.electron, runMethods: Object.keys(harness).filter(name => name.startsWith('run')).sort(),
        task: await harness.taskRead(workspace, taskUri), transcript: await harness.runTranscript(workspace, 'old-run'),
      }
    }, { workspace, taskUri })
    expect(result.hasScanner).toBe(false)
    expect(result.runMethods).toEqual(['runCloseout', 'runHandoffRead', 'runList', 'runStatus', 'runThread', 'runThreads', 'runTranscript'])
    expect(result.task).toMatchObject({ uri: taskUri, contract: { scope: 'Read the stored result.' } })
    expect(result.transcript).toMatchObject({ active: false, turns: [{ status: 'completed', text: 'Saved implementation result' }] })
    expect(await readFile(join(run, 'implementation.json'), 'utf8')).toBe(history)
    expect(await readFile(join(notes, 'task.md'), 'utf8')).toBe(task)
  } finally {
    await application?.close()
    await rm(root, { recursive: true, force: true })
  }
})
