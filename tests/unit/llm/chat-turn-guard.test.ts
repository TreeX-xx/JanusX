import { beforeEach, describe, expect, it, vi } from 'vitest'
import { gunzipSync } from 'node:zlib'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { configureWorkflowMcp } from '../../../src/main/plugins/session-mcp'
import { configureBlueprintViews } from '../../../src/main/plugins/workflow-chat'
import type { KnowledgeContextResult } from '../../../src/shared/knowledge'

const { search, searchWithUser, recordAccess, recordProjectAccess, capture, streamText, getSession, executeFunctionCall, listTools, capturePersonTurn, capturePersonEpisode } = vi.hoisted(() => ({
  search: vi.fn(),
  searchWithUser: vi.fn(),
  recordAccess: vi.fn(),
  recordProjectAccess: vi.fn(),
  capture: vi.fn(),
  streamText: vi.fn(),
  getSession: vi.fn(),
  executeFunctionCall: vi.fn(),
  listTools: vi.fn(),
  capturePersonTurn: vi.fn(),
  capturePersonEpisode: vi.fn(),
}))
const { readMemo, createMemo } = vi.hoisted(() => ({ readMemo: vi.fn(), createMemo: vi.fn() }))
const getForkChatHost = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/ipc/terminal-handlers', () => ({ getForkChatHost }))
vi.mock('../../../src/main/memo/service', () => ({ memoStore: () => ({ get: readMemo, getReadOnly: readMemo, create: createMemo }) }))

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/janusx-test' } }))
vi.mock('../../../src/main/personal-profile/port', () => ({
  profileChatContext: { search, searchWithUser },
  captureEngineeringUserMemory: (input, context) => context.speaker === 'user' ? capture(input, context) : undefined,
  capturePersonChatTurn: capturePersonTurn,
  capturePersonEpisodeFromTurn: capturePersonEpisode,
  recordUserMemoryAccessBestEffort: recordAccess,
}))
vi.mock('../../../src/main/llm/LlmService', () => ({
  llmService: {
    getProviderSettings: vi.fn(async () => ({ modelId: 'test-model' })),
    getLanguageModel: vi.fn(async () => ({})),
    listModels: vi.fn(async () => []),
    resolveModelMetadata: vi.fn(async () => ({ effectiveContextWindow: 16384, maxOutputTokens: 4096 })),
  },
}))
const nativeStream = vi.hoisted(() => vi.fn())
vi.mock('../../../src/main/janus/superagent/codex-engine', async importOriginal => {
  const module = await importOriginal<typeof import('../../../src/main/janus/superagent/codex-engine')>()
  return { ...module, CodexEngine: class extends module.CodexEngine {
    override stream = (options: Record<string, unknown>) => nativeStream(options, this)
  } }
})
vi.mock('../../../src/main/llm/chat-model-stream', () => ({ streamChatModel: streamText }))
vi.mock('../../../src/main/llm/ai-runtime', () => ({
  generateText: vi.fn(),
  streamText,
}))
vi.mock('../../../src/main/agent/runtime/shell-runtime', () => ({
  workspaceAgentRuntime: {
    getSession,
    executeFunctionCall,
    registry: { list: listTools },
  },
}))

import { answerChatQuestion, gateFromToolAllowlist, handleChatStream, prepareJanusChatRecall, steerChatStream } from '../../../src/main/llm/chat-orchestrator'
import { bindSuperAgentService } from '../../../src/main/janus/superagent/host'
import { DesktopSuperAgentService } from '../../../src/main/janus/superagent/desktop-service'
import { WorkerSettingsStore } from '../../../src/main/janus/superagent/worker-settings'
import { createWork, recordExecution, superAgentFixture, workspace } from '../../helpers/superagent-fixture'
import { createCoordinator } from '../../../plugins/superagent/src/coordinator'
import { llmService } from '../../../src/main/llm/LlmService'
import { configService } from '../../../src/main/config/service'
import { DEFAULT_EXPERIMENTAL_FEATURES } from '../../../src/shared/ipc/experimental'

const emptyResult: KnowledgeContextResult = {
  items: [],
  compactContext: '',
  truncated: false,
  eligibleCount: 0,
  maxItems: 5,
  maxChars: 3_000,
}

const userMessages = [{ role: 'user' as const, content: 'hello' }]

function immediateStream(text: string) {
  streamText.mockResolvedValue({
    textStream: (async function* () {
      yield text
    })(),
  })
}

