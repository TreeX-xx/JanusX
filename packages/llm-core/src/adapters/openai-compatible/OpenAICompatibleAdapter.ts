/**
 * @file OpenAI Compatible Adapter
 * @description 标准 OpenAI API 兼容适配器，支持所有兼容 OpenAI API 的服务
 * @module @janusx/llm-core/adapters/openai-compatible
 */

import type {
  ProviderExtension,
  ProviderSettings,
  ProviderCapabilities,
  ModelInfo,
  ValidationResult,
  LanguageModelV1,
  EmbeddingModelV1
} from '../../core/types'
import { AuthType } from '../../core/types'
import { validateApiKeySettings } from '../../utils/validation'
import { ModelCreationError, wrapError } from '../../utils/errors'
import { probeModel, type ModelProbe, providerFetch } from '../../utils/model-probe'
import { withAiSdkV1StreamCompatibility } from '../../utils/stream-compat'
import { applyModelMetadata, getOpenRouterModelInfos } from '../../registry/model-registry'

/* ════════════════════════════════════════════════════════════
   OpenAI Compatible Adapter 实现
   ════════════════════════════════════════════════════════════ */

/**
 * OpenAI Compatible Adapter
 *
 * @description
 * 支持所有兼容 OpenAI API 标准的服务：
 * - OpenAI 官方 API
 * - Azure OpenAI
 * - DeepSeek
 * - Moonshot
 * - 智谱 AI
 * - 自定义部署的 OpenAI 兼容服务
 *
 * 依赖：
 * - @ai-sdk/openai (Vercel AI SDK)
 */
export class OpenAICompatibleAdapter implements ProviderExtension {
  readonly id = 'openai-compatible'
  readonly name = 'OpenAI Compatible'
  readonly authType = AuthType.API_KEY

  readonly capabilities: ProviderCapabilities = {
    chat: true,
    completion: true,
    embedding: true,
    imageGeneration: false, // 需要单独实现
    reranking: false,
    transcription: false,
    speech: false
  }

  /**
   * 创建语言模型实例
   *
   * @param settings Provider 配置
   * @param modelId 模型 ID（如 gpt-4, gpt-3.5-turbo）
   * @returns LanguageModelV1 实例
   */
  async createLanguageModel(
    settings: ProviderSettings,
    modelId: string,
    probe = false,
  ): Promise<LanguageModelV1> {
    try {
      // 动态导入 @ai-sdk/openai（避免打包体积）
      const { createOpenAI } = await import('@ai-sdk/openai')

      // 创建 OpenAI Provider
      const openai = createOpenAI({
        baseURL: settings.baseURL,
        apiKey: settings.authType === AuthType.NONE ? '' : settings.apiKey!,
        organization: settings.organization,
        fetch: providerFetch({ noAuth: settings.authType === AuthType.NONE, probe }),
      })

      // 创建语言模型
      // SDK v3 defaults to Responses. Generic relays still require Chat Completions.
      // weave:terminal-cli-providers
      const model = (settings.extra?.protocol === 'responses' ? openai.responses(modelId) : openai.chat(modelId)) as unknown as LanguageModelV1

      return withAiSdkV1StreamCompatibility(model)
    } catch (error) {
      throw new ModelCreationError(
        this.id,
        modelId,
        wrapError(error, 'OPENAI_MODEL_CREATION_FAILED', {
          baseURL: settings.baseURL,
          modelId
        })
      )
    }
  }

  /**
   * 创建嵌入模型实例
   *
   * @param settings Provider 配置
   * @param modelId 嵌入模型 ID（如 text-embedding-ada-002）
   * @returns EmbeddingModelV1 实例
   */
  async createEmbeddingModel(
    settings: ProviderSettings,
    modelId: string
  ): Promise<EmbeddingModelV1> {
    try {
      const { createOpenAI } = await import('@ai-sdk/openai')

      const openai = createOpenAI({
        baseURL: settings.baseURL,
        apiKey: settings.authType === AuthType.NONE ? '' : settings.apiKey!,
        organization: settings.organization,
        fetch: providerFetch({ noAuth: settings.authType === AuthType.NONE }),
      })

      // 创建嵌入模型
      const model = openai.embedding(modelId) as unknown as EmbeddingModelV1

      return model
    } catch (error) {
      throw new ModelCreationError(
        this.id,
        modelId,
        wrapError(error, 'OPENAI_EMBEDDING_MODEL_CREATION_FAILED', {
          baseURL: settings.baseURL,
          modelId
        })
      )
    }
  }

