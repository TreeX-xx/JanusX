/**
 * Twin tests for the JanusX shell ports adapter (M3 separation).
 * @description Each case mirrors a pre-separation behavior of
 * `main/llm/chat-orchestrator.handleChatStream`: same errors, same payloads,
 * same fan-out routing. Any intentional deviation must update the case name
 * with the reason. No Electron/singleton imports — all deps are injected.
 */
import { describe, expect, it, vi } from 'vitest'
import { batchChatText } from '../../../src/main/llm/chat-event-batch'
import { runChatTurn } from '@janus-agent/janus-agent'
import type { KnowledgeContextResult } from '@janus-agent/chat-core'
import { ManagedChatSession } from '../../../src/main/llm/managed-chat-session'
import { openRouterRecordToRegistryEntry } from '@janusx/llm-core'
import {
  buildJanusChatTurnPorts,
  type JanusChatTurnPortsDeps,
} from '../../../src/main/llm/janus-agent-ports'

function baseDeps(overrides: Partial<JanusChatTurnPortsDeps> = {}): JanusChatTurnPortsDeps {
  return {
    callerId: 'renderer:1',
    getProviderSettings: async () => ({ modelId: 'm1' }),
    getLanguageModel: async () => ({ fake: 'model' }),
    listModels: async () => [],
    getMaxTurns: async () => 40,
    getAgentSession: () => null,
    executeFunctionCall: async () => {
      throw new Error('unexpected tool call')
    },
    listRegistryTools: () => [],
    listRegistryManifests: () => undefined,
    knowledgeSearch: async () => {
      throw new Error('unexpected knowledge search')
    },
    captureObservation: async () => ({ workspaceId: 'ws1' }),
    scheduleSettled: () => undefined,
    streamTextFn: (async () => ({
      textStream: (async function* () {})(),
    })) as JanusChatTurnPortsDeps['streamTextFn'],
    ...overrides,
  }
}

