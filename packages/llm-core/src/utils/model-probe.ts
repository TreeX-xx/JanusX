// weave:agent-models-native-login
import type { LanguageModelV1, ValidationResult } from '../core/types'

export type ModelProbe = 'text' | 'stream' | 'tools' | 'image'

// A solid blue 64px square. Never attach user files, messages or executable tools to a probe.
const blue = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAb0lEQVR4nO3PAQkAAAyEwO9feoshgnABdNvJ8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ3I8QUNyPEFDcjxBQ2oPcf88OIhvJ6vAAAAAElFTkSuQmCC'

// The OpenAI SDK adds a Bearer header even for an empty key. Keep local
// inference and checks consistent without changing normal redirect behavior.
export function providerFetch({ noAuth, probe }: { noAuth?: boolean; probe?: boolean }): typeof fetch | undefined {
  if (!noAuth && !probe) return undefined
  return (url, init) => {
    const headers = new Headers(init?.headers)
    if (noAuth) headers.delete('authorization')
    return fetch(url, { ...init, headers, ...(probe ? { redirect: 'error' } : {}) })
  }
}

// Provider error bodies can include echoed secrets. Only return stable diagnostics to the renderer.
function reason(error: unknown): string {
  const e = error as { statusCode?: number; name?: string; message?: string; responseBody?: string }
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') return 'timeout'
  if (e?.statusCode === 429 && /quota|insufficient|billing|balance/i.test(e.responseBody || e.message || '')) return 'quota'
  if (e?.statusCode && e.statusCode >= 400) return 'http_' + e.statusCode
  if (e?.statusCode || /ParseError|ValidationError|InvalidResponse|EmptyResponse/.test(e?.name ?? '')) return 'invalidResponse'
  if (/credential|certificate|private key|project id|api key/i.test(e?.message ?? '')) return 'credentials'
  return 'network'
}

export async function probeModel(create: () => Promise<LanguageModelV1>, kind: ModelProbe = 'text'):
Promise<ValidationResult & { latency?: number }> {
  const start = Date.now()
  const signal = AbortSignal.timeout(25_000)
  const pass = () => ({ valid: true, latency: Date.now() - start })
  const fail = (code: string) => ({ valid: false, errors: [code] })
  try {
    const model = await create()
    const options: Parameters<LanguageModelV1['doGenerate']>[0] = {
      abortSignal: signal, inputFormat: 'messages', maxTokens: 128,
      providerMetadata: model.provider === 'openai.responses' ? { openai: { store: false } } : undefined,
      mode: kind === 'tools' ? {
        type: 'regular',
        tools: [{ type: 'function', name: 'ping', parameters: { type: 'object', properties: {}, additionalProperties: false } }],
        toolChoice: { type: 'tool', toolName: 'ping' },
      } : { type: 'regular' },
      prompt: [{ role: 'user', content: kind === 'image'
        ? [{ type: 'image', image: Buffer.from(blue, 'base64'), mimeType: 'image/png' },
          { type: 'text', text: 'Name the image color in one English word.' }]
        : [{ type: 'text', text: kind === 'tools' ? 'Call ping once.' : 'Reply only OK.' }] }],
    }
    if (kind === 'stream') {
      const { stream } = await model.doStream(options)
      const reader = stream.getReader()
      let received = false
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value.type === 'error') return fail('invalidResponse')
          if (value.type === 'text-delta' && value.textDelta.trim()) received = true
          if (value.type === 'finish' && value.finishReason === 'error') return fail('invalidResponse')
        }
      } finally { await reader.cancel().catch(() => {}) }
      return received ? pass() : fail('emptyReply')
    }
    const reply = await model.doGenerate(options)
    if (reply.finishReason === 'error') return fail('invalidResponse')
    if (kind === 'tools') {
      const call = reply.toolCalls?.find(t => t.toolName === 'ping')
      if (!call || !/^\{\s*\}$/.test(call.args.trim())) return fail('noToolCall')
    } else if (!reply.text?.trim()) return fail('emptyReply')
    else if (kind === 'image' && !/\bblue\b/i.test(reply.text)) return fail('wrongColor')
    return pass()
  } catch (err) { return fail(signal.aborted ? 'timeout' : reason(err)) }
}
