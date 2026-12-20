import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { AddressInfo } from 'node:net'
import { expect, it } from 'vitest'
import { runChecked } from '../../src/main/platform/process-host'
import { projectWorkflowLaunch, workflowReadTools } from '../../src/main/plugins/session-mcp'
import { codexWorkflowCliArgs } from '../../src/main/plugins/codex-session-mcp'
import { DarwinCodexWorker } from '../../src/main/janus/superagent/darwin-codex'
import { workflowWorkerStart } from '../../src/main/janus/superagent/workflow-mcp'
import { SuperAgentWorkerBroker } from '../../src/main/janus/superagent/worker-broker'
import type { ManagedWorkerStart } from '../../src/main/janus/superagent/workers'
import { fixtureWorkerReport } from '../helpers/worker-report'

const command = process.env.JANUS_SUPERAGENT_CODEX_BINARY
it.skipIf(!command)('reuses a registered Codex launcher and isolates a homonymous project MCP without editing configuration', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'weave-codex-')))
  const home = join(root, 'config'), workspace = join(root, 'repo')
  const env = { PATH: process.env.PATH, HOME: root, CODEX_HOME: home }
  const launch = { command: process.execPath, args: [join(root, 'signed entry.cjs')], env: { FIXTURE: 'test' } }
  const scoped = projectWorkflowLaunch(launch, workspace)
  try {
    await mkdir(home)
    await mkdir(workspace)
    await runChecked('git', ['init', '--quiet'], { cwd: workspace, env })
    await mkdir(join(workspace, '.codex'))
    const accountFile = join(home, 'config.toml'), projectFile = join(workspace, '.codex', 'config.toml')
    const account = ['[projects.' + JSON.stringify(workspace) + ']', 'trust_level="trusted"',
      '[mcp_servers.janusx_weave]', 'command="existing-alias"', '[mcp_servers.other]', 'command="other"'].join('\n')
    const project = '[mcp_servers.weave]\nurl="http://127.0.0.1:1/mcp"\n'
    await writeFile(accountFile, account)
    await writeFile(projectFile, project)
    const flags = await codexWorkflowCliArgs(launch, command!, [], workspace, env)
    expect(await codexWorkflowCliArgs(launch, command!, ['-C', workspace], root, env)).toEqual(['-C', workspace, ...flags])
    const url = 'http://127.0.0.1:1/api/blueprint/test'
    const withViews = await codexWorkflowCliArgs(launch, command!, [], workspace, env, url)
    const config = await runChecked(command!, [...withViews, 'mcp', 'list', '--json'], { cwd: workspace, env })
    expect(JSON.parse(config.stdout)).toContainEqual(expect.objectContaining({
      name: 'janusx_blueprint', enabled: true, transport: expect.objectContaining({ url, bearer_token_env_var: 'JANUSX_HOOK_BLUEPRINT_TOKEN' }),
    }))
    expect((await codexWorkflowCliArgs(launch, command!, ['-C', workspace], root, env, url)).join(' ')).not.toContain(url)
    const custom = ['-c', 'mcp_servers.weave.enabled=true']
    const combined = await codexWorkflowCliArgs(launch, command!, [...custom, '--', 'a literal prompt'], workspace, env)
    expect(combined).toEqual([...custom, ...flags, '--', 'a literal prompt'])
    const list = await runChecked(command!, [...combined.slice(0, -2), 'mcp', 'list', '--json'], { cwd: workspace, env })
    const rows = JSON.parse(list.stdout)
    expect(rows).toHaveLength(4)
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'weave', enabled: false }),
      expect.objectContaining({ name: 'janusx_weave', enabled: true }),
      expect.objectContaining({ name: 'other', enabled: true }),
      expect.objectContaining({ name: 'janusx_weave_2', enabled: true, transport: expect.objectContaining({ type: 'stdio', ...scoped }) }),
    ]))
    expect(await readFile(projectFile, 'utf8')).toBe(project)
    const registered = ['[mcp_servers.weave]', 'command=' + JSON.stringify(launch.command),
      'args=' + JSON.stringify(launch.args), 'tool_timeout_sec=9', '[mcp_servers.weave.env]', 'FIXTURE="test"'].join('\n')
    await writeFile(projectFile, registered)
    const reuse = await codexWorkflowCliArgs(launch, command!, [], workspace, env)
    expect(reuse).toEqual(['-c', 'mcp_servers.weave.required=true', '-c', 'mcp_servers.weave.env.WEAVE_WORKSPACE_ROOT=' + JSON.stringify(workspace)])
    const entry = await runChecked(command!, [...reuse, 'mcp', 'get', 'weave', '--json'], { cwd: workspace, env })
    expect(JSON.parse(entry.stdout)).toMatchObject({ enabled: true, tool_timeout_sec: 9, transport: scoped })
    expect(await readFile(projectFile, 'utf8')).toBe(registered)
    expect(await readFile(accountFile, 'utf8')).toBe(account)
    await writeFile(accountFile, account + '\n[mcp_servers.weave]\ncommand="user-owned"\n')
    const ignored = await codexWorkflowCliArgs(launch, command!, ['exec', '--ignore-user-config'], root, env)
    expect(ignored).toHaveLength(4)
    expect(ignored[3]).toMatch(/^mcp_servers\.weave=\{/)
    await expect(codexWorkflowCliArgs(launch, process.execPath, [], root, env)).rejects.toThrow('codex mcp list --json')
  } finally { await rm(root, { recursive: true, force: true }) }
}, 30_000)