describe('model port', () => {
  it('requires both manual limits when automatic detection is unavailable, and blocks incomplete inference', async () => {
    const model = vi.fn(async () => ({ fake: 'model' }))
    const getProviderSettings = vi.fn(async () => ({ modelId: 'custom-model', extra: { chatModelLimits: { 'custom-model': { contextWindow: 1000000 } } } }))
    const ports = buildJanusChatTurnPorts(baseDeps({ getLanguageModel: model, getProviderSettings, resolveModelMetadata: async () => undefined }))
    await expect(ports.model.resolve('custom')).rejects.toThrow('MODEL_LIMITS_UNAVAILABLE')
    expect(model).not.toHaveBeenCalled()
    getProviderSettings.mockResolvedValue({ modelId: 'custom-model', extra: { chatModelLimits: { 'custom-model': { contextWindow: 1000000, maxOutputTokens: 65536 } } } } as never)
    expect(await ports.model.resolve('custom')).toMatchObject({ contextWindow: 1000000, maxOutputTokens: 65536, source: 'configured' })
  })
  it.each([undefined, 16_384])('uses live Gemini metadata before compaction over bundled capacity %s', async contextWindow => {
    const metadata = openRouterRecordToRegistryEntry({ id: 'google/gemini-3.8-flash', name: 'Google: Gemini 3.8 Flash',
      context_length: 1_048_576, top_provider: { max_completion_tokens: 65_536 } })!
    const resolveModelMetadata = vi.fn(async () => metadata)
    const stream = vi.fn(async () => ({ textStream: (async function* () { yield 'Full context retained' })() }))
    const ports = buildJanusChatTurnPorts(baseDeps({
      getProviderSettings: async () => ({ modelId: 'gemini-3.8-flash' }),
      listModels: async () => [{ id: 'gemini-3.8-flash', supportsFunctionCalling: true, contextWindow, maxOutputTokens: 4096 }], resolveModelMetadata,
      knowledgeSearch: undefined, captureObservation: undefined, streamTextFn: stream,
    }))
    const endpoint = await ports.model.resolve('vertex')
    expect(endpoint).toMatchObject({ contextWindow: 1_048_576, maxOutputTokens: 65_536, source: 'registry' })
    expect(resolveModelMetadata).toHaveBeenCalledWith('gemini-3.8-flash')
    const messages = Array.from({ length: 31 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: `Decision ${index}: ` + 'rule '.repeat(1000) }))
    const session = new ManagedChatSession()
    session.beginTurn(messages, 'scope', undefined, () => {}, 'registry')
    const summarize = vi.fn()
    await runChatTurn({ requestId: 'automatic-gemini', providerId: 'vertex', messages, chatSession: session, compactionSummarizer: summarize }, ports)
    expect(summarize).not.toHaveBeenCalled()
    expect(stream).toHaveBeenCalledOnce()
    expect(messages).toHaveLength(31)
  })

  it('keeps automatic Gemini context and 65k output despite a saved manual context', async () => {
    const resolveModelMetadata = vi.fn(async () => openRouterRecordToRegistryEntry({ id: 'google/gemini-3.8-flash', name: 'Gemini',
      context_length: 1_048_576, top_provider: { max_completion_tokens: 65_536 } })!)
    const configured = buildJanusChatTurnPorts(baseDeps({ resolveModelMetadata,
      getProviderSettings: async () => ({ modelId: 'gemini-3.8-flash', extra: { chatModelLimits: { 'gemini-3.8-flash': { contextWindow: 1_000_000 } } } }),
    }))
    expect(await configured.model.resolve('vertex')).toMatchObject({ contextWindow: 1_048_576, maxOutputTokens: 65_536, source: 'registry' })
    expect(resolveModelMetadata).toHaveBeenCalledWith('gemini-3.8-flash')
    resolveModelMetadata.mockResolvedValue(undefined)
    const listed = buildJanusChatTurnPorts(baseDeps({ resolveModelMetadata,
      listModels: async () => [{ id: 'm1', contextWindow: 128_000, maxOutputTokens: 8192 }],
    }))
    expect(await listed.model.resolve('provider')).toMatchObject({ contextWindow: 128_000, source: 'catalog' })
    expect(resolveModelMetadata).toHaveBeenCalledWith('m1')
  })

  it.each([undefined, 128_000])('falls back after a catalog failure with adapter capacity %s', async contextWindow => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      listModels: async () => [{ id: 'm1', contextWindow, maxOutputTokens: 4096 }],
      resolveModelMetadata: async () => { throw new Error('offline') },
    }))
    if (contextWindow) expect(await ports.model.resolve('provider')).toMatchObject({ contextWindow, source: 'catalog' })
    else await expect(ports.model.resolve('provider')).rejects.toThrow('MODEL_LIMITS_UNAVAILABLE')
  })

  it.each([undefined, 1_000_000])('uses the configured Gemini window in the actual compaction loop: %s', async contextWindow => {
    const modelId = 'gemini-3.8-flash'
    const summarize = vi.fn(async () => '## Goal\nPreserve the decision.\n## Progress\nDiscussed constraints.\n## Next Steps\nContinue.')
    const stream = vi.fn(async () => ({ textStream: (async function* () { yield 'Acknowledged' })() }))
    const ports = buildJanusChatTurnPorts(baseDeps({
      getProviderSettings: async () => ({ modelId, extra: { chatModelLimits: { [modelId]: { contextWindow, maxOutputTokens: 4096 } } } }),
      listModels: async () => [{ id: modelId, supportsFunctionCalling: true }],
      knowledgeSearch: undefined, captureObservation: undefined, streamTextFn: stream,
    }))
    const endpoint = await ports.model.resolve('vertex')
    expect(endpoint.contextWindow).toBe(contextWindow ?? 16_384)
    const messages = Array.from({ length: 31 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: `Decision ${index}: ` + 'rule '.repeat(1000) }))
    const session = new ManagedChatSession()
    session.beginTurn(messages, 'scope', undefined, () => {}, contextWindow ? 'configured' : 'estimated')
    await runChatTurn({ requestId: 'gemini-budget', providerId: 'vertex', messages, chatSession: session, compactionSummarizer: summarize }, ports)
    expect(stream).toHaveBeenCalledTimes(1)
    if (contextWindow) expect(summarize).not.toHaveBeenCalled()
    else expect(summarize).toHaveBeenCalled()
    expect(messages).toHaveLength(31)
  })

  it('resolves provider settings + language model + catalog flags', async () => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      listModels: async () => [
        { id: 'm1', supportsFunctionCalling: true, contextWindow: 100_000, maxOutputTokens: 8_000 },
      ],
    }))
    const endpoint = await ports.model.resolve('p1')
    expect(endpoint.modelId).toBe('m1')
    expect(endpoint.model).toEqual({ fake: 'model' })
    expect(endpoint.supportsFunctionCalling).toBe(true)
    expect(endpoint.contextWindow).toBe(100_000)
    expect(endpoint.maxOutputTokens).toBe(8_000)
    expect(await ports.model.getMaxTurns()).toBe(40)
  })

  it('throws the pre-separation messages for missing provider/model', async () => {
    const noProvider = buildJanusChatTurnPorts(baseDeps({ getProviderSettings: async () => null }))
    await expect(noProvider.model.resolve('missing')).rejects.toThrow('Provider "missing" 未配置')
    const noModel = buildJanusChatTurnPorts(baseDeps({ getProviderSettings: async () => ({}) }))
    await expect(noModel.model.resolve('p1')).rejects.toThrow('No model ID configured')
  })

  it('passes an explicit function-calling=false through to the gate', async () => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      listModels: async () => [{ id: 'm1', supportsFunctionCalling: false }],
    }))
    const endpoint = await ports.model.resolve('p1', 'm1')
    expect(endpoint.supportsFunctionCalling).toBe(false)
  })

  it('tolerates a failing model catalog like the inline version', async () => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      listModels: async () => {
        throw new Error('catalog down')
      },
    }))
    const endpoint = await ports.model.resolve('p1')
    expect(endpoint.modelId).toBe('m1')
    expect(endpoint.supportsFunctionCalling).toBeUndefined()
  })

  it('skips the gate when the host has no catalog at all', async () => {
    const deps = baseDeps()
    delete deps.listModels
    const ports = buildJanusChatTurnPorts(deps)
    const endpoint = await ports.model.resolve('p1')
    expect(endpoint.modelId).toBe('m1')
    expect(endpoint.supportsFunctionCalling).toBeUndefined()
  })
})

