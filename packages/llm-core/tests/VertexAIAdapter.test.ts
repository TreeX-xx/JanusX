import { afterEach, expect, it, vi } from 'vitest'
import type { GoogleVertexProviderSettings } from '@ai-sdk/google-vertex'
import { VertexAIAdapter } from '../src/adapters/vertex-ai/VertexAIAdapter'
import { AuthType, type ProviderSettings } from '../src/core/types'

const mocks = vi.hoisted(() => ({
  createVertex: vi.fn<(options: GoogleVertexProviderSettings) => () => object>(() => () => ({})),
  macProxyEnvironment: vi.fn<(env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv>(),
}))
vi.mock('@ai-sdk/google-vertex', () => ({ createVertex: mocks.createVertex }))
vi.mock('../src/utils/mac-system-proxy', () => ({ macProxyEnvironment: mocks.macProxyEnvironment }))

const settings: ProviderSettings = {
  id: 'vertex', name: 'Vertex AI', authType: AuthType.VERTEX_AI,
  vertexAI: { projectId: 'project', region: 'global', serviceAccountPath: '/credentials.json' },
}

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('uses one macOS route for token exchange and generation, refreshing it for cached models', async () => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin')
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response())
  vi.stubGlobal('fetch', fetch)
  mocks.macProxyEnvironment.mockReturnValue({ HTTPS_PROXY: 'http://127.0.0.1:7897', NO_PROXY: 'localhost' })

  const adapter = new VertexAIAdapter()
  try {
    await adapter.createLanguageModel(settings, 'gemini-test')
    const options = mocks.createVertex.mock.lastCall![0]
    const tokenFetch = options.googleAuthOptions?.clientOptions?.transporterOptions?.fetchImplementation
    expect(options.googleAuthOptions?.keyFilename).toBe(settings.vertexAI?.serviceAccountPath)
    expect(tokenFetch).toBe(options.fetch)
    await tokenFetch!('https://oauth2.googleapis.com/token')
    await options.fetch!('https://aiplatform.googleapis.com')
    const route = fetch.mock.calls[0]?.[1]?.dispatcher
    expect(route).toBeDefined()
    expect(fetch.mock.calls[1]?.[1]?.dispatcher).toBe(route)

    mocks.macProxyEnvironment.mockReturnValue({ HTTPS_PROXY: 'http://127.0.0.1:7898', NO_PROXY: 'localhost' })
    await options.fetch!('https://aiplatform.googleapis.com')
    expect(fetch.mock.lastCall?.[1]?.dispatcher).toBeDefined()
    expect(fetch.mock.lastCall?.[1]?.dispatcher).not.toBe(route)

    mocks.macProxyEnvironment.mockReturnValue(process.env)
    await tokenFetch!('https://oauth2.googleapis.com/token')
    expect(fetch.mock.lastCall?.[1]?.dispatcher).toBeUndefined()
  } finally {
    await adapter.dispose()
  }
})
