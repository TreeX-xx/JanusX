import { SUPPORTED_HARNESS_PROFILE } from '@janus-agent/harness-node';
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { dispatchRun, finishRun, handoffRun, loadRun, recordReceipt, startRun, verifyRun } from '@janus-agent/janus-agent'
import { getTaskRunState, listTaskRunStates, listTaskThreads, readTaskHandoff, readTaskThread } from '../../src/main/harness/execution-adapter'
import { codeManifestHash, type Receipt } from '@janus-agent/harness-core'
import { collectLiveSnapshot, collectTaskBaseline } from '@janus-agent/harness-node'
import { BlueprintNoteService as HarnessNoteService } from '../../plugins/blueprint/src/main/notes/service'

const REPO = '8fa19f17-c717-43a8-93a7-810a5e0cbc91'
const TASK_ID = '11111111-1111-4111-8111-111111111111'
const DRAFT_ID = '22222222-2222-4222-8222-222222222222'

function taskNote(id: string, lifecycle: string): string {
  const uri = `note://${REPO}/${id}`
  return [
    '---',
    'schema: harness-note/1',
    `id: ${id}`,
    'kind: task',
    `lifecycle: ${lifecycle}`,
    'created: 2026-09-18',
    'work:',
    '  scope:',
    `    - repoId: ${REPO}`,
    "      paths: ['./']",
    '  acceptanceRefs:',
    `    - uri: ${uri}`,
    '      criterionId: AC-1',
    '  verification:',
    '    - id: V-1',
    '      kind: manual',
    '      required: true',
    `      repoId: ${REPO}`,
    '      cwd: .',
    '      description: Review the run record.',
    '---',
    '',
    '# Adapter probe task',
    '',
    '## Scope',
    '',
    'Probe the shared dispatch kernel from JanusX.',
    '',
    '## Acceptance criteria',
    '',
    '- [ ] AC-1: Prepare opens a queued run.',
    '',
    '## Verification',
    '',
    'Manual review of the run record.',
    '',
  ].join('\n')
}

async function makeRoot(withIdentity = true): Promise<string> {
  const root = await fs.mkdtemp(join(tmpdir(), 'harness-exec-'))
  roots.push(root)
  await fs.mkdir(join(root, '.agents', 'notes'), { recursive: true })
  if (withIdentity) {
    await fs.writeFile(
      join(root, '.agents', 'harness.json'),
      JSON.stringify({ schemaVersion: 1, repoId: REPO, name: 'Exec', profile: SUPPORTED_HARNESS_PROFILE }),
    )
  }
  await fs.writeFile(join(root, '.agents', 'notes', `2026-09-18-probe--${TASK_ID.slice(0, 8)}.md`), taskNote(TASK_ID, 'accepted'))
  await fs.writeFile(join(root, '.agents', 'notes', `2026-09-18-draft--${DRAFT_ID.slice(0, 8)}.md`), taskNote(DRAFT_ID, 'draft'))
  return root
}

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true })
})

const TASK_URI = `note://${REPO}/${TASK_ID}`

// Populate the fixture through the shared kernel, as an external producer would.
async function startedRun() {
  const root = await makeRoot()
  const baseline = await collectTaskBaseline(root, TASK_URI)
  if (!baseline.ok) throw new Error('Invalid fixture Task')
  const prepared = await dispatchRun(root, { ...baseline.baseline, mode: 'xdo', closeout: 'commit-required' })
  const runId = prepared.data.runId
  const started = await startRun(root, runId, 'tester', { baselineValid: true, dependenciesReady: true, authorization: { by: 'tester' } })
  if (!started.run?.lease) throw new Error('Fixture run failed to start')
  return { root, runId, token: started.run.lease.token }
}

