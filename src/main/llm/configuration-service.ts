import { app } from 'electron'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { ProviderSettings } from '@janusx/llm-core'
import { LLM_CONSUMERS, channelModel, channelModels, channelProtocol, supportsChannel, type AgentModelBinding, type ApplyBindingInput, type LlmConfiguration, type LlmConsumer } from '../../shared/llm-configuration'
import { llmConfigStore } from './ConfigStore'
import { llmService } from './LlmService'
import { ConnectionProjector } from './connection-projector'
import { SerialQueue } from '../lib/atomic-file'

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

// Only changes that affect the target CLI require a new write. A channel default
// is a suggestion for future selections, not an override for existing bindings.
function fingerprint(consumer: LlmConsumer, provider: ProviderSettings, model: string): string {
  const writesModels = consumer === 'pi' || consumer === 'opencode'
  return digest({
    model, protocol: channelProtocol(provider), baseURL: provider.baseURL, apiKey: provider.apiKey,
    name: consumer === 'codex' || consumer === 'opencode' ? provider.name : undefined,
    models: writesModels ? [...new Set([...channelModels(provider), model])].sort() : undefined,
  })
}
class ConfigurationService {
  private queue = new SerialQueue()
  private projector: ConnectionProjector | null = null
  private connections(): ConnectionProjector {
    return this.projector ??= new ConnectionProjector(join(app.getPath('userData'), 'janusx'))
  }
  async get(): Promise<LlmConfiguration> {
    const config = await llmConfigStore.get()
    for (const consumer of LLM_CONSUMERS) {
      const binding = config.bindings[consumer]
      const provider = binding.providerId ? config.providers[binding.providerId] : undefined
      if (binding.mode !== 'provider' || !provider || consumer === 'janus') continue
      const model = binding.modelId || channelModel(provider)
      const matches = binding.appliedFingerprint === fingerprint(consumer, provider, model)
        || binding.appliedFingerprint === digest({ provider, model }) // existing v3 receipts
      binding.fileChanged = !!binding.appliedFingerprint && !await this.connections().isCurrent(consumer)
      binding.needsApply = !matches || binding.fileChanged
    }
    return config
  }
  async save(provider: ProviderSettings) {
    return this.queue.run(async () => {
      const { bindings } = await llmConfigStore.get()
      const affected = LLM_CONSUMERS.filter(id => bindings[id].providerId === provider.id && !supportsChannel(id, provider))
      const coordinator = bindings.superagent
      if (affected.length || (provider.enabled === false && coordinator && 'providerId' in coordinator && coordinator.providerId === provider.id)) {
        return { success: false, error: 'Switch agents to another channel before disabling or changing the protocol.' }
      }
      return llmService.saveSharedProvider(provider)
    })
  }
  async apply(consumer: LlmConsumer, input: ApplyBindingInput): Promise<void> {
    return this.queue.run(async () => {
      if (!LLM_CONSUMERS.includes(consumer)) throw new Error('Unknown Agent')
      if (!input || !['provider', 'native', 'unconfigured'].includes(input.mode)) throw new Error('Invalid selection')
      if (input.mode === 'native' && consumer === 'janus') throw new Error('Janus requires an API channel')
      if (input.mode === 'unconfigured' && consumer !== 'janus') throw new Error('Use native configuration for external Agents')
      const config = await llmConfigStore.get()
      const provider = input.mode === 'provider' && input.providerId ? config.providers[input.providerId] : null
      let binding: AgentModelBinding = { mode: input.mode }
      if (input.mode === 'provider') {
        if (!provider || !supportsChannel(consumer, provider)) throw new Error('Channel protocol is incompatible with this Agent')
        const model = (input.modelId || channelModel(provider)).trim()
        if (!model || model.length > 256 || /[\r\n\0]/.test(model)) throw new Error('A valid model ID is required')
        binding = { mode: 'provider', providerId: provider.id, modelId: model, appliedFingerprint: fingerprint(consumer, provider, model) }
      }
      const commit = () => llmConfigStore.setBinding(consumer, binding)
      if (consumer === 'janus') await commit()
      else if (provider) await this.connections().apply(consumer, provider, binding.modelId!, commit, input.confirmOverwrite === true)
      else await this.connections().apply(consumer, null, '', commit)
    })
  }
}
export const configurationService = new ConfigurationService()
