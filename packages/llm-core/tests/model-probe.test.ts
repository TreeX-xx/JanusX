import { afterEach, expect, it, vi } from 'vitest'
import { OpenAICompatibleAdapter, AnthropicAdapter, AuthType } from '../src'
import { probeModel } from '../src/utils/model-probe'
import type { LanguageModelV1 } from '../src/core/types'

afterEach(() => vi.unstubAllGlobals())
const provider = { id: 'example', name: 'Example', authType: AuthType.API_KEY,
  apiKey: 'not-a-real-token', baseURL: 'https://relay.example/v1', modelId: 'old' }

it.each([
  [200, '<html>login</html>', 'invalidResponse'],
  [200, '{"choices":[{"index":0,"message":{"role":"assistant","content":" "},"finish_reason":"stop"}]}', 'emptyReply'],
  [403, '{"error":{"message":"not-a-real-token"}}', 'http_403'],
  [429, '{"error":{"message":"insufficient_quota"}}', 'quota'],
] as const)('rejects invalid or unavailable output (%i, %s)', async (status, body, code) => {
  const request = vi.fn(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', request)
  const result = await new OpenAICompatibleAdapter().testConnection(provider, 'chosen')
  expect(result).toMatchObject({ valid: false, errors: [code] })
  expect(request).toHaveBeenCalledOnce()
})

it.each(['', '/v1', '/v1/'])('uses the same Anthropic messages path for the model and probe at %s', async suffix => {
  const request = vi.fn().mockResolvedValue(Response.json({ type: 'message', id: 'msg_1', role: 'assistant', model: 'chosen',
    content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }))
  vi.stubGlobal('fetch', request)
  const result = await new AnthropicAdapter().testConnection({ ...provider, authType: AuthType.ANTHROPIC, baseURL: 'https://relay.example' + suffix }, 'chosen')
  expect(request.mock.calls[0][0]).toBe('https://relay.example/v1/messages')
  expect(JSON.parse(request.mock.calls[0][1].body).model).toBe('chosen')
  expect(result.valid).toBe(true)
})

it('checks a real tool call, image answer and stream rather than successful HTTP alone', async () => {
  const generate = vi.fn().mockResolvedValueOnce({ text: 'OK' }).mockResolvedValueOnce({ toolCalls: [{ toolName: 'ping', args: '{}' }] })
    .mockResolvedValueOnce({ text: 'No' }).mockResolvedValueOnce({ text: 'Blue.' })
  let chunks = [{ type: 'text-delta', textDelta: 'OK' }]
  const model = async () => ({ doGenerate: generate, doStream: async () => ({ stream: new ReadableStream({
    start(c) { chunks.forEach(part => c.enqueue(part)); c.close() },
  }) }) }) as unknown as LanguageModelV1
  for (const kind of ['tools', 'image'] as const) {
    expect((await probeModel(model, kind)).valid).toBe(false)
    expect((await probeModel(model, kind)).valid).toBe(true)
  }
  expect((await probeModel(model, 'stream')).valid).toBe(true)
  chunks = []
  expect((await probeModel(model, 'stream')).valid).toBe(false)
})
