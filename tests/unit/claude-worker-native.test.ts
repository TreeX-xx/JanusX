import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, readFile, realpath, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { applyHarnessInit, NoteService, previewHarnessInit } from '@janus-agent/harness-node'
import { pathToFileURL } from 'node:url'
import { ClaudeWorkerEngine } from '../../src/main/janus/superagent/claude-worker'
import { workflowCliArgs } from '../../src/main/plugins/session-mcp'
import { SuperAgentWorkerBroker } from '../../src/main/janus/superagent/worker-broker'
import type { ManagedWorkerStart } from '../../src/main/janus/superagent/workers'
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
      await writeFile(rules, gunzipSync(await readFile('plugins/workflowx/upstream/workflowx-mcp.cjs.gz')))
      const projectConfig = JSON.stringify({ mcpServers: { workflowx: existingWorkflow } })
      await writeFile(join(f.cwd, '.mcp.json'), projectConfig)
      await writeFile(join(f.config, 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }))
      await writeFile(join(f.cwd, 'counter.cjs'), 'exports.add = (a, b) => a - b\n')
      await writeFile(join(f.cwd, 'check.cjs'), "require('node:assert/strict').equal(require('./counter.cjs').add(2, 3), 5)")
      const args = workflowCliArgs('claude', { command: process.execPath, args: [rules], env: {} })
      await run(binary!, ['-p', ...args, '--no-session-persistence', '--permission-mode', 'acceptEdits',
        '--allowedTools', 'Read,Edit,Bash(node check.cjs),mcp__workflowx__workflowx_read', '--', 'Fix add() and run the existing check. CC_WORKFLOWX_FIX'],
      { cwd: f.cwd, env: f.env, timeout: 45_000 })
      expect(f.requests.some(req => JSON.stringify(req.messages).includes('No Task is required or created'))).toBe(true)
      expect(f.requests.some(req => JSON.stringify(req.messages).includes('node check.cjs'))).toBe(true)
      await run(process.execPath, ['check.cjs'], { cwd: f.cwd })
      expect(await readFile(join(f.cwd, '.mcp.json'), 'utf8')).toBe(projectConfig)
      await expect(readFile(join(f.cwd, '.agents', 'notes', 'module.md'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally { await f.close(); await rm(f.root, { recursive: true, force: true }) }
  })
  it('discovers host tools, reports, resumes its session and confirms the owned process tree stopped', async () => {
    const f = await claudeConversationFixture(), broker = new SuperAgentWorkerBroker()
    const tools: string[] = [], events: any[] = []
    let tree: WindowsProcessTree = [], forked = false
    const grant = await broker.issue(async name => { tools.push(name); return { received: true } })
    const scratch = join(f.root, 'scratch'); await mkdir(scratch)
    const entry = process.platform === 'darwin' ? join(process.cwd(), 'out/main/worker-mcp.js') : join(scratch, 'worker.mjs')
    const source = pathToFileURL(join(process.cwd(), 'node_modules/@janus-agent/janus-agent/dist/superagent/worker-mcp.js')).href
    if (process.platform === 'win32') await writeFile(entry, `import { runWorkerMcp } from ${JSON.stringify(source)}; await runWorkerMcp();`)
    await writeFile(join(f.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, mcpServers: { workflowx: existingWorkflow },
      customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] },
      projects: { [(await realpath(f.cwd)).replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }))
    const options: ManagedWorkerStart = { command: binary!, cwd: await realpath(f.cwd), env: f.env, args: [], configure: async () => ({}),
      onForkedThread: async () => { forked = true }, onEvent: event => events.push(event), onProcessTree: async value => { tree = structuredClone(value) },
      worker: { backend: 'claude', lease: {} as any, scratchPath: scratch, bridge: { command: process.execPath, entry, ...grant } } }
    let worker = new ClaudeWorkerEngine('claude-worker-fixture', () => {})
    try {
      const rules = join(scratch, 'workflowx.cjs')
      await writeFile(rules, gunzipSync(await readFile('plugins/workflowx/upstream/workflowx-mcp.cjs.gz')))
      await worker.startManaged({ ...options, workflowMcp: { command: process.execPath, args: [rules], env: {} } })
      const registered = JSON.parse(await readFile(join(options.worker!.scratchPath, 'worker-mcp.json'), 'utf8'))
      expect(registered.mcpServers.workflowx.env).toMatchObject({ WORKFLOWX_WORKSPACE_ROOT: options.cwd, WORKFLOWX_NOTE_ROLE: 'worker' })
      await expect.poll(() => tools.includes('__tools_discovered'), { timeout: 30000 }).toBe(true)
      const thread = worker.snapshot().threadId!
      await worker.managedInput('CC_WORKFLOWX_READ', null)
      await expect.poll(() => f.requests.some(req => JSON.stringify(req.messages).includes('No Task is required or created')), { timeout: 30000 }).toBe(true)
      await expect.poll(() => worker.snapshot().turnId, { timeout: 10000 }).toBeNull()
      await applyHarnessInit(await previewHarnessInit(options.cwd, 'Worker Notes fixture'))
      const notes = new NoteService()
      const recorded = async () => {
        await notes.rescan(options.cwd)
        return (await notes.readSnapshot(options.cwd)).entries.some(entry => entry.doc?.title === 'Deployment rule' && entry.doc.body.includes('Deploy after checks pass.'))
      }
      const owner = (await notes.readSnapshot(options.cwd)).entries.find(entry => entry.doc?.kind === 'module')!.uri!
      await worker.managedInput('CC_WORKFLOWX_NOTES', null)
      await expect.poll(() => f.requests.some(req => req.marker === 'CC_WORKFLOWX_NOTES' && JSON.stringify(req.messages).includes(owner)), { timeout: 20000 }).toBe(true)
      await expect.poll(() => worker.snapshot().turnId).toBeNull()
      await worker.managedInput('CC_WORKFLOWX_RECORD Owner ' + owner, null)
      await expect.poll(() => worker.snapshot().approvals.length, { timeout: 20000 }).toBe(1)
      expect(worker.snapshot().approvals[0].description).toContain('Deployment rule')
      expect(await recorded()).toBe(false)
      const approval = worker.snapshot()
      await worker.command({ type: 'approve', requestId: approval.approvals[0].id, decision: 'accept', controlEpoch: approval.controlEpoch })
      await expect.poll(recorded, { timeout: 15000 }).toBe(true)
      await expect.poll(() => worker.snapshot().turnId).toBeNull()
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
      await worker.startManaged({ ...options, threadId: thread })
      expect(forked || worker.snapshot().threadId === thread).toBe(true)
      await worker.managedInput('CC_CANCEL', null)
      await expect.poll(() => f.requests.some(req => req.marker === 'CC_CANCEL' && req.stream
        && JSON.stringify(req.messages).includes('CC_WORKER_REPORT')), { timeout: 15000 }).toBe(true)
      expect(f.requests.filter(req => req.marker === 'CC_CANCEL').flatMap(req => req.tools ?? [])).not.toContain('mcp__workflowx__workflowx_read')
      await worker.managedInput('CC_FOLLOWUP', worker.snapshot().turnId)
      await worker.dispose(); await verifyExit(tree)
      expect(JSON.parse(await readFile(join(f.config, '.claude.json'), 'utf8')).mcpServers.workflowx).toEqual(existingWorkflow)
    } finally {
      await worker.dispose().catch(() => {})
      await broker.close()
      await promisify(execFile)(binary!, ['daemon', 'stop', '--any'], { cwd: f.cwd, env: f.env, windowsHide: true, timeout: 10000 }).catch(() => {})
      await f.close()
      await rm(f.root, { recursive: true, force: true })
    }
  }, 120000)
})