describe('chat turn guard (S6-a)', () => {
  it('answers a versioned report question without loading external tools or exposing dispatch', async () => {
    const f = await superAgentFixture()
    const { workspaceId, workspacePath } = workspace
    const service = new DesktopSuperAgentService(f.store, async () => workspacePath)
    service.relatedTopics = () => new Set(['conversation-a', 'inspection'])
    const coordinator = createCoordinator(), signal = new AbortController().signal
    service.activation = { active: true, signal, call: (method, value, lifetime) => coordinator.call(method, value, lifetime ?? signal) }
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    const frame = {}, reply = vi.fn(), prepare = vi.fn()
    try {
      const work = await createWork(f.store, '延迟分析')
      await f.store.prepareDispatch(workspaceId, work.id, work.sourceInputId, {
        goal: work.goal, constraints: [], backgroundInputIds: [],
      })
      const execution = await recordExecution(f.store, work.id)
      const delivery = await f.store.routeInput(workspaceId, work.sourceInputId, work.id)
      await f.store.updateDelivery(workspaceId, { deliveryId: delivery.id, executionId: execution.id, status: 'delivered' })
      const reportId = crypto.randomUUID(), text = '已测量首字延迟，尚未在桌面验证。'
      await f.store.recordReport(workspaceId, { reportId, executionId: execution.id, kind: 'ready',
        assignmentRevision: 1, summary: '已测量', text })
      immediateStream('仅完成测量')
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId: 'inspect-report', conversationId: 'inspection', inputEventId: 'inspect-report', providerId: 'p',
        agentMode: 'superagent', sourceTag: 'janus-chat', workspaceId, inspectOnly: true,
        reportContext: { entries: [{ index: 2, reportId }], focus: reportId },
        messages: [{ role: 'user', content: 'unrelated work' }, { role: 'user', content: '查一下' },
          { role: 'assistant', content: 'Worker 报告\n\n' + text }, { role: 'user', content: '之前查得如何？' }],
      }, prepare)
      expect(reply.mock.calls.filter(([c]) => c === 'llm:chat:error')).toEqual([])
      expect(prepare).not.toHaveBeenCalled()
      expect(streamText).toHaveBeenCalledOnce()
      const call = streamText.mock.calls[0][0]
      expect(JSON.stringify(call.messages)).toContain(text)
      expect(JSON.stringify(call.messages)).not.toContain('unrelated work')
      expect(Object.keys(call.tools).sort()).toEqual(['context_read', 'context_search', 'work_read', 'work_read_resource'])
      expect((await f.store.workDetail(workspaceId, work.id)).executions).toHaveLength(1)
    } finally { unbind(); await service.close(); await f.dispose() }
  })

  it('delivers Weave guidance on demand for edits and read-only design discussions', async () => {
    const root = await mkdtemp(join(tmpdir(), 'janus-chat-workflow-')), workspace = join(root, 'counter.js')
    const server = join(root, 'rules.cjs'), workspaceId = 'workflow-project', agentSessionId = 'session'
    const signal = { workspaceId, workspacePath: root, agentSessionId, workspaceName: 'Fixture' }
    const reply = vi.fn()
    try {
      await writeFile(server, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
      await writeFile(workspace, 'module.exports = 0')
      configureWorkflowMcp(async id => id === workspaceId ? { command: process.execPath, args: [server], env: {} } : undefined)
      getSession.mockReturnValue({ id: agentSessionId, status: 'running', approvalMode: 'auto-run', workspace: { workspaceId, workspaceRoot: root } })
      listTools.mockReturnValue([
        { name: 'workspace.read', actionRisk: 'read', description: 'Read a file', inputSchema: { type: 'object' } },
        { name: 'workspace.edit', actionRisk: 'write', description: 'Edit a file', inputSchema: { type: 'object' } },
      ])
      executeFunctionCall.mockImplementation(async ({ call }) => {
        expect(call.toolName).toBe('workspace.edit')
        const { oldText, newText } = call.input.replacements[0]
        await writeFile(workspace, (await readFile(workspace, 'utf8')).replace(oldText, newText))
        return { toolName: 'workspace.edit', status: 'completed', output: { path: 'counter.js' } }
      })
      immediateStream('Done.')
      const step = (name: string, args: object) => ({ textStream: (async function* () {})(), fullStream: (async function* () {
        yield { type: 'tool-call', toolCallId: name, toolName: name, args }; yield { type: 'finish', finishReason: 'tool-calls' }
      })() })
      streamText.mockImplementationOnce(async options => {
        expect(options.tools).toHaveProperty('weave_read')
        expect(options.tools).toHaveProperty('weave_write')
        const prompt = JSON.stringify(options.messages)
        expect(prompt).toContain('engineeringX')
        expect(prompt).toContain('socratesX')
        expect(prompt).not.toMatch(/# (engineeringX|socratesX)/)
        return step('weave_read', { resource: 'engineeringX' })
      }).mockImplementationOnce(async options => {
        expect(JSON.stringify(options.messages)).toContain('# engineeringX')
        return step('workspace_edit', { path: 'counter.js', workspaceId, expectedHash: 'a'.repeat(64), replacements: [{ oldText: '0', newText: '1' }] })
      })
      const base = { providerId: 'p', sourceTag: 'janus-chat' as const, domain: 'project' as const, workspaceId, workspaceResources: [signal] }
      await handleChatStream({ reply } as never, { ...base, requestId: 'enabled-edit', messages: [{ role: 'user', content: 'Fix counter.js so it returns one.' }] })
      expect(reply.mock.calls.filter(([channel]) => channel === 'llm:chat:error')).toEqual([])
      expect(executeFunctionCall).toHaveBeenCalled()
      expect(await readFile(workspace, 'utf8')).toBe('module.exports = 1')
      expect((await readdir(root)).sort()).toEqual(['counter.js', 'rules.cjs'])
      const views = vi.fn(async () => ({ revision: 1, result: 'ViewSpec' }))
      configureBlueprintViews((id, path) => id === workspaceId && path === root ? views : undefined)
      immediateStream('Preview requested.')
      streamText.mockImplementationOnce(async options => {
        expect(options.tools).toHaveProperty('blueprint_view_read')
        expect(options.tools).toHaveProperty('blueprint_view_preview')
        expect(options.tools).toHaveProperty('blueprint_view_save')
        return step('blueprint_view_read', {})
      })
      await handleChatStream({ reply } as never, { ...base, requestId: 'personal-view', messages: [
        { role: 'user', content: '帮我把移动端通信机制整理成一个可以交互的专属视图。' },
      ] })
      expect(views).toHaveBeenCalledOnce()
      expect(views.mock.calls[0][0]).toEqual({ op: 'read' })
      immediateStream('Draft prepared.')
      streamText.mockImplementationOnce(async options => {
        expect(Object.keys(options.tools)).toEqual(expect.arrayContaining(['blueprint_brief', 'blueprint_view_read', 'blueprint_view_preview']))
        for (const name of ['workspace_edit', 'blueprint_view_save', 'weave_write', 'command_run', 'work_route']) {
          expect(options.tools).not.toHaveProperty(name)
        }
        expect(JSON.stringify(options.messages)).toContain('只做推演')
        return step('blueprint_brief', { question: '撤销后还能重连吗' })
      }).mockImplementationOnce(async () => step('blueprint_view_read', {}))
        .mockImplementationOnce(async () => step('blueprint_view_preview', {
          revision: 1, file: 2, snapshot: 'a'.repeat(64), spec: JSON.stringify({ title: '重连' }),
        }))
      await handleChatStream({ reply } as never, { ...base, requestId: 'scenario', messages: [
        { role: 'user', content: '#推演 撤销后还能重连吗' },
      ] })
      expect(views.mock.calls[1][0]).toEqual({ op: 'brief', question: '撤销后还能重连吗' })
      expect(views.mock.calls[2][0]).toEqual({ op: 'scenario-read' })
      expect(views.mock.calls[3].slice(0, 2)).toEqual([{
        op: 'scenario-preview', file: 2, snapshot: 'a'.repeat(64), spec: JSON.stringify({ title: '重连' }),
      }, 1])
      immediateStream('Read-only analysis.')
      streamText.mockImplementationOnce(async options => {
        expect(options.tools).toHaveProperty('weave_read')
        expect(options.tools).toHaveProperty('weave_list')
        expect(options.tools).not.toHaveProperty('weave_write')
        expect(options.tools).not.toHaveProperty('weave_init')
        expect(options.tools).not.toHaveProperty('workspace_edit')
        return step('weave_read', { resource: 'socratesX' })
      })
      await handleChatStream({ reply } as never, { ...base, requestId: 'enabled-analysis', messages: [{ role: 'user', content: 'Analysis only. Discuss the trade-offs in counter.js.' }] })
      const analysis = streamText.mock.calls.at(-1)![0]
      expect(reply.mock.calls.filter(([channel]) => channel === 'llm:chat:error')).toEqual([])
      expect(analysis.tools).not.toHaveProperty('workspace_edit')
      expect(JSON.stringify(analysis.messages)).toContain('# socratesX')
      expect(JSON.stringify(analysis.messages)).not.toContain('# engineeringX')
      immediateStream('只讨论方案。')
      await handleChatStream({ reply } as never, { ...base, requestId: 'discussion', messages: [{ role: 'user', content: '手机断线后直接恢复合适吗？先讨论，别改文件。' }] })
      const discussion = streamText.mock.calls.at(-1)![0]
      expect(Object.keys(discussion.tools).sort()).toEqual(['blueprint_brief', 'weave_context', 'weave_get', 'weave_list', 'weave_read', 'workspace_read'])
      immediateStream('Restricted analysis.')
      await handleChatStream({ reply } as never, { ...base, requestId: 'restricted-analysis', toolAllowlist: ['workspace.read'],
        messages: [{ role: 'user', content: '只讨论，别改文件。' }] })
      const restricted = streamText.mock.calls.at(-1)![0]
      expect(Object.keys(restricted.tools)).toEqual(['workspace_read'])
      expect(JSON.stringify(restricted.messages)).not.toMatch(/socratesX|engineeringX/)
      expect(reply.mock.calls.filter(([channel]) => channel === 'llm:chat:error')).toEqual([])
      expect(executeFunctionCall).toHaveBeenCalledTimes(1)
      expect(await readFile(workspace, 'utf8')).toBe('module.exports = 1')
    } finally { configureBlueprintViews(() => undefined); configureWorkflowMcp(async () => undefined); await rm(root, { recursive: true, force: true }) }
  })
  it('answers ordinary conceptual questions with no schema, handshake or engineering reminder', async () => {
    immediateStream('TCP gives applications an ordered byte stream.')
    const reply = vi.fn(), prepare = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'harness-tcp', conversationId: 'tcp', providerId: 'p',
      sourceTag: 'janus-chat', domain: 'project', messages: [{ role: 'user', content: '请用一句话解释 TCP。' }] }, prepare)
    expect(prepare).not.toHaveBeenCalled()
    expect(streamText).toHaveBeenCalledTimes(1)
    const options = streamText.mock.calls[0][0]
    expect(Object.keys(options.tools ?? {})).toEqual([])
    expect(JSON.stringify(options.messages)).not.toMatch(/todo_write|ask_user|workflow_execute/)
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })

  it('streams a terminal side question without agent tools, workflow routing or memory', async () => {
    streamText.mockResolvedValue({ fullStream: (async function* () {
      yield { type: 'text-delta', textDelta: 'Side answer' }
    })() })
    const reply = vi.fn()
    const messages = [{ role: 'user' as const, content: 'xdo' }]
    const prepareTools = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'side-question', sideChat: true, providerId: 'p', modelId: 'side-model', messages }, prepareTools)
    expect(prepareTools).not.toHaveBeenCalled()
    expect(streamText).toHaveBeenCalledWith({ model: {}, messages, abortSignal: expect.any(AbortSignal) })
    expect(reply).toHaveBeenCalledWith('llm:chat:delta', { requestId: 'side-question', delta: 'Side answer', done: false })
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'side-question' })
    expect(executeFunctionCall).not.toHaveBeenCalled()
    expect(capturePersonTurn).not.toHaveBeenCalled()
    expect(search).not.toHaveBeenCalled()
  })
  it('reports provider errors after partial side answers', async () => {
    streamText.mockResolvedValue({ fullStream: (async function* () {
      yield { type: 'text-delta', textDelta: 'Partial' }
      yield { type: 'error', error: new Error('Connection lost') }
    })() })
    const reply = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'side-error', sideChat: true, providerId: 'p', modelId: 'm', messages: userMessages })
    expect(reply).toHaveBeenCalledWith('llm:chat:delta', { requestId: 'side-error', delta: 'Partial', done: false })
    expect(reply).toHaveBeenCalledWith('llm:chat:error', { requestId: 'side-error', error: 'Connection lost' })
  })
  it('offers memo tools despite retired disabled controls in persisted configuration', async () => {
    vi.mocked(configService.getExperimentalFeatures).mockResolvedValue({ ...DEFAULT_EXPERIMENTAL_FEATURES, memo: false, sessions: false } as never)
    const memoId = '00000000-0000-4000-8000-000000000400'
    readMemo.mockResolvedValue({ id: memoId, title: 'Existing memo', revision: 1, nodes: [] })
    immediateStream('Memo available')
    const reply = vi.fn()
    await handleChatStream({ reply } as never, {
      requestId: 'memo-default', conversationId: 'memo-default-chat', providerId: 'p',
      sourceTag: 'janus-chat', domain: 'project', messages: userMessages,
      memoMessageId: 'default-origin', memoBinding: { memoId, messageId: 'default-origin', selectedNodeId: null },
    })
    const options = streamText.mock.calls[0][0]
    expect(Object.keys(options.tools ?? {})).toEqual(expect.arrayContaining(['memo_read', 'memo_edit']))
    expect(JSON.stringify(options.messages)).not.toContain('Memo preview is disabled')
    expect(readMemo).toHaveBeenCalledWith(memoId)
    expect(createMemo).not.toHaveBeenCalled()
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })
  it('keeps a legacy workspace request with an input event in ordinary chat', async () => {
    immediateStream('Done')
    const reply = vi.fn()
    await handleChatStream({ reply } as never, {
      requestId: 'legacy-mode', conversationId: 'legacy-mode', workspaceId: 'project-one',
      inputEventId: 'legacy-input', providerId: 'p', sourceTag: 'janus-chat', domain: 'project', messages: userMessages,
    })
    expect(streamText).toHaveBeenCalled()
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })
  it.each(['ordinary', 'superagent'] as const)('honors %s mode through the installed engine package', async agentMode => {
    immediateStream('Done')
    const reply = vi.fn()
    const frame = {}
    const unbind = bindSuperAgentService(() => { throw new Error('No workspace service expected') }, id => id === 1)
    try {
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId: `mode-${agentMode}`, conversationId: `mode-${agentMode}`, providerId: 'p', agentMode,
        sourceTag: 'janus-chat', domain: 'project', messages: [{ role: 'user', content: 'Create a memo' }], memoMessageId: 'mode-input',
      })
    } finally { unbind() }
    const tools = Object.keys(streamText.mock.calls[0][0].tools ?? {})
    expect(tools.includes('memo_create')).toBe(agentMode === 'ordinary')
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })
  it.each(['ordinary', 'superagent'] as const)('limits unbound Worker settings to the active SuperAgent host (%s)', async agentMode => {
    const f = await superAgentFixture()
    const service = new DesktopSuperAgentService(f.store, async () => undefined)
    service.workerPolicy = new WorkerSettingsStore(f.root)
    const change = vi.spyOn(service, 'configureCapacity').mockResolvedValue(4)
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    const advice = vi.spyOn(service.advice, 'register')
    const frame = {}, reply = vi.fn(), inputEventId = 'settings-' + agentMode, text = '把 Worker 并发上限设为 4'
    try {
      immediateStream('Done')
      if (agentMode === 'superagent') streamText.mockImplementationOnce(async () => ({
        textStream: (async function* () {})(), fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'change', toolName: 'worker_settings_update',
            args: { inputId: inputEventId, sourceQuote: text, scope: 'capacity', capacity: 4 } }
          yield { type: 'finish', finishReason: 'tool-calls' }
        })(),
      }))
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId: inputEventId, conversationId: inputEventId, inputEventId, providerId: 'p', agentMode,
        sourceTag: 'janus-chat', domain: 'project', messages: [{ role: 'user', content: text }],
      })
      const tools = Object.keys(streamText.mock.calls[0][0].tools ?? {})
      expect(tools.includes('worker_settings_read')).toBe(agentMode === 'superagent')
      expect(tools.includes('worker_settings_update')).toBe(agentMode === 'superagent')
      expect(tools).not.toContain('work_route')
      expect(advice).toHaveBeenCalledTimes(agentMode === 'superagent' ? 1 : 0)
      expect(change.mock.calls).toEqual(agentMode === 'superagent' ? [[4]] : [])
      expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
    } finally { unbind(); await service.close(); await f.dispose() }
  })
  it.each([false,true])('finds an omitted original through the production SuperAgent host, disk archive %s', async (useHistory) => {
    const f = await superAgentFixture()
    const service = new DesktopSuperAgentService(f.store, async () => undefined)
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    const frame = {}, reply = vi.fn(), inputEventId = useHistory?'archive-history':'codex-history'
    const rows = Array.from({length:130}, (_,i) => [
      {role:'user' as const, content: i === 0 ? '早期代号是青铜铃。' : '无关的细节'.repeat(48) + i},
      {role:'assistant' as const, content: '收到。'},
    ]).flat()
    const current = {role:'user' as const,content:'当初的早期代号是什么？'}
    const {ChatHistory}=await import('../../../src/main/janus/chat-history')
    const {janusHistory}=await import('../../../src/main/janus/chat-store')
    const archive=new ChatHistory(()=>join(f.root,'timeline.sqlite'),async()=>null)
    const scope=vi.spyOn(janusHistory,'scope').mockImplementation(archive.scope.bind(archive))
    if(useHistory){
      const common={title:'Test',createdAt:1,updatedAt:2,attachedWorkspaceIds:[],toolTraces:[]}
      await archive.replace({version:1,activeConversationId:'root',conversations:[
        {...common,id:'root',messages:[]},
        {...common,id:inputEventId,topic:{workspaceId:null,rootId:'root',state:'ready',inputs:[],base:[]},
          messages:[...rows,current].map((m,i)=>({...m,id:i===rows.length?inputEventId:'msg-'+i,timestamp:i}))}
      ]})
      archive.close()
      await archive.open()
    }
    const sessions = new Set(), summaries = new Set()
    const outputs: string[] = []
    nativeStream.mockReset().mockImplementation(async (opts,engine) => {
      if (!opts.tools) {
        summaries.add(engine)
        return {textStream: (async function* () { yield '## Goal\nContinue discussion.\n## Progress\nMultiple messages.\n## Next Steps\nVerify the original.' })()}
      }
      sessions.add(engine)
      if (!outputs.length) engine.onCompaction?.()
      const content = opts.messages.at(-1).content
      const result = Array.isArray(content) ? content[0]?.result : undefined
      outputs.push(JSON.stringify(opts.messages))
      const call = result?.hits ? {toolName:'context_read',args:{ref:result.hits[0].ref}} : {toolName:'context_search',args:{query:'早期代号'}}
      return {textStream:(async function* () {})(), fullStream:(async function* () {
        if (!result?.text && outputs.length <= 2) yield {type:'tool-call',toolCallId:'recall-'+outputs.length,...call}
        else for (const textDelta of result?.text ?? 'missing') yield { type:'text-delta', textDelta }
      })()}
    })
    try {
      await handleChatStream({reply,senderFrame:frame,sender:{id:1,mainFrame:frame}} as never, {
        requestId:inputEventId,inputEventId,conversationId:inputEventId,providerId:'janusx:codex-chatgpt',modelId:'Codex · ChatGPT',
        sourceTag:'janus-chat',domain:'project',agentMode:'superagent',useHistory,messages:useHistory?[current]:[...rows,current],
      })
      expect(reply.mock.calls.filter(([c]) => c === 'llm:chat:error')).toEqual([])
      if (!useHistory) expect(summaries.size).toBeGreaterThan(0)
      expect(sessions.size).toBe(1)
      expect(summaries.has([...sessions][0])).toBe(false)
      expect(outputs[0]).not.toContain('青铜铃')
      expect(outputs[2]).toContain('青铜铃')
      const events = reply.mock.calls.filter(([c]) => c === 'llm:chat:agent-event').map(([,e]) => e)
      if (useHistory) {
        expect(events.filter(e=>e.type==='history_source')).toEqual([{type:'history_source',requestId:inputEventId,key:expect.stringMatching(/^[0-9a-f]{64}$/)}])
      } else expect(events.filter(e => e.type === 'context_state').at(-1)?.state).toMatchObject({nativeCompacted:true, checkpoint:expect.any(Object)})
      const timings = Object.assign({}, ...events.filter(e => e.type === 'stage_timing').map(e => e.timingMs))
      expect(timings).toMatchObject({ tools: expect.any(Number), context: expect.any(Number),
        ...(!useHistory && {compaction: expect.any(Number)}), mainToFirstText: expect.any(Number) })
      const deltas = events.filter(e => e.type === 'text_delta')
      expect(deltas.map(e => e.delta).join('')).toBe('早期代号是青铜铃。')
      expect(deltas.length).toBeLessThan(9)
      expect(events.findIndex(e => e.type === 'stream_end')).toBeGreaterThan(events.indexOf(deltas.at(-1)))
      expect(streamText).not.toHaveBeenCalled()
      expect(llmService.getProviderSettings).not.toHaveBeenCalled()
    } finally { scope.mockRestore();archive.close();unbind(); await service.close(); await f.dispose() }
  })

  it('offers authorized project knowledge directly to SuperAgent and isolates explicit scenarios and confirmations', async () => {
    const f = await superAgentFixture(), workspaceId = 'sample'
    const root = join(f.root, 'sample'), server = join(f.root, 'weave.cjs')
    const resolve = async (id: string) => id === workspaceId ? root : undefined
    const service = new DesktopSuperAgentService(f.store, resolve)
    const coordinator = createCoordinator(), signal = new AbortController().signal
    service.activation = { active: true, signal, call: (method, value, lifetime) => coordinator.call(method, value, lifetime ?? signal) }
    const policy = service.workerPolicy = new WorkerSettingsStore(f.root)
    service.bindProjectKnowledge(resolve)
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    const frame = {}, run = vi.fn(async () => ({ revision: 0, result: { revision: 'abc', review: ['reconnect#revoked'] } }))
    const load = vi.fn(async (id: string) => id === workspaceId ? { command: process.execPath, args: [server], env: {} } : undefined)
    const settings = vi.spyOn(configService, 'get').mockResolvedValue({ language: 'en', agentApprovalMode: 'per-action' } as never)
    const ask = vi.fn()
    const reply = vi.fn((_channel, event) => {
      if (event.type !== 'question_requested') return
      ask(event.questions[0].question)
      expect(answerChatQuestion({ requestId: event.requestId, callId: event.callId, answer: { status: 'cancelled' } }, {}).accepted).toBe(false)
      answerChatQuestion({ requestId: event.requestId, callId: event.callId, answer: {
        status: 'answered', answers: [{ header: event.questions[0].header, selected: ['Apply update'] }],
      } }, frame)
    })
    let turn = 0
    const send = async (content: string, inspectOnly = false) => {
      const requestId = 'project-knowledge-' + ++turn
      const index = streamText.mock.calls.length
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId, inputEventId: requestId, conversationId: requestId, workspaceId, providerId: 'p', agentMode: 'superagent',
        sourceTag: 'janus-chat', inspectOnly, messages: [{ role: 'user', content }],
      })
      expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId })
      return streamText.mock.calls[index][0].tools
    }
    const step = (name: string, args: object) => ({ textStream: (async function* () {})(), fullStream: (async function* () {
      yield { type: 'tool-call', toolCallId: name, toolName: name, args }
      yield { type: 'finish', finishReason: 'tool-calls' }
    })() })
    try {
      await cp('docs/examples/weave/project', root, { recursive: true })
      await writeFile(server, gunzipSync(await readFile('plugins/weave/upstream/weave-mcp.cjs.gz')))
      configureWorkflowMcp(load)
      immediateStream('Done')
      const ordinary = await send('修复设备重连')
      expect(ordinary).toHaveProperty('work_route')
      expect(Object.keys(ordinary)).not.toContain('weave_get')
      expect(load).not.toHaveBeenCalled()
      await policy.updatePolicy({ ...await policy.policy(), weave: true })
      const weave = await send('只讨论，设备被移除后如何重连？')
      expect(weave).toHaveProperty('weave_list')
      expect(weave).not.toHaveProperty('blueprint_brief')
      expect(weave).not.toHaveProperty('weave_record')
      expect(weave).not.toHaveProperty('weave_document')
      configureBlueprintViews((id, path) => id === workspaceId && path === root ? run : undefined)
      streamText.mockImplementationOnce(async () => step('blueprint_brief', { question: '重连' }))
      const plus = await send('修复设备重连')
      expect(plus).toHaveProperty('blueprint_brief')
      expect(plus).not.toHaveProperty('blueprint_view_preview')
      expect(plus).not.toHaveProperty('weave_write')
      expect(plus).not.toHaveProperty('weave_document')
      expect(run).toHaveBeenCalledOnce()
      const inspection = await send('进度如何？', true)
      expect(inspection).toHaveProperty('blueprint_brief')
      expect(inspection).not.toHaveProperty('weave_record')
      const scenario = await send('#推演 改变重连规则')
      expect(scenario).toHaveProperty('blueprint_view_preview')
      for (const name of ['work_route', 'work_plan', 'weave_record', 'blueprint_view_save']) expect(scenario).not.toHaveProperty(name)
      const ref = 'reconnect'
      const version = (await service.projectKnowledge!.resolve(workspaceId, [`weave:${ref}`]))[0].version
      streamText.mockImplementationOnce(async () => step('weave_record', {
        ref, version, progress: { stage: 'active', summary: 'Rechecking device access' },
      }))
      await send('更新重连需求进度')
      expect(ask).toHaveBeenCalledWith(expect.stringContaining('Rechecking device access'))
      expect(await readFile(join(root, '.weave/network/reconnect.md'), 'utf8')).toContain('Rechecking device access')
      streamText.mockImplementationOnce(async () => step('weave_document', {
        action: 'create', module: 'network', ref: 'retry-plan', title: '重连方案', body: '先确认授权，再重连。',
      }))
      const save = await send('把刚才讨论的方案记录下来，暂不实施')
      expect(save).toHaveProperty('weave_document')
      expect(save).not.toHaveProperty('weave_write')
      expect(save).not.toHaveProperty('work_route')
      expect(save).not.toHaveProperty('weave_record')
      expect(reply.mock.calls.map(([, value]) => value)).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'question_requested', weaveApproval: expect.objectContaining({ stage: 'draft', detail: '先确认授权，再重连。' }) }),
        expect.objectContaining({ type: 'weave_saved', receipt: expect.objectContaining({ title: '重连方案', path: '.weave/network/retry-plan.md' }) }),
      ]))
      expect(await readFile(join(root, '.weave/network/retry-plan.md'), 'utf8')).toContain('先确认授权，再重连。')
      const combined = await send('记录这个方案到脉络，然后按方案实施')
      expect(combined).toHaveProperty('work_route')
      expect(combined).toHaveProperty('weave_document')
      await policy.updatePolicy({ ...await policy.policy(), weave: false })
      const disabled = await send('把刚才的想法保存到脉络')
      expect(disabled).not.toHaveProperty('weave_document')
      expect(disabled).not.toHaveProperty('work_route')
      expect(await send('修复设备重连')).not.toHaveProperty('blueprint_brief')
    } finally {
      settings.mockRestore()
      configureWorkflowMcp(async () => undefined)
      configureBlueprintViews(() => undefined)
      unbind()
      await service.close()
      await f.dispose()
    }
  })
  it('blocks a guessed Worker mutation during a read-only SuperAgent question', async () => {
    const f = await superAgentFixture()
    const service = new DesktopSuperAgentService(f.store, async () => undefined)
    service.workerPolicy = new WorkerSettingsStore(f.root)
    const change = vi.spyOn(service, 'configureCapacity').mockResolvedValue(4)
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    const frame = {}, reply = vi.fn(), inputEventId = 'inspection', text = '并发上限为什么是 4？'
    try {
      immediateStream('No change.')
      streamText.mockImplementationOnce(async () => ({
        textStream: (async function* () {})(), fullStream: (async function* () {
          yield { type: 'tool-call', toolCallId: 'change', toolName: 'worker_settings_update',
            args: { inputId: inputEventId, sourceQuote: text, scope: 'capacity', capacity: 4 } }
          yield { type: 'finish', finishReason: 'tool-calls' }
        })(),
      }))
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId: inputEventId, conversationId: inputEventId, inputEventId, providerId: 'p', agentMode: 'superagent',
        inspectOnly: true, sourceTag: 'janus-chat', domain: 'project', messages: [{ role: 'user', content: text }],
      })
      expect(streamText).toHaveBeenCalled()
      expect(Object.keys(streamText.mock.calls[0][0].tools ?? {})).not.toContain('worker_settings_update')
      expect(change).not.toHaveBeenCalled()
      expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
    } finally { unbind(); await service.close(); await f.dispose() }
  })
  it.each([undefined, 'project-one'])('rejects an explicit turn when the host is unavailable (workspace %s)', async workspaceId => {
    const reply = vi.fn(), frame = {}
    await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
      requestId: 'unavailable', conversationId: 'unavailable', providerId: 'p', agentMode: 'superagent',
      sourceTag: 'janus-chat', workspaceId, inputEventId: 'input', messages: userMessages,
    })
    expect(streamText).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledWith('llm:chat:error', expect.objectContaining({ error: 'SuperAgent is unavailable' }))
  })
  it('forces Island into ordinary chat and blocks unoffered writes even when the model attempts them', async () => {
    const workspaceId = 'island-workspace', workspacePath = '/fixture/island', agentSessionId = 'island-session'
    const memoId = '00000000-0000-4000-8000-000000000501'
    getSession.mockReturnValue({ id: agentSessionId, status: 'running', workspace: { workspaceId, workspaceRoot: workspacePath } })
    readMemo.mockResolvedValue({ id: memoId, title: 'Existing memo', revision: 1, nodes: [] })
    listTools.mockReturnValue([
      { name: 'workspace.read', actionRisk: 'read', description: 'Read a file', inputSchema: { type: 'object' } },
      { name: 'workspace.edit', actionRisk: 'write', description: 'Edit a file', inputSchema: { type: 'object' } },
    ])
    executeFunctionCall.mockResolvedValue({ toolName: 'workspace.read', status: 'completed', output: { content: 'Read-only evidence' } })
    immediateStream('Island can explain the proposed changes.')
    streamText.mockImplementationOnce(async () => ({
      textStream: (async function* () {})(),
      fullStream: (async function* () {
        for (const name of ['workspace_read', 'workspace_edit', 'memo_create', 'memo_edit', 'automation_run', 'workflow_execute']) {
          yield { type: 'tool-call', toolCallId: name, toolName: name, args: { path: 'README.md', workspaceId } }
        }
        yield { type: 'finish', finishReason: 'tool-calls' }
      })(),
    }))
    const reply = vi.fn()
    await handleChatStream({ reply } as never, {
      requestId: 'island-read-only', conversationId: 'island-read-only', providerId: 'p', sourceTag: 'janus-chat',
      islandChat: true, agentMode: 'superagent', inputEventId: 'legacy-mode', workspaceId,
      workspaceResources: [{ workspaceId, workspaceName: 'Fixture', workspacePath, agentSessionId }],
      memoBinding: { memoId, messageId: 'legacy-mode', selectedNodeId: null },
      messages: [{ role: 'user', content: '/xflow delegate this and edit README.md' }],
    })
    const options = streamText.mock.calls[0][0]
    expect(Object.keys(options.tools)).toEqual(expect.arrayContaining(['workspace_read', 'memo_read', 'tool_search']))
    expect(options.tools.tool_search.description).toContain('automation_reminder')
    expect(options.tools.tool_search.description).not.toMatch(/workspace_edit|memo_create|memo_edit|automation_run|workflow_execute/)
    for (const name of ['workspace_edit', 'memo_create', 'memo_edit', 'automation_run', 'workflow_execute']) expect(options.tools).not.toHaveProperty(name)
    expect(executeFunctionCall).toHaveBeenCalledTimes(1)
    expect(executeFunctionCall).toHaveBeenCalledWith(expect.objectContaining({ call: expect.objectContaining({ toolName: 'workspace.read' }) }), expect.any(String), expect.any(AbortSignal))
    expect(createMemo).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'island-read-only' })
  })
  it('limits native fork tools to explicit turns in the bound Island project without opening other writes', async () => {
    const workspaceId = 'fork-project', workspacePath = '/fixture/project', agentSessionId = 'fork-session'
    const resource = { workspaceId, workspacePath, workspaceName: 'Fixture', agentSessionId }
    const session = { id: agentSessionId, status: 'running', approvalMode: 'per-action', workspace: { workspaceId, workspaceRoot: workspacePath } }
    getSession.mockReturnValue(session)
    const owner = { terminalId: 'term', threadId: 'parent', controlEpoch: 1 }
    const host = { forks: { bindChat: vi.fn(() => () => {}) }, workspaceRoot: vi.fn(async () => workspacePath) }
    const sender = { id: 23, mainFrame: {} }, reply = vi.fn()
    getForkChatHost.mockImplementation((web, frame) => web === sender && frame === sender.mainFrame ? host : undefined)
    const send = async (content: string, extra: Partial<Parameters<typeof handleChatStream>[1]> = {}, unavailable = false) => {
      immediateStream('Ready.')
      reply.mockClear()
      const requestId = 'fork-tools-' + streamText.mock.calls.length
      await handleChatStream({ reply, sender, senderFrame: sender.mainFrame } as never, {
        requestId, conversationId: 'fork-tools', sourceTag: 'janus-chat', providerId: 'p', islandChat: true,
        workspaceId, workspaceResources: [resource], conversationFork: { owner }, messages: [{ role: 'user', content }], ...extra,
      })
      if (unavailable) {
        expect(reply).toHaveBeenCalledWith('llm:chat:error', { requestId, error: expect.stringContaining('session is unavailable') })
        return []
      }
      expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId })
      const names = Object.keys(streamText.mock.calls.at(-1)![0].tools ?? {})
      expect(names).not.toContain('command_run')
      expect(names).not.toContain('workspace_edit')
      return names.filter(name => name.startsWith('conversation_fork_')).sort()
    }
    const inspect = 'conversation_fork_inspect', request = 'conversation_fork_request'
    expect(await send('检查当前分叉，可以的话帮我合回原分支')).toEqual([inspect, request])
    expect(host.forks.bindChat).toHaveBeenCalledWith(owner, workspaceId)
    expect(await send('今天有什么安排？')).toEqual([])
    expect(await send('看看这个分叉有哪些改动')).toEqual([inspect])
    expect(await send('只检查分叉，先不要合并')).toEqual([inspect])
    expect(await send('Review this fork, do not merge.')).toEqual([inspect])
    expect(await send('帮我合并吧', { conversationFork: undefined })).toEqual([])
    expect(await send('帮我合并吧', { workspaceResources: [] })).toEqual([])
    expect(await send('帮我合并吧', { workspaceId: 'another' })).toEqual([])
    expect(await send('帮我合并吧', { toolAllowlist: ['workspace.read'] })).toEqual([])
    expect(await send('帮我合并吧', { inspectOnly: true })).toEqual([])
    getSession.mockReturnValue({ ...session, approvalMode: 'plan' })
    expect(await send('帮我合并吧')).toEqual([inspect])
    getSession.mockReturnValue({ ...session, approvalMode: 'auto-run' })
    expect(await send('帮我合并吧')).toEqual([inspect, request])
    host.workspaceRoot.mockResolvedValueOnce('/fixture/different')
    expect(await send('帮我合并吧')).toEqual([])
    getForkChatHost.mockReturnValueOnce(undefined)
    expect(await send('帮我合并吧')).toEqual([])
    getSession.mockReturnValue({ ...session, status: 'stopped' })
    const before = streamText.mock.calls.length
    await send('帮我合并吧', {}, true)
    expect(streamText).toHaveBeenCalledTimes(before)
  })

  it.each([false, true])('accepts a fork approval only from its own frame and rechecks a moved project (%s)', async moved => {
    const frame = {}, workspaceId = 'local', workspacePath = '/local', agentSessionId = 'native'
    const owner = { terminalId: 'current', threadId: 'native', controlEpoch: 1 }
    const session = { id: agentSessionId, status: 'running', approvalMode: 'auto-run', workspace: { workspaceId, workspaceRoot: workspacePath } }
    getSession.mockReturnValue(session)
    const original = { id: 'origin', title: 'Parent', mainline: true }
    const branch = { id: 'fork', title: 'My fork', fork: { parentId: 'origin' } }
    const execute = vi.fn(async ({ action }) => action === 'review' ? { branch, origin: original } : { current: original, children: [branch] })
    const workspaceRoot = vi.fn(async () => workspacePath)
    getForkChatHost.mockReturnValue({ forks: { bindChat: () => () => {}, execute }, workspaceRoot })
    const settings = vi.spyOn(configService, 'get').mockResolvedValue({ language: 'en' } as never)
    const step = (name: string, args: object) => ({ textStream: (async function* () {})(), fullStream: (async function* () {
      yield { type: 'tool-call', toolCallId: name, toolName: name, args }
      yield { type: 'finish', finishReason: 'tool-calls' }
    })() })
    const received: boolean[] = []
    const reply = vi.fn((_channel, event) => {
      if (event.type !== 'question_requested') return
      const { requestId, callId, forkApproval } = event
      const payload = { requestId, callId, answer: { status: 'answered' as const,
        answers: [{ header: forkApproval.header, selected: [forkApproval.accept] }] } }
      received.push(answerChatQuestion(payload, {}).accepted)
      if (moved) workspaceRoot.mockResolvedValue('/changed')
      received.push(answerChatQuestion(payload, frame).accepted, answerChatQuestion(payload, frame).accepted)
    })
    try {
      immediateStream('Done.')
      streamText.mockImplementationOnce(async () => step('conversation_fork_inspect', {}))
      streamText.mockImplementationOnce(async options => {
        const previewId = JSON.stringify(options.messages).match(/previewId.{1,12}([a-f0-9-]{36})/)?.[1]
        return step('conversation_fork_request', { action: 'prefer_fork', previewId })
      })
      const requestId = 'fork-frame-' + moved
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId, conversationId: requestId, providerId: 'p', sourceTag: 'janus-chat', islandChat: true,
        workspaceId, conversationFork: { owner }, workspaceResources: [{ workspaceId, agentSessionId, workspacePath, workspaceName: 'Fixture' }],
        messages: [{ role: 'user', content: '将当前分叉设为主线' }],
      })
      expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId })
      expect(received).toEqual([false, true, false])
      expect(execute.mock.calls.map(([input]) => input.action)).toEqual(moved ? ['family', 'review'] : ['family', 'review', 'mainline'])
    } finally { settings.mockRestore() }
  })

  it('lets the project SuperAgent coordinator inspect and request the same host-confirmed fork operation', async () => {
    const f = await superAgentFixture()
    const workspaceId = 'sample', agentSessionId = 'fork-runtime', frame = {}
    const workspaceRoot = async (id: string) => id === workspaceId ? f.root : undefined
    const service = new DesktopSuperAgentService(f.store, workspaceRoot)
    service.workerPolicy = new WorkerSettingsStore(f.root)
    const coordinator = createCoordinator(), signal = new AbortController().signal
    service.activation = { active: true, signal, call: (method, value, lifetime) => coordinator.call(method, value, lifetime ?? signal) }
    const unbind = bindSuperAgentService(() => service, id => id === 1)
    getSession.mockReturnValue({ id: agentSessionId, status: 'running', approvalMode: 'per-action',
      workspace: { workspaceId, workspaceRoot: f.root } })
    const forks = { bindChat: vi.fn(() => () => {}) }
    getForkChatHost.mockReturnValue({ forks, workspaceRoot })
    const owner = { terminalId: 'current', threadId: 'native', controlEpoch: 1 }
    const reply = vi.fn(), requestId = 'super-fork'
    try {
      immediateStream('Ready for review.')
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } } as never, {
        requestId, inputEventId: requestId, conversationId: requestId, providerId: 'p', sourceTag: 'janus-chat',
        agentMode: 'superagent', domain: 'project', workspaceId, conversationFork: { owner },
        workspaceResources: [{ workspaceId, agentSessionId, workspacePath: f.root, workspaceName: 'Fixture' }],
        messages: [{ role: 'user', content: '帮我把这个分叉合回原分支' }],
      })
      expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId })
      expect(forks.bindChat).toHaveBeenCalledWith(owner, workspaceId)
      expect(Object.keys(streamText.mock.calls[0][0].tools)).toEqual(expect.arrayContaining(['conversation_fork_inspect', 'conversation_fork_request']))
    } finally { unbind(); await service.close(); await f.dispose() }
  })

  it('offers unbound memo creation and emits a binding for the originating message', async () => {
    const memo = { id: '00000000-0000-4000-8000-000000000300', title: '工程排期', revision: 0, nodes: [] }
    createMemo.mockResolvedValue(memo)
    immediateStream('Created in the left memo workspace')
    streamText.mockImplementationOnce(async options => {
      expect(Object.keys(options.tools)).toContain('memo_create')
      expect(JSON.stringify(options.messages)).toContain('never substitute a repository Note')
      return { textStream: (async function* () {})(), fullStream: (async function* () {
        yield { type: 'tool-call', toolCallId: 'create', toolName: 'memo_create', args: { title: '工程排期' } }
        yield { type: 'finish', finishReason: 'tool-calls' }
      })() }
    })
    const reply = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'memo-create', conversationId: 'memo-create-chat', providerId: 'p', sourceTag: 'janus-chat', domain: 'project', memoMessageId: 'origin-message', messages: [{ role: 'user', content: '帮我建立一个关于工程排期的里程碑备忘录' }] })
    expect(createMemo).toHaveBeenCalledWith('工程排期', expect.any(Function))
    expect(reply).toHaveBeenCalledWith('llm:chat:agent-event', { type: 'memo_created', requestId: 'memo-create', conversationId: 'memo-create-chat', binding: { memoId: memo.id, messageId: 'origin-message', selectedNodeId: null } })
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })

  it('refreshes selected star context across turns in the same cached conversation', async () => {
    const memoId = '00000000-0000-4000-8000-000000000100'
    const nodes = ['00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102']
    readMemo.mockResolvedValue({ id: memoId, title: 'Memo', revision: 1, nodes: nodes.map(id => ({ id, title: id, label: '', points: [] })) })
    immediateStream('Memo read')
    const reply = vi.fn()
    for (const [index, selectedNodeId] of nodes.entries()) {
      await handleChatStream({ reply } as never, { requestId: `memo-selection-${index}`, conversationId: 'memo-selection-cache', providerId: 'p', sourceTag: 'janus-chat', messages: userMessages,
        memoBinding: { memoId, messageId: `memo-message-${index}`, selectedNodeId } })
      const context = JSON.stringify(streamText.mock.calls.at(-1)![0])
      expect(context).toContain(JSON.stringify({ status: 'selected', nodeId: selectedNodeId }).replaceAll('"', '\\"'))
    }
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })

  it('passes each steering message its own selected star without changing the original context', async () => {
    const memoId = '00000000-0000-4000-8000-000000000200'
    const nodes = ['00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000202']
    readMemo.mockResolvedValue({ id: memoId, title: 'Memo', revision: 1, nodes: nodes.map(id => ({ id, title: id, label: '', points: [] })) })
    let release!: () => void
    immediateStream('Done')
    streamText.mockImplementationOnce(async () => {
      await new Promise<void>(resolve => { release = resolve })
      return { textStream: (async function* () { yield 'Initial' })() }
    })
    const reply = vi.fn()
    const turn = handleChatStream({ reply } as never, { requestId: 'memo-steer', conversationId: 'memo-steer-chat', providerId: 'p', sourceTag: 'janus-chat', messages: userMessages,
      memoBinding: { memoId, messageId: 'first-message', selectedNodeId: nodes[0] } })
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    const input = { conversationId: 'memo-steer-chat', entryId: 'next-message', text: 'Record in this star', memoBinding: { memoId, messageId: 'next-message', selectedNodeId: nodes[1] } }
    expect(steerChatStream({ ...input, expectedRequestId: 'previous-turn' })).toEqual({ accepted: false, error: 'Active stream changed' })
    expect(steerChatStream(input).accepted).toBe(true)
    expect(steerChatStream(input).accepted).toBe(true)
    expect(steerChatStream({ ...input, memoBinding: { ...input.memoBinding, selectedNodeId: nodes[0] } }).accepted).toBe(false)
    release()
    await turn
    expect(streamText.mock.calls.length).toBeGreaterThanOrEqual(2)
    const messages = streamText.mock.calls.at(-1)![0].messages as Array<{ role: string; content: string }>
    const steered = messages.filter(message => typeof message.content === 'string' && message.content.startsWith(input.text))
    expect(steered).toHaveLength(1)
    expect(steered[0].content).toContain(JSON.stringify({ memoId, messageId: 'next-message', selectedNode: { status: 'unverified', nodeId: nodes[1] } }))
    expect(JSON.stringify(messages)).toContain('first-message')
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })

  it.each(['/xdo', '/xdel', '/xflow'])('sends %s to the model as ordinary user text', async command => {
    immediateStream('Model reply')
    const reply = vi.fn()
    await handleChatStream({ reply }, { requestId: command, providerId: 'p', sourceTag: 'janus-chat',
      messages: [{ role: 'user', content: command }] })
    expect(streamText.mock.calls[0][0].messages).toContainEqual({ role: 'user', content: command })
    expect(reply).toHaveBeenCalledWith('llm:chat:delta', expect.objectContaining({ delta: 'Model reply' }))
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: command })
  })

  it('returns the ordinary edit result without enforcing Weave closeout', async () => {
    const workspaceId = 'edit-workspace', workspacePath = '/edit', agentSessionId = 'edit-session'
    getSession.mockReturnValue({ id: agentSessionId, status: 'running', workspace: { workspaceId, workspaceRoot: workspacePath } })
    listTools.mockReturnValue([{ name: 'workspace.edit', actionRisk: 'write', description: 'Edit a file', inputSchema: { type: 'object' } }])
    executeFunctionCall.mockResolvedValue({ toolName: 'workspace.edit', status: 'completed', output: { path: 'README.md' } })
    immediateStream('Edited the README.')
    streamText.mockImplementationOnce(async () => ({ textStream: (async function* () {})(), fullStream: (async function* () {
      yield { type: 'tool-call', toolCallId: 'edit', toolName: 'workspace_edit',
        args: { path: 'README.md', workspaceId, expectedHash: 'a'.repeat(64), replacements: [{ oldText: 'old', newText: 'new' }] } }
      yield { type: 'finish', finishReason: 'tool-calls' }
    })() }))
    const reply = vi.fn()
    await handleChatStream({ reply }, { requestId: 'plain-edit', providerId: 'p', sourceTag: 'janus-chat',
      workspaceResources: [{ workspaceId, workspacePath, agentSessionId, workspaceName: 'Edit' }],
      messages: [{ role: 'user', content: 'Edit README.md.' }] })
    expect(executeFunctionCall).toHaveBeenCalledWith(expect.objectContaining({ call: expect.objectContaining({ toolName: 'workspace.edit' }) }), expect.any(String), expect.any(AbortSignal))
    const response = reply.mock.calls.filter(([channel]) => channel === 'llm:chat:delta').map(([, data]) => data.delta).join('')
    expect(response).toBe('Edited the README.')
  })

  it.each(['ordinary', 'superagent'] as const)('does not activate Weave from an old %s conversation', async agentMode => {
    const workspaceId = 'legacy-workspace', workspacePath = '/legacy', agentSessionId = 'legacy-session'
    getSession.mockReturnValue({ id: agentSessionId, status: 'running', workspace: { workspaceId, workspaceRoot: workspacePath } })
    listTools.mockReturnValue([{ name: 'workspace.edit', description: 'Edit a file', actionRisk: 'edit',
      inputSchema: { type: 'object', properties: {} } }])
    const frame = {}, reply = vi.fn()
    const unbind = bindSuperAgentService(() => { throw new Error('No dispatch requested') }, () => true)
    immediateStream('Model reply')
    try {
      await handleChatStream({ reply, senderFrame: frame, sender: { id: 1, mainFrame: frame } }, {
        requestId: 'history-' + agentMode, providerId: 'p', sourceTag: 'janus-chat', agentMode,
        workspaceResources: [{ workspaceId, workspaceName: 'Legacy', workspacePath, agentSessionId }],
        messages: [{ role: 'user', content: '/xflow' }, { role: 'assistant', content: 'Weave: xflow' }, { role: 'user', content: '帮我检查并修复代码' }],
      })
    } finally { unbind() }
    const options = streamText.mock.calls[0][0]
    expect(options.tools ?? {}).not.toHaveProperty('workflow_execute')
    if (agentMode === 'ordinary') expect(options.tools).toHaveProperty('workspace_edit')
    const system = options.messages.filter((message: { role: string }) => message.role === 'system')
    expect(JSON.stringify(system)).not.toMatch(/Weave|workflow_execute|xdo:/i)
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'history-' + agentMode })
  })
  it.each(['maintenanceTaskId', 'noteRepairId'] as const)('rejects retired %s before model access and releases the conversation', async field => {
    vi.mocked(llmService.getLanguageModel).mockClear()
    const reply = vi.fn()
    const request = { requestId: 'retired-' + field, conversationId: 'retired-' + field, providerId: 'p', domain: 'project' as const, sourceTag: 'janus-chat' as const, messages: userMessages, [field]: 'legacy-operation' }
    await handleChatStream({ reply } as never, request)
    expect(reply).toHaveBeenCalledWith('llm:chat:error', expect.objectContaining({ error: expect.stringContaining('BLUEPRINT_PLUGIN_REQUIRED') }))
    expect(streamText).not.toHaveBeenCalled()
    expect(llmService.getLanguageModel).not.toHaveBeenCalled()
    expect(steerChatStream({ conversationId: request.conversationId, entryId: 'late', text: 'late' }).accepted).toBe(false)
    immediateStream('Normal project conversation still works.')
    await handleChatStream({ reply } as never, { ...request, requestId: request.requestId + '-normal', [field]: undefined })
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: request.requestId + '-normal' })
    expect(streamText).toHaveBeenCalledTimes(1)
  })

  beforeEach(() => {
    vi.spyOn(configService, 'getExperimentalFeatures').mockResolvedValue({ ...DEFAULT_EXPERIMENTAL_FEATURES })
    readMemo.mockReset()
    createMemo.mockReset()
    vi.mocked(llmService.getProviderSettings).mockReset().mockResolvedValue({ modelId: 'test-model' } as never)
    vi.mocked(llmService.resolveModelMetadata).mockReset().mockResolvedValue({ effectiveContextWindow: 16384, maxOutputTokens: 4096 } as never)
    search.mockReset().mockResolvedValue(emptyResult)
    searchWithUser.mockReset().mockImplementation(input => search(input))
    recordAccess.mockReset().mockResolvedValue(undefined)
    recordProjectAccess.mockReset().mockResolvedValue(undefined)
    capture.mockReset().mockResolvedValue(undefined)
    streamText.mockReset()
    getForkChatHost.mockReset()
    getSession.mockReset()
    listTools.mockReset().mockReturnValue([])
    executeFunctionCall.mockReset()
    capturePersonTurn.mockReset().mockResolvedValue(undefined)
    capturePersonEpisode.mockReset().mockResolvedValue(undefined)
  })

  it('passes detected maximum output to inference despite an old context-only setting', async () => {
    vi.mocked(llmService.getProviderSettings).mockResolvedValue({ modelId: 'test-model', extra: { chatModelLimits: { 'test-model': { contextWindow: 1000000 } } } } as never)
    vi.mocked(llmService.resolveModelMetadata).mockResolvedValue({ effectiveContextWindow: 1048576, maxOutputTokens: 65536 } as never)
    immediateStream('Acknowledged.')
    const reply = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'automatic-output', providerId: 'p', messages: userMessages })
    expect(streamText).toHaveBeenCalledOnce()
    expect(streamText.mock.calls[0][0]).toMatchObject({ maxTokens: 65536 })
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'automatic-output' })
  })

  it('waits for configured tools before the first model turn', async () => {
    immediateStream('Ready.')
    let ready!: () => void
    const prepareTools = vi.fn(() => new Promise<void>(resolve => { ready = resolve }))
    const reply = vi.fn()
    const running = handleChatStream({ reply } as never, { requestId: 'first-tools', providerId: 'p', sourceTag: 'janus-chat', messages: [{ role: 'user', content: 'Read README.md' }] }, prepareTools)
    expect(prepareTools).toHaveBeenCalledWith(expect.any(AbortSignal), undefined)
    expect(streamText).not.toHaveBeenCalled()
    ready()
    await running
    expect(streamText).toHaveBeenCalledOnce()
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'first-tools' })
  })

  it('delivers provider reasoning through the real SDK and agent loop into ordered IPC', async () => {
    const { streamChatModel } = await vi.importActual<typeof import('../../../src/main/llm/chat-model-stream')>('../../../src/main/llm/chat-model-stream')
    const provider = { specificationVersion: 'v3', provider: 'fixture', modelId: 'fixture',
      doStream: async () => ({ stream: new ReadableStream({ start(controller) {
        for (const chunk of [
          { type: 'stream-start', warnings: [] },
          { type: 'reasoning-delta', id: 'r1', delta: 'Inspect the entry.' },
          { type: 'text-delta', id: 't1', delta: 'Working explanation.' },
          { type: 'reasoning-delta', id: 'r2', delta: 'Verify the conclusion.' },
          { type: 'text-delta', id: 't2', delta: 'Final answer.' },
          { type: 'finish', finishReason: { unified: 'stop' }, usage: { inputTokens: { total: 5 }, outputTokens: { total: 10 } } },
        ]) controller.enqueue(chunk)
        controller.close()
      } }) }) }
    vi.mocked(llmService.getLanguageModel).mockResolvedValueOnce(provider as never)
    streamText.mockImplementationOnce(streamChatModel)
    const reply = vi.fn()
    await handleChatStream({ reply } as never, { requestId: 'provider-timeline', conversationId: 'provider-timeline', providerId: 'p', domain: 'project', messages: userMessages })
    const events = reply.mock.calls.filter(([channel]) => channel === 'llm:chat:agent-event').map(([, event]) => event)
    expect(events.filter(event => ['reasoning_delta', 'text_delta'].includes(event.type))).toEqual([
      { type: 'reasoning_delta', requestId: 'provider-timeline', delta: 'Inspect the entry.' },
      { type: 'text_delta', requestId: 'provider-timeline', delta: 'Working explanation.' },
      { type: 'reasoning_delta', requestId: 'provider-timeline', delta: 'Verify the conclusion.' },
      { type: 'text_delta', requestId: 'provider-timeline', delta: 'Final answer.' },
    ])
    expect(events.at(-1)).toMatchObject({ type: 'stream_end', cancelled: false })
  })

  it('rejects a second concurrent turn on the same conversation', async () => {
    let releaseFirst!: (value: unknown) => void
    const gate = new Promise((resolve) => {
      releaseFirst = resolve
    })
    streamText.mockImplementationOnce(async () => {
      await gate
      return {
        textStream: (async function* () {
          yield 'first'
        })(),
      }
    })
    const replyFirst = vi.fn()
    const replySecond = vi.fn()

    const first = handleChatStream({ reply: replyFirst } as never, {
      requestId: 's6a-req-1',
      conversationId: 's6a-conv-busy',
      messages: userMessages,
      providerId: 'provider-a',
      sourceTag: 'janus-chat',
    } as never)
    for (let attempt = 0; attempt < 200 && streamText.mock.calls.length === 0; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    expect(streamText.mock.calls.length).toBeGreaterThan(0)

    await handleChatStream({ reply: replySecond } as never, {
      requestId: 's6a-req-2',
      conversationId: 's6a-conv-busy',
      messages: userMessages,
      providerId: 'provider-a',
      sourceTag: 'janus-chat',
    } as never)

    expect(streamText.mock.calls.length).toBe(1)
    expect(replySecond).toHaveBeenCalledWith(
      'llm:chat:error',
      expect.objectContaining({ requestId: 's6a-req-2', error: expect.stringContaining('BUSY') }),
    )

    releaseFirst(undefined)
    await first
    expect(replyFirst).toHaveBeenCalledWith('llm:chat:done', { requestId: 's6a-req-1' })
    expect(replyFirst.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
  })

  it('lets different conversations run concurrently', async () => {
    immediateStream('ok')
    const replyA = vi.fn()
    const replyB = vi.fn()

    await Promise.all([
      handleChatStream({ reply: replyA } as never, {
        requestId: 's6a-req-a',
        conversationId: 's6a-conv-a',
        messages: userMessages,
        providerId: 'provider-a',
        sourceTag: 'janus-chat',
      } as never),
      handleChatStream({ reply: replyB } as never, {
        requestId: 's6a-req-b',
        conversationId: 's6a-conv-b',
        messages: userMessages,
        providerId: 'provider-a',
        sourceTag: 'janus-chat',
      } as never),
    ])

    expect(streamText.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(replyA).toHaveBeenCalledWith('llm:chat:done', { requestId: 's6a-req-a' })
    expect(replyB).toHaveBeenCalledWith('llm:chat:done', { requestId: 's6a-req-b' })
    for (const reply of [replyA, replyB]) {
      expect(reply.mock.calls.some(([channel, payload]) => channel === 'llm:chat:error'
        && String((payload as { error?: unknown }).error ?? '').includes('BUSY'))).toBe(false)
    }
  })

  it('rejects stale or unknown mid-turn answers without touching another request', () => {
    expect(
      answerChatQuestion({ requestId: 's6a-missing', callId: 'nope', answer: { status: 'cancelled' } }),
    ).toEqual({ accepted: false, error: 'No pending question for this request' })
    expect(
      answerChatQuestion({ requestId: 's6a-missing', callId: '', answer: { status: 'cancelled' } as never }),
    ).toEqual({ accepted: false, error: 'Invalid call id' })
  })

  it('keeps project turns out of personal memory even without a workspace', async () => {
    immediateStream('project answer')
    const reply = vi.fn()

    await handleChatStream({ reply } as never, {
      requestId: 's6b-project-1',
      conversationId: 's6b-conv-project',
      messages: userMessages,
      providerId: 'provider-a',
      sourceTag: 'janus-chat',
      domain: 'project',
    } as never)

    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 's6b-project-1' })
    expect(capturePersonTurn).not.toHaveBeenCalled()
    expect(capturePersonEpisode).not.toHaveBeenCalled()
  })

  it('binds engineering and personal captures to host speaker, event, and conversation', async () => {
    immediateStream('personal answer')
    await handleChatStream({ reply: vi.fn() } as never, {
      requestId: 'evidence-turn', conversationId: 'evidence-conversation',
      workspaceId: 'evidence-project', workspacePath: 'C:/evidence-project',
      messages: userMessages, providerId: 'provider-a', sourceTag: 'janus-chat', domain: 'personal',
    } as never)
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ actor: 'user', sessionId: 'evidence-conversation' }),
      { speaker: 'user', sourceEventId: 'evidence-turn' },
    )
    // Engineering activity contributes only opted-in personal habits, never assistant
    // turns and never project facts — see knowledge/engineering-user-memory.ts.
    expect(capture).not.toHaveBeenCalledWith(
      expect.objectContaining({ actor: 'assistant' }),
      expect.objectContaining({ speaker: 'assistant' }),
    )
    await handleChatStream({ reply: vi.fn() } as never, {
      requestId: 'personal-evidence-turn', conversationId: 'personal-evidence-conversation',
      messages: userMessages, providerId: 'provider-a', sourceTag: 'janus-chat', domain: 'personal',
    } as never)
    expect(capturePersonTurn).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'personal-evidence-conversation', correlationId: 'personal-evidence-turn',
    }))
  })

  it.each(['personal', 'project', 'failure'] as const)('records delivered context at the production stream boundary: %s', async mode => {
    const section = '[janus-user-memory]\nPrefer pnpm\n[/janus-user-memory]'
    const delivery = { capturedAt: Date.now(), section, facts: [{ id: 'personal', hash: 'snapshot' }] }
    // Project memory delivery was retired with the memory reorientation, so only the
    // personal receipt is left to record at the stream boundary.
    search.mockResolvedValue({ ...emptyResult, compactContext: 'Engineering memory' })
    searchWithUser.mockResolvedValue({ ...emptyResult, compactContext: 'Engineering memory\n\n' + section, userMemoryDelivery: delivery })
    streamText.mockImplementation(async () => {
      expect(recordAccess).not.toHaveBeenCalled()
      return { textStream: (async function* () {
        expect(recordAccess).not.toHaveBeenCalled()
        if (mode === 'failure') throw new Error('provider unavailable')
        yield 'answer'
      })() }
    })
    await handleChatStream({ reply: vi.fn() } as never, {
      requestId: `delivery-${mode}`, conversationId: `delivery-${mode}`,
      workspaceId: 'workspace',
      messages: userMessages, providerId: 'provider-a', sourceTag: 'janus-chat', domain: mode === 'project' ? 'project' : 'personal',
    } as never)
    if (mode === 'personal') {
      expect(recordAccess).toHaveBeenCalledExactlyOnceWith(delivery, `delivery-${mode}`, expect.any(AbortSignal))
    } else expect(recordAccess).not.toHaveBeenCalled()
  })

  it('skips personal recall injection for project domain when a user search exists', async () => {
    const projectSearch = vi.fn(async () => emptyResult)
    const userSearch = vi.fn(async () => ({ compactContext: '[user] private', items: [] }) as never)

    const personal = await prepareJanusChatRecall(
      's6b-recall-personal',
      [{ role: 'user' as const, content: 'hello' }],
      undefined,
      undefined,
      projectSearch,
      userSearch,
    )
    expect(userSearch).toHaveBeenCalledTimes(1)
    expect(personal.messages.some((message) => message.content.includes('[user] private'))).toBe(true)

    userSearch.mockClear()
    const project = await prepareJanusChatRecall(
      's6b-recall-project',
      [{ role: 'user' as const, content: 'hello' }],
      undefined,
      undefined,
      projectSearch,
      userSearch,
      'project',
    )
    expect(userSearch).not.toHaveBeenCalled()
    expect(project.messages.some((message) => message.content.includes('[user] private'))).toBe(false)
  })

  it('manual compaction emits a checkpoint without adding a reply or running tools', async () => {
    const messages = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: `Decision ${index}` }))
    const original = JSON.stringify(messages)
    immediateStream('## Goal\nPreserve decisions.\n## Progress\nReviewed.\n## Next Steps\nContinue.')
    const reply = vi.fn()
    await handleChatStream({ reply } as never, {
      requestId: 'manual-compact', conversationId: 'manual-compact', providerId: 'provider-a',
      messages, compact: { keepRecentUnits: 4 }, domain: 'personal',
    })
    const state = reply.mock.calls.find(([, payload]) => payload.type === 'context_state' && payload.state.phase === 'compacted')?.[1].state
    expect(state?.checkpoint.coveredMessages).toBe(10)
    expect(streamText).toHaveBeenCalledTimes(1)
    expect(streamText.mock.calls[0][0].tools).toBeUndefined()
    expect(streamText.mock.calls[0][0].maxTokens).toBeGreaterThan(0)
    expect(streamText.mock.calls[0][0].maxTokens).toBeLessThanOrEqual(4096)
    expect(streamText.mock.calls[0][0].messages[1].content).toContain('hard output limit is ' + streamText.mock.calls[0][0].maxTokens)
    expect(executeFunctionCall).not.toHaveBeenCalled()
    expect(reply).toHaveBeenCalledWith('llm:chat:done', { requestId: 'manual-compact' })
    expect(JSON.stringify(messages)).toBe(original)
  })
  it('repairs a truncated summary with a dedicated output allowance before saving the checkpoint', async () => {
    const text = '## Goal\nPreserve decisions.\n## Progress\nReviewed.\n## Next Steps\nContinue.'
    streamText.mockImplementationOnce(async () => ({ textStream: (async function* () { yield text })(), finishReason: Promise.resolve('length') }))
    streamText.mockImplementationOnce(async () => ({ textStream: (async function* () { yield text })(), finishReason: Promise.resolve('stop') }))
    const reply = vi.fn()
    await handleChatStream({ reply } as never, {
      requestId: 'repair-compact', conversationId: 'repair-compact', providerId: 'provider-a',
      messages: [{ role: 'user', content: 'Earlier constraints' }, { role: 'assistant', content: 'Earlier result' },
        { role: 'user', content: 'Current task' }], compact: { keepRecentUnits: 1 }, domain: 'personal',
    })
    expect(streamText).toHaveBeenCalledTimes(2)
    const [first, repair] = streamText.mock.calls.map(call => call[0])
    expect(repair.maxTokens).toBe(first.maxTokens)
    expect(repair.messages[1].content).toContain('SUMMARY_TRUNCATED')
    expect(reply.mock.calls.some(([, event]) => event.type === 'context_state' && event.state.phase === 'compacted')).toBe(true)
    expect(reply.mock.calls.some(([channel]) => channel === 'llm:chat:error')).toBe(false)
    expect(executeFunctionCall).not.toHaveBeenCalled()
  })
})