describe('sessions port', () => {
  it('maps a running runtime session to a descriptor', () => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      getAgentSession: (id) => id === 'sess-1' ? {
        id: 'sess-1',
        status: 'running',
        workspace: { workspaceId: 'ws1', workspaceRoot: 'C:/ws' },
      } : null,
    }))
    expect(ports.sessions.getSession('sess-1')).toEqual({
      sessionId: 'sess-1',
      workspaceId: 'ws1',
      workspaceRoot: 'C:/ws',
      status: 'running',
    })
    expect(ports.sessions.getSession('unknown')).toBeNull()
  })

  it('rejects unavailable sessions before any model call (parity)', async () => {
    const streamTextFn = vi.fn()
    const ports = buildJanusChatTurnPorts(baseDeps({
      getAgentSession: () => ({
        id: 'sess-9',
        status: 'stopped',
        workspace: { workspaceId: 'ws1', workspaceRoot: 'C:/ws' },
      }),
      streamTextFn: streamTextFn as JanusChatTurnPortsDeps['streamTextFn'],
    }))
    await expect(runChatTurn(
      {
        requestId: 'r1',
        messages: [{ role: 'user', content: 'hi' }],
        providerId: 'p1',
        sourceTag: 'janus-chat',
        workspaceResources: [{ workspaceId: 'ws1', agentSessionId: 'sess-9', workspaceName: 'w' }],
      },
      ports,
    )).rejects.toThrow('Attached workspace session is unavailable: ws1')
    expect(streamTextFn).not.toHaveBeenCalled()
  })
})

