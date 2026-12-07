import type {
  ProviderExtension,
  ProviderSettings,
  ProviderCapabilities,
  ModelInfo,
  ValidationResult,
  LanguageModelV1,
  EmbeddingModelV1
} from '../../core/types'
import type { GoogleVertexProviderSettings } from '@ai-sdk/google-vertex'
import { AuthType } from '../../core/types'
import { validateVertexAISettings } from '../../utils/validation'
import { ModelCreationError, wrapError } from '../../utils/errors'
import { EnvHttpProxyAgent, ProxyAgent } from 'undici'
import { macProxyEnvironment } from '../../utils/mac-system-proxy'
import { getProxyManager } from '../../utils/proxy'
import { withAiSdkV1StreamCompatibility } from '../../utils/stream-compat'

/**
 * 规范化 PEM 私钥格式
 * 将字面的 \n 转换为实际换行符，并确保格式正确
 */
function normalizePrivateKey(key: string): string {
  if (!key) return key
  
  // 移除首尾空白
  let normalized = key.trim()
  
  // 移除可能的外层引号
  if ((normalized.startsWith('"') && normalized.endsWith('"')) || 
      (normalized.startsWith("'") && normalized.endsWith("'"))) {
    normalized = normalized.slice(1, -1)
  }
  
  // 将字面的 \n 转换为实际换行符（支持多次转义）
  normalized = normalized.replace(/\\n/g, '\n')
  
  // 移除可能的多余空白行
  normalized = normalized.replace(/\n\s*\n/g, '\n')
  
  // 确保私钥以正确的 PEM 头开始
  if (!normalized.includes('-----BEGIN')) {
    throw new Error('私钥格式错误：缺少 PEM 头部标记（-----BEGIN ...-----）')
  }
  
  // 确保私钥以正确的 PEM 尾结束
  if (!normalized.includes('-----END')) {
    throw new Error('私钥格式错误：缺少 PEM 尾部标记（-----END ...-----）')
  }
  
  return normalized
}

export class VertexAIAdapter implements ProviderExtension {
  readonly id = 'vertex-ai'
  readonly name = 'Vertex AI'
  readonly authType = AuthType.VERTEX_AI
  private systemProxy?: { key: string; dispatcher: EnvHttpProxyAgent }

  readonly capabilities: ProviderCapabilities = {
    chat: true,
    completion: false,
    embedding: true,
    imageGeneration: true,
    reranking: false,
    transcription: false,
    speech: false
  }

  async createLanguageModel(
    settings: ProviderSettings,
    modelId: string
  ): Promise<LanguageModelV1> {
    try {
      const { createVertex } = await import('@ai-sdk/google-vertex')
      const vertexConfig = settings.vertexAI!

      const transport = this.transportOptions(vertexConfig.proxy)
      const vertexOptions: GoogleVertexProviderSettings = {
        project: vertexConfig.projectId,
        location: vertexConfig.region,
        ...transport,
      }

      if (!vertexConfig.useADC && vertexConfig.clientEmail && vertexConfig.privateKey) {
        vertexOptions.googleAuthOptions = {
          ...transport.googleAuthOptions,
          credentials: {
            client_email: vertexConfig.clientEmail,
            private_key: normalizePrivateKey(vertexConfig.privateKey),
          }
        }
      } else if (!vertexConfig.useADC && vertexConfig.serviceAccountJSON) {
        const keyData = JSON.parse(vertexConfig.serviceAccountJSON)
        vertexOptions.googleAuthOptions = {
          ...transport.googleAuthOptions,
          credentials: {
            client_email: keyData.client_email,
            private_key: normalizePrivateKey(keyData.private_key),
          }
        }
      } else if (!vertexConfig.useADC && vertexConfig.serviceAccountPath) {
        vertexOptions.googleAuthOptions = {
          ...transport.googleAuthOptions,
          keyFilename: vertexConfig.serviceAccountPath,
        }
      }

      const vertex = createVertex(vertexOptions)
      return withAiSdkV1StreamCompatibility(vertex(modelId) as any)
    } catch (error) {
      throw new ModelCreationError(
        this.id,
        modelId,
        wrapError(error, 'VERTEX_MODEL_CREATION_FAILED', {
          projectId: settings.vertexAI?.projectId,
          region: settings.vertexAI?.region,
          modelId
        })
      )
    }
  }