  /**
   * 获取可用模型列表
   *
   * @returns 模型信息数组
   *
   * @remarks
   * OpenAI Compatible 适配器返回常见模型列表
   * 实际可用模型取决于服务提供商
   */
  async listModels(settings?: ProviderSettings): Promise<ModelInfo[]> {
    if (isOpenRouterEndpoint(settings?.baseURL)) {
      return getOpenRouterModelInfos(this.id)
    }

    // 常见的 OpenAI 兼容模型
    const commonModels: ModelInfo[] = [
      // GPT-4 系列
      {
        id: 'gpt-4',
        name: 'GPT-4',
        providerId: this.id,
        capabilities: {
          chat: true,
          completion: true
        },
        contextWindow: 8192,
        maxOutputTokens: 4096,
        supportsFunctionCalling: true,
        supportsVision: false,
        description: 'Most capable GPT-4 model'
      },
      {
        id: 'gpt-4-turbo',
        name: 'GPT-4 Turbo',
        providerId: this.id,
        capabilities: {
          chat: true,
          completion: true
        },
        contextWindow: 128000,
        maxOutputTokens: 4096,
        supportsFunctionCalling: true,
        supportsVision: true,
        description: 'Latest GPT-4 Turbo with vision'
      },
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        providerId: this.id,
        capabilities: {
          chat: true,
          completion: true
        },
        contextWindow: 128000,
        maxOutputTokens: 4096,
        supportsFunctionCalling: true,
        supportsVision: true,
        description: 'GPT-4 Optimized for speed and cost'
      },

      // GPT-3.5 系列
      {
        id: 'gpt-3.5-turbo',
        name: 'GPT-3.5 Turbo',
        providerId: this.id,
        capabilities: {
          chat: true,
          completion: true
        },
        contextWindow: 16385,
        maxOutputTokens: 4096,
        supportsFunctionCalling: true,
        supportsVision: false,
        description: 'Fast and cost-effective model'
      },

      // Embedding 模型
      {
        id: 'text-embedding-ada-002',
        name: 'Text Embedding Ada 002',
        providerId: this.id,
        capabilities: {
          embedding: true
        },
        contextWindow: 8191,
        description: 'OpenAI embedding model'
      },
      {
        id: 'text-embedding-3-small',
        name: 'Text Embedding 3 Small',
        providerId: this.id,
        capabilities: {
          embedding: true
        },
        contextWindow: 8191,
        description: 'Smaller, faster embedding model'
      },
      {
        id: 'text-embedding-3-large',
        name: 'Text Embedding 3 Large',
        providerId: this.id,
        capabilities: {
          embedding: true
        },
        contextWindow: 8191,
        description: 'More capable embedding model'
      }
    ]

    // TODO: 未来可以调用 OpenAI API 的 /models 端点动态获取
    // 但需要处理不同服务商返回格式不一致的问题

    return commonModels.map(model => applyModelMetadata(model))
  }

  /**
   * 验证配置有效性
   *
   * @param settings Provider 配置
   * @returns 验证结果
   */
  async validateSettings(settings: ProviderSettings): Promise<ValidationResult> {
    // 1. 基础验证（字段完整性）
    const baseValidation = validateApiKeySettings(settings)
    if (!baseValidation.valid) {
      return baseValidation
    }

    // 2. 连接测试（可选，尝试创建一个简单模型）
    try {
      // 尝试导入依赖
      await import('@ai-sdk/openai')

      // 可以进一步测试连接（发送一个 test request）
      // 但为了避免消耗 API 配额，这里仅验证依赖可用
      return {
        valid: true,
        warnings: ['配置格式正确，但未测试实际连接']
      }
    } catch {
      return {
        valid: false,
        errors: [
          '@ai-sdk/openai 依赖不可用，请运行: npm install @ai-sdk/openai'
        ]
      }
    }
  }

  testConnection(settings: ProviderSettings, testModel?: string, kind?: ModelProbe) {
    const id = testModel || settings.defaultModelId || settings.modelId || this.getDefaultModel(settings)
    return probeModel(() => this.createLanguageModel(settings, id, true), kind)
  }

  getDefaultModel(settings: ProviderSettings): string {
    // 根据 baseURL 推断默认模型
    const baseURL = settings.baseURL?.toLowerCase() || ''

    // DeepSeek
    if (baseURL.includes('deepseek')) {
      return 'deepseek-chat'
    }

    // Moonshot
    if (baseURL.includes('moonshot')) {
      return 'moonshot-v1-8k'
    }

    // 智谱 AI
    if (baseURL.includes('zhipuai') || baseURL.includes('bigmodel')) {
      return 'glm-4'
    }

    // 默认 OpenAI
    return 'gpt-4o'
  }

  /**
   * 生命周期钩子：初始化
   */
  async initialize(_settings: ProviderSettings): Promise<void> {
    void _settings
    // OpenAI Compatible 无需特殊初始化
  }

  /**
   * 生命周期钩子：销毁
   */
  async dispose(): Promise<void> {
    // 清理资源（如果有的话）
  }
}

function isOpenRouterEndpoint(baseURL: string | undefined): boolean {
  return baseURL?.toLowerCase().includes('openrouter.ai') ?? false
}