it.skipIf(process.platform !== 'darwin' || !command).each(['read-only', 'workspace-write'] as const)('runs a %s native turn with Weave Notes and resumes its thread', async sandbox => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'Janus Worker 中文 ')))
  const broker = new SuperAgentWorkerBroker()
  let worker = new DarwinCodexWorker(randomUUID(), () => {})
  const reportId = randomUUID(), reports: unknown[] = []
  let nextTool = 0, receivedRules = false
  const actions = ['weave_read', 'weave_list', 'weave_get', 'report_work']
  const server = createServer(async (req, res) => {
    if (!req.url?.endsWith('/responses')) { res.writeHead(404).end(); return }
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    const tools = body.tools.flatMap((tool: { name: string; tools?: {name: string}[] }) =>
      tool.tools?.map(child => ({ ...child, namespace: tool.name })) ?? [tool])
    receivedRules ||= JSON.stringify(body.input).includes('Use this checklist during implementation')
    const toolName = actions[nextTool] ?? 'report_work'
    const tool = tools.find((row: { name: string }) => row.name === toolName || row.name.endsWith('__' + toolName))
    const inputs: Record<string, object> = {
      weave_read: { resource: 'engineeringX' }, weave_list: {}, weave_get: { ref: 'project' },
      report_work: { reportId, kind: 'ready', summary: 'Completed local check', report: fixtureWorkerReport('Native process delivered report') },
    }
    const args = inputs[toolName]
    const item = tool && !reports.length ? { type: 'function_call', id: toolName, call_id: toolName, name: tool.name,
      namespace: tool.namespace, status: 'completed', arguments: JSON.stringify(args) }
      : { type: 'message', id: 'reply', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'Done', annotations: [] }] }
    if (tool && !reports.length) nextTool++
    const response = { id: randomUUID(), object: 'response', status: 'completed', model: body.model, output: [item] }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const emit = (type: string, fields: object) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...fields }) + '\n\n')
    emit('response.created', { response: { ...response, status: 'in_progress', output: [] } })
    emit('response.output_item.added', { output_index: 0, item }); emit('response.output_item.done', { output_index: 0, item })
    emit('response.completed', { response }); res.end()
  })
  let pid: number | undefined
  try {
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
    await mkdir(join(directory, '.weave'))
    const file = join(directory, '.weave/module.md')
    const before = '---\nid: project\nrole: module\nstate: confirmed\n---\n# Codex Worker project\n'
    await writeFile(file, before)
    const grant = await broker.issue(async (name, args) => { if (name === 'report_work') reports.push(args); return { accepted: true } })
    const entry = resolve('out/main/worker-mcp.js')
    const config = join(directory, 'config')
    await mkdir(config)
    const nativeConfig = [
      'model_provider = "fixture"', 'model = "local-test"', '[model_providers.fixture]', 'name = "Local test provider"',
      'base_url = "http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1"', 'wire_api = "responses"',
      '[projects.' + JSON.stringify(directory) + ']', 'trust_level = "trusted"',
      '[mcp_servers.weave]', 'url = "http://127.0.0.1:1/mcp"', 'enabled = false',
    ].join('\n')
    await writeFile(join(config, 'config.toml'), nativeConfig)
    const options: ManagedWorkerStart = {
      command: command!, args: [], cwd: directory, env: { PATH: process.env.PATH, HOME: directory, CODEX_HOME: config },
      configure: () => ({ approvalPolicy: 'on-request', sandbox, config: {
        mcp_servers: { weave: { enabled: false }, janus_worker: { command: process.execPath, args: [entry], env: {
          JANUS_WORKER_ENDPOINT: grant.endpoint, JANUS_WORKER_TOKEN: grant.token,
        } } },
      } }),
      onProcessTree: async tree => { pid = tree[0].pid },
    }
    const rules = join(directory, 'weave.cjs')
    await writeFile(rules, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
    const workflow = { command: process.execPath, args: [rules], env: {} }
    let selected = ''
    await worker.startManaged(workflowWorkerStart(options, workflow, name => { selected = name }))
    expect(selected).toBe('janusx_weave')
    const thread = worker.snapshot().threadId!
    expect(thread).toBeTruthy()
    await expect.poll(async () => JSON.stringify(await worker.managedCall('mcpServerStatus/list', {})), { timeout: 10000 }).toContain('report_work')
    await expect.poll(async () => {
      const status = await worker.managedCall('mcpServerStatus/list', { serverName: selected, detail: 'toolsAndAuthOnly' })
      const server = (status.data as Array<{ name: string; tools: Record<string, unknown> }> | undefined)?.find(server => server.name === selected)
      return Object.keys(server?.tools ?? {}).sort()
    }).toEqual([...workflowReadTools].sort())
    expect(await worker.managedInput('Report the result of the fixture.', null)).toHaveProperty('turnId')
    await expect.poll(async () => {
      const state = worker.snapshot()
      const question = state.questions?.find(row => row.status === 'pending')
      if (question) {
        expect(question.questions).toHaveLength(1)
        expect(question.questions[0].text).toMatch(/report_work|weave_write/)
        await worker.command({ type: 'answer', requestId: question.id, version: question.version, controlEpoch: state.controlEpoch,
          answer: { answers: [{ id: '$action', selected: ['accept'] }] } })
      }
      if (state.approvals[0]) await worker.command({ type: 'approve', requestId: state.approvals[0].id, decision: 'accept', controlEpoch: state.controlEpoch })
      return reports.length
    }, { timeout: 15000 }).toBe(1)
    expect(receivedRules).toBe(true)
    const saved = await readFile(file, 'utf8')
    expect(saved).toBe(before)
    await expect.poll(() => worker.snapshot().turnId, { timeout: 5000 }).toBeNull()
    await worker.dispose()
    expect(() => process.kill(-pid!, 0)).toThrowError(expect.objectContaining({ code: 'ESRCH' }))
    worker = new DarwinCodexWorker(randomUUID(), () => {})
    await worker.startManaged({ ...options, threadId: thread })
    expect(JSON.stringify(await worker.managedCall('mcpServerStatus/list', {}))).not.toContain('weave_read')
    expect(worker.snapshot().threadId).toBe(thread)
    expect(reports).toHaveLength(1)
    expect(await readFile(join(config, 'config.toml'), 'utf8')).toBe(nativeConfig)
    await worker.dispose()
    expect(() => process.kill(-pid!, 0)).toThrowError(expect.objectContaining({ code: 'ESRCH' }))
  } finally {
    try { await worker.dispose() } finally {
      server.closeAllConnections(); server.close()
      await broker.close(); await rm(directory, { recursive: true, force: true })
    }
  }
}, 60_000)