describe('tools port', () => {
  it('accepts a Weave preview without prompting the model to fall back to a direct file edit', async () => {
    const { z } = await import('zod')
    const batches: string[][] = []
    const ports = buildJanusChatTurnPorts(baseDeps({
      getAgentSession: id => ({ id, status: 'running', workspace: { workspaceId: 'ws1', workspaceRoot: '/project' } }),
      listRegistryTools: () => [{ name: 'workspace.edit', description: 'Edit', actionRisk: 'write', inputSchema: { type: 'object' } }],
      streamTextFn: async options => {
        batches.push(Object.keys(options.tools ?? {}))
        if (batches.length > 1) return { textStream: (async function* () { yield 'Preview ready for review.' })() }
        return { textStream: (async function* () {})(), fullStream: (async function* () {
          yield { type: 'tool-call', toolName: 'weave_write', toolCallId: 'preview', args: {} }
          yield { type: 'finish', finishReason: 'tool-calls' }
        })() }
      },
    }))
    ports.localTools = [{ name: 'weave_write', description: 'Preview', parameters: z.object({}),
      executionMode: 'sequential', execute: async () => ({ content: '{"status":"preview"}' }) }]
    const result = await runChatTurn({
      requestId: 'preview', providerId: 'p', sourceTag: 'maintenance',
      workspaceResources: [{ workspaceId: 'ws1', agentSessionId: 's1', workspaceName: 'project' }],
      messages: [{ role: 'user', content: 'Update the project decision in Weave.' }],
    }, ports)
    expect(batches[0]).toEqual(expect.arrayContaining(['workspace_edit', 'weave_write']))
    expect(result.toolTraces).toContainEqual(expect.objectContaining({ toolName: 'weave_write', status: 'completed' }))
    expect(batches).toHaveLength(2)
  })

  it('threads callerId through and passes registry listings along', async () => {
    const execute = vi.fn(async () => ({ ok: true }))
    const tools = [{ name: 'workspace.read' }]
    const ports = buildJanusChatTurnPorts(baseDeps({
      executeFunctionCall: execute as unknown as JanusChatTurnPortsDeps['executeFunctionCall'],
      listRegistryTools: () => tools as unknown as ReturnType<JanusChatTurnPortsDeps['listRegistryTools']>,
      listRegistryManifests: () => [{ providerName: 'workspace' }] as unknown as ReturnType<JanusChatTurnPortsDeps['listRegistryManifests']>,
    }))
    const signal = new AbortController().signal
    await ports.tools.executeFunctionCall({ tool: 'x' } as never, 'renderer:7', signal)
    expect(execute).toHaveBeenCalledWith({ tool: 'x' }, 'renderer:7', signal)
    expect(ports.tools.registry.list()).toEqual(tools)
    expect(ports.tools.registry.listManifests?.()).toEqual([{ providerName: 'workspace' }])
  })
})

