import { describe, expect, it } from 'vitest'
import { jsonSchema } from 'ai-chat'
import { withAiSdkV1StreamCompatibility } from '../../packages/llm-core/dist/utils/stream-compat'
import { streamChatModel } from '../../src/main/llm/chat-model-stream'
import { runChatTurn, type ChatTurnPorts } from '@janus-agent/janus-agent'
import { z } from 'zod'
import { attachOnDemandTools } from '../../src/main/llm/on-demand-tools'

describe('reasoning-capable chat model transport', () => {
  it('repairs a streamed guess of a hidden tool as a lookup and discards its original arguments', async () => {
    const views: string[][] = [], executed: unknown[] = []
    const model = withAiSdkV1StreamCompatibility({
      specificationVersion: 'v3', provider: 'test', modelId: 'test',
      doStream: async (options: any) => {
        views.push(options.tools.map((tool: { name: string }) => tool.name))
        const turn = views.length, input = JSON.stringify({ text: turn === 1 ? 'discard' : 'confirmed' })
        return { stream: new ReadableStream({ start(controller) {
          controller.enqueue({ type: 'stream-start', warnings: [] })
          if (turn <= 2) {
            controller.enqueue({ type: 'tool-input-start', id: 'c' + turn, toolName: 'browser_fill' })
            controller.enqueue({ type: 'tool-input-delta', id: 'c' + turn, delta: input })
            controller.enqueue({ type: 'tool-call', toolCallId: 'c' + turn, toolName: 'browser_fill', input })
          } else controller.enqueue({ type: 'text-delta', id: 't', delta: 'Finished.' })
          controller.enqueue({ type: 'finish', finishReason: { unified: turn <= 2 ? 'tool-calls' : 'stop' } })
          controller.close()
        } }) }
      },
    } as any)
    const ports: ChatTurnPorts = {
      model: { resolve: async () => ({ model, modelId: 'fixture' }), getMaxTurns: () => 4 },
      sessions: { getSession: () => null },
      tools: { registry: { list: () => [] }, executeFunctionCall: async () => { throw new Error('unexpected workspace call') } },
      localTools: [{ name: 'browser_fill', description: 'Fill', parameters: z.object({ text: z.string() }), executionMode: 'sequential',
        execute: async call => { executed.push(call.arguments); return { content: 'ok' } } }],
      streamTextFn: streamChatModel,
    }
    attachOnDemandTools(ports, 'Continue')
    const result = await runChatTurn({ requestId: 'sdk', providerId: 'fixture', messages: [{ role: 'user', content: 'Continue' }] }, ports)
    expect(result.text).toBe('Finished.')
    expect(views[0]).not.toContain('browser_fill')
    expect(views[1]).toEqual([...views[0], 'browser_fill'])
    expect(executed).toEqual([{ text: 'confirmed' }])
  })
  it('passes real provider chunks through compatibility and SDK without losing order or tool arguments', async () => {
    let received: any
    const source = {
      specificationVersion: 'v3', provider: 'test', modelId: 'test',
      doStream: async (options: unknown) => {
        received = options
        return { stream: new ReadableStream({ start(controller) {
          for (const part of [
            { type: 'stream-start', warnings: [] },
            { type: 'reasoning-delta', id: 'r', delta: 'Check the script.' },
            { type: 'text-delta', id: 't', delta: 'Reading the configuration.' },
            { type: 'tool-input-start', id: 'c', toolName: 'read' },
            { type: 'tool-input-delta', id: 'c', delta: '{"path":"package.json"}' },
            { type: 'tool-call', toolCallId: 'c', toolName: 'read', input: '{"path":"package.json"}' },
            { type: 'finish', finishReason: { unified: 'tool-calls' }, usage: { inputTokens: { total: 3 }, outputTokens: { total: 5 } } },
          ]) controller.enqueue(part)
          controller.close()
        } }) }
      },
    } as any
    const model = withAiSdkV1StreamCompatibility(source)
    const result = await streamChatModel({ model, messages: [{ role: 'user', content: 'Check config' }],
      maxTokens: 100, tools: { read: { parameters: jsonSchema({ type: 'object', properties: { path: { type: 'string' } }, required: ['path'] }) } },
    })
    const parts = []
    for await (const part of result.fullStream!) parts.push(part)
    expect(parts.filter(part => ['reasoning-delta', 'text-delta', 'tool-call'].includes(part.type))).toMatchObject([
      { type: 'reasoning-delta', textDelta: 'Check the script.' },
      { type: 'text-delta', textDelta: 'Reading the configuration.' },
      { type: 'tool-call', toolCallId: 'c', args: { path: 'package.json' } },
    ])
    expect(parts.some(part => part.type === 'error')).toBe(false)
    expect(received.maxOutputTokens).toBe(100)
    expect(parts.find(part => part.type === 'finish')).toMatchObject({ usage: { promptTokens: 3, completionTokens: 5 } })

    // Legacy non-chat consumers still receive a stream their SDK understands.
    const legacy = await model.doStream({} as any)
    const reader = legacy.stream.getReader()
    const legacyParts = []
    for (;;) { const part = await reader.read(); if (part.done) break; legacyParts.push(part.value) }
    expect(legacyParts.some((part: any) => part.type.startsWith('reasoning'))).toBe(false)
  })
})
