// Node utility process adapter. Model credentials and the user's configuration stay in the host.
import { join } from 'node:path'
import type { JsonValue } from '@janusx/plugin-sdk'
import type { NativePeer } from '@janusx/plugin-sdk/native'
import { DEFAULT_PERSONAL_MEMORY_SETTINGS, type PersonalMemorySettings } from '../../../src/shared/personal-memory-settings'
import type { KnowledgeSettings } from '../../../src/shared/knowledge-settings'

let peer: NativePeer
let profileDirectory: string
let enabled = false
export function initializePlatform(host: NativePeer, applicationDirectory: string) {
  peer = host
  profileDirectory = applicationDirectory
  enabled = true
}
export function stopPlatform() { enabled = false }
export function memoryWorkspaceDirectory() { return join(profileDirectory, 'janusx', 'workspaces') }
export const configService = {
  getExperimentalFeatures: async () => ({ persona: enabled }),
  getPersonalMemorySettings: async () => enabled ? await peer.call('profile.settings.read', null) as unknown as PersonalMemorySettings : DEFAULT_PERSONAL_MEMORY_SETTINGS,
  updatePersonalMemorySettings: (input: Partial<PersonalMemorySettings>) => peer.call('profile.settings.update', input) as unknown as Promise<PersonalMemorySettings>,
  getKnowledgeSettings: () => peer.call('profile.processing.read', null) as unknown as Promise<KnowledgeSettings>,
}
type Model = { providerId: string; modelId: string }
export const llmService = {
  async getDefaultModel() {
    const selected = await peer.call('models.select', { providerId: '' }) as Model
    return { provider: { id: selected.providerId }, modelId: selected.modelId }
  },
  async getLanguageModel(_consumer: string, providerId: string, modelId: string): Promise<Model> { return { providerId, modelId } },
}
export async function generateObject(options: { model: Model; system: string; messages: { content: string }[]; temperature: number; abortSignal: AbortSignal }) {
  const { text } = await peer.call('models.generate', {
    ...options.model, system: options.system + '\nReturn a JSON object with a facts array. Each fact has content, concepts, files, tags, confidence (0..1), kind, and optional supersedes.',
    prompt: options.messages.map(message => message.content).join('\n'), temperature: options.temperature,
  }, options.abortSignal, 120_000) as { text: string }
  return { object: JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, '')) as JsonValue }
}