describe('historical Task results', () => {
  it('reads stored handoffs and reports threadless runs without creating files', async () => {
    const { root, runId } = await startedRun()
    const dir = join(root, '.agents', '.local', 'runs', runId)
    expect((await readTaskHandoff(root, runId)).ok).toBe(false)
    expect((await handoffRun(root, runId)).ok).toBe(true)
    expect((await readTaskHandoff(root, runId)).data.markdown).toContain(TASK_URI)
    expect(await listTaskThreads(root)).toMatchObject([{ runId, hasThread: false }])
    expect(await readTaskThread(root, runId)).toMatchObject({ hasThread: false, history: [] })
    await expect(fs.stat(join(dir, 'thread.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    const attempt = { attempt: 1, manifestHash: 'hash', checks: [], receiptId: 'old-receipt', at: '2026-10-07' }
    await fs.writeFile(join(dir, 'thread.json'), JSON.stringify({ schema: 'harness-thread/1', runId, taskUri: TASK_URI,
      mode: 'xdo', attempts: [attempt], model: { providerId: 'p', modelId: 'm' } }))
    expect(await readTaskThread(root, runId)).toMatchObject({ hasThread: true, history: [attempt], model: { modelId: 'm' } })
  })

  it('finishes only when one receipt covers the task checks and acceptance refs', async () => {
    const { root, runId, token } = await startedRun()
    await verifyRun(root, runId, token, [])
    const snapshot = await collectLiveSnapshot(root, TASK_URI, 'tester', [])
    expect(snapshot.ok).toBe(true)
    if (!snapshot.ok) return
    expect(snapshot.live.acceptanceRefs).toEqual([{ uri: TASK_URI, criterionId: 'AC-1' }])
    expect(snapshot.live.verification[0].id).toBe('V-1')
    const receipt: Receipt = {
      schema: 'harness-receipt/1', id: 'incomplete', taskUri: TASK_URI,
      mode: 'xdo', attempt: 1, taskContractHash: snapshot.live.taskContractHash,
      inputs: [], codeManifest: [],
      checks: [{ id: 'V-1', kind: 'manual', required: true, status: 'passed', repoId: REPO, summary: 'Observed the prepared run.', performedBy: 'tester' }],
      coverage: [], review: { kind: 'self', verdict: 'approved', reviewedManifestHash: codeManifestHash([]), actor: 'tester' },
      createdAt: new Date().toISOString(), actor: 'tester',
    }
    expect((await recordReceipt(root, runId, token, receipt)).ok).toBe(true)
    const refused = await finishRun(root, runId, token, receipt.id, snapshot.live)
    expect(refused.ok).toBe(false)
    expect(refused.errors.some((error) => error.path === 'coverage')).toBe(true)
    expect((await loadRun(root, runId)).state).toBe('verifying')
    const criterion = snapshot.live.criterionHashes.find(([uri]) => uri === TASK_URI)?.[1][0][1] as string
    const complete: Receipt = { ...receipt, id: 'complete', coverage: [{ uri: TASK_URI, criterionId: 'AC-1', criterionHash: criterion, checkIds: ['V-1'] }] }
    expect((await recordReceipt(root, runId, token, complete)).ok).toBe(true)
    expect((await finishRun(root, runId, token, complete.id, snapshot.live)).ok).toBe(true)
    expect((await loadRun(root, runId)).state).toBe('done')
    const local = await getTaskRunState(root, runId)
    expect(local).toMatchObject({ local: true, state: 'done', validity: 'valid' })
    await fs.rm(join(root, '.agents', '.local'), { recursive: true, force: true })
    const portable = await listTaskRunStates(root)
    expect(portable).toMatchObject([{ runId: TASK_URI, local: false, state: 'done', validity: 'valid' }])
    const service = new HarnessNoteService()
    expect((await service.projectView(root)).blueprint.nodes[TASK_ID].status).toBe('done')
    const share = await service.shareSnapshot(root)
    expect(share.evidence.map((item) => item.id)).toEqual(['incomplete', 'complete'])
    expect(JSON.stringify(share)).not.toContain(runId)
    expect(JSON.stringify(share)).not.toContain('.local')
    const file = join(root, '.agents', 'notes', '2026-09-18-probe--11111111.md')
    await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace('AC-1: Prepare opens a queued run.', 'AC-1: Changed acceptance.'))
    expect((await getTaskRunState(root, TASK_URI)).validity).toBe('stale')
    await service.rescan(root)
    expect((await service.projectView(root)).blueprint.nodes[TASK_ID].status).not.toBe('done')
  })
})