describe('dual-gate tool surface (launch assistant)', () => {
  it('blocks calls outside the allowlist and feeds the reason back to the model', async () => {
    const gate = gateFromToolAllowlist(['workspace.list', 'workspace.read', 'launch-config.apply'])
    const blocked = await gate!({ name: 'command.run', arguments: {} })
    expect(blocked).toEqual({ block: true, reason: expect.stringContaining('command.run') })
    const future = await gate!({ name: 'mcp_status', arguments: {} })
    expect(future).toEqual({ block: true, reason: expect.stringContaining('mcp_status') })
  })

  it('matches allowlist names loosely like the offered-tool normalizer', async () => {
    const gate = gateFromToolAllowlist(['workspace.list'])
    expect(await gate!({ name: 'workspace_list', arguments: {} })).toBeUndefined()
    expect(await gate!({ name: 'Workspace.List', arguments: {} })).toBeUndefined()
  })

  it('delegates listed calls to the host policy gate and keeps its refusal', async () => {
    const policy = vi.fn(async () => ({ block: true as const, reason: 'lease changed' }))
    const gate = gateFromToolAllowlist(['workspace.read'], policy)
    expect(await gate!({ name: 'workspace.read', arguments: { path: 'a' } })).toEqual({ block: true, reason: 'lease changed' })
    expect(policy).toHaveBeenCalledWith({ name: 'workspace.read', arguments: { path: 'a' } })
    expect(await gate!({ name: 'git.push', arguments: {} })).toEqual({ block: true, reason: expect.stringContaining('git.push') })
    expect(policy).toHaveBeenCalledTimes(1)
  })

  it('without an allowlist the policy gate stands alone and legacy turns stay unchanged', async () => {
    expect(gateFromToolAllowlist(undefined)).toBeUndefined()
    const policy = vi.fn(async () => undefined)
    expect(gateFromToolAllowlist(undefined, policy)).toBe(policy)
  })
})
