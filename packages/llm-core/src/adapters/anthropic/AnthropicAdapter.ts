/**
 * @file Anthropic 原生适配器
 * @description Anthropic Messages API 适配器（x-api-key + anthropic-version），与 OpenAI 兼容接口并列
 * @module @janusx/llm-core/adapters/anthropic
 */

import type {
  ProviderExtension,
  ProviderSettings,
  ProviderCapabilities,
  ModelInfo,
  ValidationResult,
  LanguageModelV1,
} from '../../core/types'
import { AuthType } from '../../core/types'
import { validateAnthropicSettings } from '../../utils/validation'
import { ModelCreationError, wrapError } from '../../utils/errors'
import { probeModel, type ModelProbe, providerFetch } from '../../utils/model-probe'
import { withAiSdkV1StreamCompatibility } from '../../utils/stream-compat'
import { applyModelMetadata } from '../../registry/model-registry'

export const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com'
export const ANTHROPIC_DEFAULT_MODEL = 'claude-sonnet-4-20250514'
export const ANTHROPIC_VERSION_HEADER = '2023-06-01'

function messagesBase(baseURL?: string): string {
  const root = (baseURL?.trim() || ANTHROPIC_DEFAULT_BASE_URL).replace(/\/+$/, '')
  return root.endsWith('/v1') ? root : root + '/v1'
}

/**
 * Anthropic 原生适配器
 *
 * @description
 * 使用 Anthropic Messages API（非 OpenAI /chat/completions）：
 * - 官方端点与兼容中转均走同一形态（x-api-key + anthropic-version）
 * - 对话经 @ai-sdk/anthropic 接入 AI SDK，与 OpenAI/Vertex 并列
 */
export class AnthropicAdapter implements ProviderExtension {
  readonly id = 'anthropic'
  readonly name = 'Anthropic'
  readonly authType = AuthType.ANTHROPIC

  readonly capabilities: ProviderCapabilities = {
    chat: true,
    completion: false,
    embedding: false,
    imageGeneration: false,
    reranking: false,
    transcription: false,
    speech: false,
  }

  async createLanguageModel(settings: ProviderSettings, modelId: string, probe = false): Promise<LanguageModelV1> {
    try {
      const { createAnthropic } = await import('@ai-sdk/anthropic')
      const anthropic = createAnthropic({
        baseURL: messagesBase(settings.baseURL),
        fetch: providerFetch({ probe }),
        apiKey: settings.apiKey!,
      })
      const model = anthropic(modelId) as any
      return withAiSdkV1StreamCompatibility(model)
    } catch (error) {
      throw new ModelCreationError(
        this.id,
        modelId,
        wrapError(error, 'ANTHROPIC_MODEL_CREATION_FAILED', {
          baseURL: settings.baseURL,
          modelId,
        }),
      )
    }
  }

  async listModels(settings?: ProviderSettings): Promise<ModelInfo[]> {
    const configured = [...new Set((settings?.models ?? [settings?.modelId ?? '']).map((id) => id.trim()).filter(Boolean))]
    const base: ModelInfo[] = [
      {
        id: 'claude-sonnet-4-20250514',
        name: 'Claude Sonnet 4',
        providerId: this.id,
        capabilities: { chat: true },
        contextWindow: 200000,
        maxOutputTokens: 64000,
        supportsFunctionCalling: true,
        supportsVision: true,
        description: 'Balanced Claude model for code and chat',
      },
      {
        id: 'claude-opus-4-20250514',
        name: 'Claude Opus 4',
        providerId: this.id,
        capabilities: { chat: true },
        contextWindow: 200000,
        maxOutputTokens: 32000,
        supportsFunctionCalling: true,
        supportsVision: true,
        description: 'Most capable Claude model',
      },
      {
        id: 'claude-3-7-sonnet-20250219',
        name: 'Claude Sonnet 3.7',
        providerId: this.id,
        capabilities: { chat: true },
        contextWindow: 200000,
        maxOutputTokens: 64000,
        supportsFunctionCalling: true,
        supportsVision: true,
        description: 'Previous-generation Sonnet',
      },
      {
        id: 'claude-3-5-haiku-20241022',
        name: 'Claude Haiku 3.5',
        providerId: this.id,
        capabilities: { chat: true },
        contextWindow: 200000,
        maxOutputTokens: 8192,
        supportsFunctionCalling: true,
        supportsVision: false,
        description: 'Fast Claude model for light tasks',
      },
    ]
    const merged = configured.length > 0
      ? configured.map((id) => ({
          id,
          name: id,
          providerId: this.id,
          capabilities: { chat: true },
          supportsFunctionCalling: true,
          supportsVision: true,
          description: 'Configured Anthropic model',
        }) as ModelInfo)
      : base
    return merged.map((model) => applyModelMetadata(model))
  }

  async validateSettings(settings: ProviderSettings): Promise<ValidationResult> {
    const baseValidation = validateAnthropicSettings(settings)
    if (!baseValidation.valid) return baseValidation
    try {
      await import('@ai-sdk/anthropic')
      return { valid: true, warnings: ['配置格式正确，但未测试实际连接'] }
    } catch {
      return { valid: false, errors: ['@ai-sdk/anthropic 依赖不可用，请运行: npm install @ai-sdk/anthropic@1'] }
    }
  }

  testConnection(settings: ProviderSettings, testModel?: string, kind?: ModelProbe) {
    const id = testModel || settings.defaultModelId || settings.modelId || this.getDefaultModel(settings)
    return probeModel(() => this.createLanguageModel(settings, id, true), kind)
  }

  getDefaultModel(settings: ProviderSettings): string {
    return settings.defaultModelId || settings.modelId || settings.models?.[0] || ANTHROPIC_DEFAULT_MODEL
  }

  async initialize(_settings: ProviderSettings): Promise<void> {}

  async dispose(): Promise<void> {}
}