  async createEmbeddingModel(
    _settings: ProviderSettings,
    modelId: string
  ): Promise<EmbeddingModelV1> {
    try {
      const { createVertex } = await import('@ai-sdk/google-vertex')
      const vertexConfig = _settings.vertexAI!

      const transport = this.transportOptions(vertexConfig.proxy)
      const vertexOptions: GoogleVertexProviderSettings = {
        project: vertexConfig.projectId,
        location: vertexConfig.region,
        ...transport,
      }

      if (vertexConfig.clientEmail && vertexConfig.privateKey) {
        vertexOptions.googleAuthOptions = {
          ...transport.googleAuthOptions,
          credentials: {
            client_email: vertexConfig.clientEmail,
            private_key: normalizePrivateKey(vertexConfig.privateKey),
          }
        }
      } else if (vertexConfig.serviceAccountJSON) {
        const keyData = JSON.parse(vertexConfig.serviceAccountJSON)
        vertexOptions.googleAuthOptions = {
          ...transport.googleAuthOptions,
          credentials: {
            client_email: keyData.client_email,
            private_key: normalizePrivateKey(keyData.private_key),
          }
        }
      }

      const vertex = createVertex(vertexOptions)
      return vertex.embeddingModel(modelId) as any
    } catch (error) {
      throw new ModelCreationError(
        this.id,
        modelId,
        wrapError(error, 'VERTEX_EMBEDDING_CREATION_FAILED')
      )
    }
  }

  async listModels(settings: ProviderSettings): Promise<ModelInfo[]> {
    const modelIds = [...new Set((settings.models ?? [settings.modelId ?? ''])
      .map((modelId) => modelId.trim())
      .filter(Boolean))]
    return modelIds.map((modelId) => ({
          id: modelId,
          name: modelId,
          providerId: this.id,
          capabilities: { chat: true },
          supportsFunctionCalling: true,
          supportsVision: true,
          description: 'Configured Vertex AI model',
        }))
  }

  async validateSettings(settings: ProviderSettings): Promise<ValidationResult> {
    if (!settings.vertexAI) {
      return { valid: false, errors: ['缺少 Vertex AI 配置'] }
    }
    return validateVertexAISettings(settings.vertexAI)
  }

  async testConnection(
    settings: ProviderSettings,
    testModel?: string
  ): Promise<ValidationResult & { latency?: number }> {
    const startTime = Date.now()
    try {
      const model = await this.createLanguageModel(settings, testModel || this.getDefaultModel(settings))
      const { generateText } = await import('ai')
      await generateText({
        model: model as any,
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 1,
      })
      return { valid: true, latency: Date.now() - startTime }
    } catch (error: any) {
      return {
        valid: false,
        latency: Date.now() - startTime,
        errors: [error.message || String(error)]
      }
    }
  }

  getDefaultModel(settings: ProviderSettings): string {
    return settings.defaultModelId || settings.modelId || settings.models?.[0] || ''
  }

  async initialize(_settings: ProviderSettings): Promise<void> {
  }

  async dispose(): Promise<void> {
    await this.systemProxy?.dispatcher.close()
    this.systemProxy = undefined
  }

  private transportOptions(configProxy?: string): Pick<GoogleVertexProviderSettings, 'fetch' | 'googleAuthOptions'> {
    const proxy = configProxy?.trim()
    if (proxy || process.platform === 'darwin') {
      const dispatcher = proxy ? new ProxyAgent(proxy) : undefined
      const routedFetch: typeof fetch = (input, init) => {
        const route = dispatcher ?? this.macProxyDispatcher()
        // Node's fetch supports the workspace's Undici 7 dispatcher at runtime.
        const options = route ? { ...init, dispatcher: route } as unknown as RequestInit : init
        return fetch(input, options)
      }
      return {
        fetch: routedFetch,
        googleAuthOptions: { clientOptions: { transporterOptions: { fetchImplementation: routedFetch } } },
      }
    }

    const agent = getProxyManager().getAgent()
    return agent ? { googleAuthOptions: { clientOptions: { transporterOptions: { agent } } } } : {}
  }

  private macProxyDispatcher(): EnvHttpProxyAgent | undefined {
    const env = macProxyEnvironment(process.env)
    // An explicit environment proxy already has a dispatcher from ProxyManager.
    const settings = env === process.env ? undefined : {
      httpProxy: env.HTTP_PROXY,
      httpsProxy: env.HTTPS_PROXY,
      noProxy: env.NO_PROXY,
    }
    const key = settings && JSON.stringify(settings)
    if (key !== this.systemProxy?.key) {
      const previous = this.systemProxy
      this.systemProxy = settings && key ? { key, dispatcher: new EnvHttpProxyAgent(settings) } : undefined
      // Let streams on the prior route finish when the system proxy changes.
      void previous?.dispatcher.close().catch(() => undefined)
    }
    return this.systemProxy?.dispatcher
  }
}