describe('knowledge ports', () => {
  it('skips disabled capture without failing a completed chat', async () => {
    const captureObservation = vi.fn(async () => { throw new Error('memory-capture-disabled') })
    const ports = buildJanusChatTurnPorts(baseDeps({ captureObservation }))
    await expect(ports.knowledgeCapture!.captureTurn({
      targets: [{ workspaceId: 'ws1', workspacePath: 'C:/ws', sessionId: 's1' }],
      userText: 'hello', assistantText: 'done', providerId: 'p', modelId: 'm', correlationId: 'r',
    })).resolves.toBeUndefined()
    expect(captureObservation).toHaveBeenCalledTimes(2)
  })

  it('still reports storage failures during capture', async () => {
    const ports = buildJanusChatTurnPorts(baseDeps({
      captureObservation: async () => { throw new Error('disk unavailable') },
    }))
    await expect(ports.knowledgeCapture!.captureTurn({
      targets: [{ workspaceId: 'ws1', workspacePath: 'C:/ws', sessionId: 's1' }],
      assistantText: 'done', providerId: 'p', modelId: 'm', correlationId: 'r',
    })).rejects.toThrow('disk unavailable')
  })

  it('delegates search with the facade query shape', async () => {
    const search = vi.fn(async () => ({ items: [] }) as unknown as KnowledgeContextResult)
    const ports = buildJanusChatTurnPorts(baseDeps({
      knowledgeSearch: search as unknown as NonNullable<ReturnType<typeof buildJanusChatTurnPorts>['knowledgeSearch']>,
    }))
    await ports.knowledgeSearch?.({
      query: 'q',
      workspaceId: 'ws1',
      workspacePath: 'C:/ws',
      maxItems: 5,
      maxChars: 3000,
    })
    expect(search).toHaveBeenCalledWith({
      query: 'q',
      workspaceId: 'ws1',
      workspacePath: 'C:/ws',
      maxItems: 5,
      maxChars: 3000,
    })
  })

  it('captures user + assistant turns with shell-identical payloads', async () => {
    const captured: unknown[] = []
    const settled: string[] = []
    const ports = buildJanusChatTurnPorts(baseDeps({
      captureObservation: async (input) => {
        captured.push(input)
        return { workspaceId: input.workspaceId }
      },
      scheduleSettled: (workspaceId) => {
        settled.push(workspaceId)
      },
    }))
    await ports.knowledgeCapture?.captureTurn({
      targets: [{ workspaceId: 'ws1', workspacePath: 'C:/ws', sessionId: 'sess-1' }],
      userText: 'hello',
      assistantText: 'world',
      providerId: 'p1',
      modelId: 'm1',
      correlationId: 'r1',
    })
    expect(captured).toHaveLength(2)
    expect(captured[0]).toMatchObject({
      workspaceId: 'ws1',
      source: 'janus-chat',
      type: 'conversation-turn',
      content: 'hello',
      summary: 'Janus Chat user message',
      tags: ['janus-chat', 'user'],
      actor: 'user',
      correlationId: 'r1',
      sessionId: 'sess-1',
    })
    expect(captured[1]).toMatchObject({
      content: 'world',
      summary: 'Janus Chat assistant response',
      tags: ['janus-chat', 'assistant'],
      actor: 'assistant',
      metadata: { providerId: 'p1', modelId: 'm1' },
    })
    await ports.knowledgeCapture?.notifySettled?.('ws1')
    expect(settled).toEqual(['ws1'])
  })

  it('falls back to the correlation id without a session and skips missing user text', async () => {    const captured: unknown[] = []
    const ports = buildJanusChatTurnPorts(baseDeps({
      captureObservation: async (input) => {
        captured.push(input)
        return null
      },
    }))
    await ports.knowledgeCapture?.captureTurn({
      targets: [{ workspaceId: 'ws1', workspacePath: 'C:/ws', sessionId: '' }],
      assistantText: 'world',
      providerId: 'p1',
      modelId: 'm1',
      correlationId: 'r9',
    })
    expect(captured).toHaveLength(1)
    expect(captured[0]).toMatchObject({ actor: 'assistant', sessionId: 'r9' })
  })

  it('falls back to person scope when capture targets are empty (workspace-free turn)', async () => {
    const captured: unknown[] = []
    const ports = buildJanusChatTurnPorts(baseDeps({
      captureObservation: async (input) => {
        captured.push(input)
        return { workspaceId: input.workspaceId }
      },
    }))
    await ports.knowledgeCapture?.captureTurn({
      targets: [],
      userText: 'remember this',
      assistantText: 'noted',
      providerId: 'p1',
      modelId: 'm1',
      correlationId: 'r-person',
    })
    expect(captured).toHaveLength(2)
    expect(captured[0]).toMatchObject({
      workspaceId: 'user',
      workspacePath: 'user',
      source: 'janus-chat',
      actor: 'user',
      sessionId: 'r-person',
    })
    expect(captured[1]).toMatchObject({ workspaceId: 'user', actor: 'assistant' })
  })
})

describe('question port', () => {
  it('passes the shell question bridge through untouched', async () => {
    const askUser = vi.fn(async () => ({ status: 'cancelled' as const }))
    const ports = buildJanusChatTurnPorts(baseDeps({ question: { askUser } }))
    expect(ports.question).toBeDefined()
    await ports.question?.askUser(
      { questions: [], allowCustom: false, callId: 'call-1' },
      new AbortController().signal,
    )
    expect(askUser).toHaveBeenCalledOnce()
  })

  it('leaves the port absent when the shell supplies no bridge (non-interactive deny)', () => {
    const ports = buildJanusChatTurnPorts(baseDeps())
    expect(ports.question).toBeUndefined()
  })
})

