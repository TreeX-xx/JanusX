import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { mkdir, readFile, realpath, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { ClaudeWorkerEngine } from '../../src/main/janus/superagent/claude-worker'
import { WorkerSettingsEngine, WorkerSettingsStore } from '../../src/main/janus/superagent/worker-settings'
import { workflowCliArgs } from '../../src/main/plugins/session-mcp'
import { SuperAgentWorkerBroker } from '../../src/main/janus/superagent/worker-broker'
import { SuperAgentWorkers, type ManagedWorkerStart } from '../../src/main/janus/superagent/workers'
import { SuperAgentService } from '../../src/main/janus/superagent/service'
import { environmentFixture } from '../helpers/superagent-environment-fixture'
import { verifyWindowsProcessTree, type WindowsProcessTree } from '@janus-agent/janus-agent/superagent/native/windows-process-tree'
import { confirmDarwinGroupExit } from '../../src/main/janus/superagent/darwin-process'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'

const binary = process.env.JANUS_SUPERAGENT_CLAUDE_BINARY ?? process.env.JANUSX_TEST_CLAUDE_BIN
const existingWorkflow = { type: 'http', url: 'http://127.0.0.1:1/mcp' }
const verifyExit = (tree: WindowsProcessTree) => process.platform === 'darwin'
  ? confirmDarwinGroupExit(tree[0].pid) : verifyWindowsProcessTree(tree)
describe.skipIf(!binary || !['win32', 'darwin'].includes(process.platform))('native Claude Worker with local provider', () => {
  it('fixes a project file through the ordinary terminal configuration with SuperAgent absent', async () => {
    const f = await claudeConversationFixture(), run = promisify(execFile)
    try {
      const rules = join(f.root, 'rules.cjs')
      await writeFile(rules, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
      const projectConfig = JSON.stringify({ mcpServers: { weave: existingWorkflow } })
      await writeFile(join(f.cwd, '.mcp.json'), projectConfig)
      await writeFile(join(f.config, 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }))
      await writeFile(join(f.cwd, 'counter.cjs'), 'exports.add = (a, b) => a - b\n')
      await writeFile(join(f.cwd, 'check.cjs'), "require('node:assert/strict').equal(require('./counter.cjs').add(2, 3), 5)")
      const args = workflowCliArgs('claude', { command: process.execPath, args: [rules], env: {} })
      await run(binary!, ['-p', ...args, '--no-session-persistence', '--permission-mode', 'acceptEdits',
        '--allowedTools', 'Read,Edit,Bash(node check.cjs),mcp__weave__weave_read', '--', 'Fix add() and run the existing check. CC_WEAVE_FIX'],
      { cwd: f.cwd, env: f.env, timeout: 45_000 })
      expect(f.requests.some(req => JSON.stringify(req.messages).includes('Use this checklist during implementation'))).toBe(true)
      expect(f.requests.some(req => JSON.stringify(req.messages).includes('node check.cjs'))).toBe(true)
      await run(process.execPath, ['check.cjs'], { cwd: f.cwd })
      expect(await readFile(join(f.cwd, '.mcp.json'), 'utf8')).toBe(projectConfig)
      await expect(readFile(join(f.cwd, '.weave', 'module.md'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally { await f.close(); await rm(f.root, { recursive: true, force: true }) }
  })
  // weave:agent-superagent-handoff — this goes through the real CLI, process shutdown and scheduler.
  it('resumes a completed Claude question turn once and delivers the original to the selected verifier', async () => {
    const native = await claudeConversationFixture(), f = await environmentFixture()
    const { workspaceId } = f.workspace
    const entry = join(native.root, 'worker.mjs')
    const workers = new SuperAgentWorkers(f.store, f.service, f.root, async () => ({
      backend: 'claude', command: binary!, env: native.env, mcpCommand: process.execPath, mcpEntry: entry,
    }), (id, publish) => new ClaudeWorkerEngine(id, publish))
    const service = new SuperAgentService(f.store, async id => id === workspaceId ? f.repo : undefined, f.service, workers)
    try {
      const source = pathToFileURL(join(process.cwd(), 'node_modules/@janus-agent/janus-agent/dist/superagent/worker-mcp.js')).href
      await writeFile(entry, `import { runWorkerMcp } from ${JSON.stringify(source)}; await runWorkerMcp();`)
      await writeFile(join(native.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true,
        customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
        projects: { [(await realpath(f.repo)).replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }))
      await service.configureCapacity(1)
      const { input } = await service.submitInput({ workspaceId, conversationId: 'chat', eventId: randomUUID(), text: 'Check the header.' })
      const flow = await service.createWorkflow(workspaceId, { key: 'header', inputId: input.id, title: 'Header', goal: 'Check the header.',
        nodes: [
          { key: 'dev', role: 'develop', label: 'Development', title: 'Implement', goal: 'Check the viewport. CC_WORKER_CLARIFY', dependencies: [], workerBackend: 'claude' },
          { key: 'test', role: 'test', label: 'Verification', title: 'Verify', goal: 'Verify the header. CC_WORKER_REPORT', dependencies: ['dev'], workerBackend: 'claude' },
        ] })
      const [dev, verifier] = flow.nodes.map(node => node.workId!)
      const status = async () => (await service.workflowSnapshot(workspaceId)).workflows[0]
      await expect.poll(async () => {
        const worker = workers.snapshots(workspaceId).find(row => row.workId === dev)
        return [worker?.phase, worker?.report?.kind, worker?.diagnostic]
      }, { timeout: 35000 }).toEqual(['idle', 'question', undefined])
      const question = (await service.workDetail(workspaceId, dev)).work.latestReportId!
      const answer = { workspaceId, conversationId: 'chat', eventId: randomUUID(), workId: dev,
        replyToReportId: question, shareWithWorkIds: [verifier], text: 'Use a 393px viewport. CC_WORKER_REPORT' }
      const { receipt } = await service.continueWorker(answer)
      await service.continueWorker(answer)
      await expect.poll(async () => {
        const current = await status()
        return [current.state, current.diagnostic]
      }, { timeout: 60000 }).toEqual(['completed', undefined])
      const detail = await service.workDetail(workspaceId, dev)
      expect(detail.executions).toHaveLength(2)
      expect(detail.work.questionResponses).toEqual([{ reportId: question, inputId: receipt.input.id }])
      expect((await service.workDetail(workspaceId, verifier)).work.assignment?.requirementInputIds).toEqual([receipt.input.id])
      expect(native.requests.some(request => {
        const messages = JSON.stringify(request.messages)
        return messages.includes('Verify the header.') && messages.includes(answer.text)
      })).toBe(true)
      expect((await service.scheduleSnapshot(workspaceId)).occupied).toBe(0)
    } finally {
      await service.close()
      await f.dispose()
      await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { cwd: native.cwd, env: native.env, windowsHide: true, timeout: 10000 }).catch(() => {})
      await native.close()
      await rm(native.root, { recursive: true, force: true })
    }
  }, 120000)
  it('discovers host tools, reports, resumes its session and confirms the owned process tree stopped', async () => {
    const f = await claudeConversationFixture(), broker = new SuperAgentWorkerBroker()
    const tools: string[] = [], events: any[] = []
    let tree: WindowsProcessTree = [], forked = false
    const grant = await broker.issue(async name => { tools.push(name); return { received: true } })
    const scratch = join(f.root, 'scratch'); await mkdir(scratch)
    const entry = process.platform === 'darwin' ? join(process.cwd(), 'out/main/worker-mcp.js') : join(scratch, 'worker.mjs')
    const source = pathToFileURL(join(process.cwd(), 'node_modules/@janus-agent/janus-agent/dist/superagent/worker-mcp.js')).href
    if (process.platform === 'win32') await writeFile(entry, `import { runWorkerMcp } from ${JSON.stringify(source)}; await runWorkerMcp();`)
    await writeFile(join(f.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, mcpServers: { weave: existingWorkflow },
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
      projects: { [(await realpath(f.cwd)).replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }))
    const options: ManagedWorkerStart = { command: binary!, cwd: await realpath(f.cwd), env: f.env, args: [], configure: async () => ({}),
      onForkedThread: async () => { forked = true }, onEvent: event => events.push(event), onProcessTree: async value => { tree = structuredClone(value) },
      worker: { backend: 'claude', lease: {} as any, scratchPath: scratch, bridge: { command: process.execPath, entry, ...grant } } }
    let worker = new ClaudeWorkerEngine('claude-worker-fixture', () => {})
    try {
      const rules = join(scratch, 'weave.cjs')
      await writeFile(rules, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
      await worker.startManaged({ ...options, workflowMcp: { command: process.execPath, args: [rules], env: {} } })
      const registered = JSON.parse(await readFile(join(options.worker!.scratchPath, 'worker-mcp.json'), 'utf8'))
      expect(registered.mcpServers.weave.env).toMatchObject({ WEAVE_WORKSPACE_ROOT: options.cwd, WEAVE_NOTE_ROLE: 'worker' })
      await expect.poll(() => tools.includes('__tools_discovered'), { timeout: 30000 }).toBe(true)
      const thread = worker.snapshot().threadId!
      await worker.managedInput('CC_WEAVE_READ', null)
      await expect.poll(() => f.requests.some(req => JSON.stringify(req.messages).includes('Use this checklist during implementation')), { timeout: 30000 }).toBe(true)
      await expect.poll(() => worker.snapshot().turnId, { timeout: 10000 }).toBeNull()
      const owner = 'Weave Worker fixture'
      await mkdir(join(options.cwd, '.weave'))
      const file = join(options.cwd, '.weave/module.md')
      const before = '---\nid: project\nrole: module\nstate: confirmed\n---\n# ' + owner + '\n'
      await writeFile(file, before)
      await worker.managedInput('CC_WEAVE_NOTES', null)
      await expect.poll(() => f.requests.some(req => req.marker === 'CC_WEAVE_NOTES' && JSON.stringify(req.messages).includes(owner)), { timeout: 20000 }).toBe(true)
      await expect.poll(() => worker.snapshot().turnId).toBeNull()
      expect(f.requests.filter(req => req.marker === 'CC_WEAVE_NOTES').flatMap(req => req.tools ?? [])).not.toContain('mcp__weave__weave_write')
      expect(await readFile(file, 'utf8')).toBe(before)
      expect(tree.length).toBeGreaterThan(0)
      await worker.managedInput('CC_WORKER_REPORT', null)
      await expect.poll(() => tools.includes('report_work'), { timeout: 30000 }).toBe(true)
      await expect.poll(() => events.some(event => event.method === 'turn/completed'), { timeout: 15000 }).toBe(true)
      expect(f.requests.some(request => request.stream)).toBe(true)
      if (process.platform === 'darwin') {
        await expect.poll(() => worker.snapshot().turnId).toBeNull()
        await worker.managedInput('CC_DENY', null)
        await expect.poll(() => worker.snapshot().approvals.length, { timeout: 20000 }).toBe(1)
        const state = worker.snapshot()
        await worker.command({ type: 'approve', requestId: state.approvals[0].id, decision: 'decline', controlEpoch: state.controlEpoch })
        await expect.poll(() => worker.snapshot().turnId, { timeout: 15000 }).toBeNull()
        await expect(realpath(join(f.cwd, 'CC_DENY.txt'))).rejects.toMatchObject({ code: 'ENOENT' })
      }
      await worker.dispose(); await verifyExit(tree)
      worker = new ClaudeWorkerEngine('claude-worker-resumed', () => {})
      const settings = new WorkerSettingsEngine(worker, new WorkerSettingsStore(f.root))
      await settings.startManaged({ ...options, threadId: thread })
      expect(forked || worker.snapshot().threadId === thread).toBe(true)
      const model = settings.snapshot().models.find(row => row.efforts.some(level => level.effort === 'high'))!.model
      await settings.configure({ terminal: 'claude', model, effort: 'high' })
      await settings.managedInput('CC_CANCEL', null)
      await expect.poll(() => f.requests.some(req => req.marker === 'CC_CANCEL' && req.stream
        && JSON.stringify(req.messages).includes('CC_WORKER_REPORT')), { timeout: 15000 }).toBe(true)
      expect(f.requests.filter(req => req.marker === 'CC_CANCEL').flatMap(req => req.tools ?? [])).not.toContain('mcp__weave__weave_read')
      expect(f.requests.find(req => req.marker === 'CC_CANCEL' && req.stream)).toMatchObject({ model, effort: 'high' })
      await worker.managedInput('CC_FOLLOWUP', worker.snapshot().turnId)
      await worker.dispose(); await verifyExit(tree)
      expect(JSON.parse(await readFile(join(f.config, '.claude.json'), 'utf8')).mcpServers.weave).toEqual(existingWorkflow)
    } finally {
      await worker.dispose().catch(() => {})
      await broker.close()
      await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { cwd: f.cwd, env: f.env, windowsHide: true, timeout: 10000 }).catch(() => {})
      await f.close()
      await rm(f.root, { recursive: true, force: true })
    }
  }, 120000)
})