vi.mock('../../../src/main/automations/host', () => ({ automationService: vi.fn() }))
describe('on-demand tool schemas in the installed chat loop', () => {
  async function run(batches: string[][], opts: { query?: string; coordinator?: boolean; eager?: boolean; deny?: boolean; workflows?: boolean } = {}) {
    const { attachOnDemandTools } = await import('../../../src/main/llm/on-demand-tools')
    const { attachReminderChatTools } = await import('../../../src/main/automations/reminder-chat-tools')
    const { attachReviewChatTools } = await import('../../../src/main/automations/review-chat-tools')
    const { z } = await import('zod')
    const views: string[][] = [], tokens: number[] = [], receipts: string[] = []
    const execute = vi.fn(async () => ({ content: 'handled' }))
    const signal = new AbortController().signal
    const ports = buildJanusChatTurnPorts(baseDeps({
      knowledgeSearch: undefined, captureObservation: undefined,
      streamTextFn: async options => {
        const actual = options.tools as Record<string, { description: string }>
        views.push(Object.keys(actual))
        receipts.push(JSON.stringify(options.messages))
        if (opts.coordinator) expect(actual.tool_search?.description ?? '').not.toContain('browser_fill')
        const batch = batches.shift()
        return { textStream: (async function* () {})(), fullStream: (async function* () {
          if (batch) for (const [index, command] of batch.entries()) {
            const [name, query] = command.split(':')
            yield { type: 'tool-call', toolCallId: views.length + '-' + index, toolName: name, args: query ? { query } : {} }
          }
          else yield { type: 'text-delta', textDelta: 'Done.' }
          yield { type: 'finish', finishReason: batch ? 'tool-calls' : 'stop' }
        })() }
      },
    }))
    ports.prepareContext = async (context, settings) => { tokens.push(settings.toolTokens!); return context }
    ports.localTools = ['work_route', 'browser_fill', 'browser_click'].map(name => ({
      name, description: 'Use ' + name, parameters: z.object({}), executionMode: 'sequential', execute,
      ...(name === 'work_route' ? { coordinatorAccess: 'coordinate' as const } : {}),
    }))
    if (opts.workflows) for (const name of ['project_start', 'project_workflow_read', 'project_workflow_save', 'project_workflow_run', 'project_workflow_delete']) {
      ports.localTools.push({ name, description: 'Use ' + name, parameters: z.object({}), executionMode: 'sequential',
        coordinatorAccess: name.endsWith('_read') ? 'read' : 'coordinate', execute })
    }
    attachReminderChatTools(ports, signal, vi.fn())
    attachReviewChatTools(ports, { signal, providerId: 'p', modelId: 'm', projects: async () => [], onDraft: vi.fn() })
    const query = opts.query ?? 'Inspect the current task'
    if (!opts.eager) {
      const { projectWorkflowIntent } = await import('../../../src/main/janus/superagent/project-workflow-intent')
      const rows = ['开发验收', '验收', '交付', 'Build and check', 'QA'].map((name, i) => ({ name, id: 'rule-' + i, version: 1 }))
      attachOnDemandTools(ports, query, opts.workflows ? projectWorkflowIntent(query, rows).operation : undefined)
    }
    const result = await runChatTurn({
      requestId: 'lazy-tools', providerId: 'p', messages: [{ role: 'user', content: query }],
      agentMode: opts.coordinator ? 'superagent' : 'ordinary',
      toolGate: async call => opts.deny && call.name === 'browser_fill' ? { block: true, reason: 'Denied' } : undefined,
    }, ports)
    expect(result.text).toBe('Done.')
    return { views, tokens, execute, receipts }
  }

  it('reduces the first request budget, appends matches only on the next step and preserves previous schemas', async () => {
    const baseline = await run([], { eager: true })
    const { views, tokens, execute, receipts } = await run([['tool_search:browser_fill', 'browser_fill'], ['browser_fill'], ['tool_search:提醒']])
    expect(tokens[0]).toBeLessThan(baseline.tokens[0] / 2)
    expect(tokens[1]).toBeGreaterThan(tokens[0])
    expect(tokens[2]).toBe(tokens[1])
    expect(views[0]).toContain('work_route')
    expect(views[0]).not.toContain('automation_review')
    expect(views[1]).toEqual([...views[0], 'browser_fill'])
    expect(views[3]).toEqual([...views[1], 'automation_reminder'])
    expect(receipts[1]).toContain('No action taken')
    expect(execute).toHaveBeenCalledTimes(1)
    console.info('Schema token estimate for identical tool fixture', { eager: baseline.tokens[0], onDemand: tokens[0] })
  })

  it('directly guessed tools only disclose their schema and still require authorization on retry', async () => {
    const { views, execute, receipts } = await run([['browser_fill'], ['browser_fill']], { deny: true })
    expect(views[0]).not.toContain('browser_fill')
    expect(views[1]).toContain('browser_fill')
    expect(receipts[2]).toContain('Denied')
    expect(execute).not.toHaveBeenCalled()
  })

  it('offers scoped workflow tools for named Chinese goals and keeps project startup separate', async () => {
    const initial = async (query: string) => {
      const { views } = await run([], { query, coordinator: true, workflows: true })
      return views[0].filter(name => name.startsWith('project_workflow_')).map(name => name.slice(17)).sort()
    }
    expect(await initial('开发验收怎么做？')).toEqual(['read'])
    expect(await initial('按开发验收做登录页')).toEqual(['read', 'run'])
    expect(await initial('按开发验收或交付做登录页')).toEqual(['read'])
    expect(await initial('把 Claude 开发、Codex 验收存为「评估」')).toEqual(['read', 'save'])
    expect(await initial('开发验收以后都检查键盘操作')).toEqual(['read', 'save'])
    expect(await initial('修改「开发验收」，增加无障碍检查')).toEqual(['read', 'save'])
    expect(await initial('用开发验收更新首页')).toEqual(['read', 'run'])
    expect(await initial('Use Build and check to update the homepage')).toEqual(['read', 'run'])
    expect(await initial('Use Qatar as an example')).toEqual([])
    expect(await initial('删除开发验收')).toEqual(['delete', 'read'])
    expect(await initial('启动项目')).toEqual([])
    const search = await run([['tool_search:调用流程']], { query: '请继续', coordinator: true, workflows: true })
    expect(search.views[1]).toContain('project_workflow_run')
    expect(search.execute).not.toHaveBeenCalled()
  })

  it('keeps explicit automation requests one step away and isolates coordinator and subsequent turn scopes', async () => {
    const direct = await run([], { query: '#自动化 每天审查文档' })
    expect(direct.views[0]).toEqual(expect.arrayContaining(['automation_review', 'automation_reminder']))
    const scoped = await run([['tool_search:browser_fill']], { coordinator: true })
    expect(scoped.views[1]).toEqual(scoped.views[0])
    expect(scoped.views[0]).not.toContain('browser_fill')
    expect(scoped.views[0]).not.toContain('automation_review')
    expect(scoped.views[0]).toContain('work_route')
  })
})

it('streams the first SuperAgent delta immediately and flushes bursts in order before UI boundaries', async () => {
  vi.useFakeTimers()
  try {
    const send = vi.fn()
    const frame = batchChatText('frame', send)
    const text = (delta: string) => frame.emit({ requestId: 'frame', type: 'text_delta', delta })
    text('先')
    expect(send).toHaveBeenCalledWith({ requestId: 'frame', type: 'text_delta', delta: '先' })
    for (let i = 0; i < 1000; i++) text('查')
    expect(send).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(16)
    expect(send.mock.calls.at(-1)![0].delta).toBe('查'.repeat(1000))
    text('再核对')
    frame.emit({ type: 'reasoning_delta', requestId: 'frame', delta: 'checking' })
    text('结论')
    text('。')
    frame.emit({ type: 'stream_end', requestId: 'frame' })
    await vi.advanceTimersByTimeAsync(200)
    expect(send.mock.calls.slice(2).map(([e]) => e.delta ?? e.type)).toEqual(['再核对', 'checking', '结论', '。', 'stream_end'])
  } finally { vi.useRealTimers() }
})
