// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
import { watch } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { JsonValue } from '@janusx/plugin-sdk'
import { NativeServiceError, type NativePluginImplementation, type NativePeer } from '@janusx/plugin-sdk/native'
import type { ProfileViewAPI } from '../../../src/shared/personal-profile-plugin'
import { profileViewMethods } from '../../../src/shared/personal-profile-plugin'
import { getUserMemoryOverview } from '../../../src/main/knowledge/user-overview-service'
import { userProfileService } from '../../../src/main/knowledge/user-profile-service'
import { knowledgeReviewService, listProposedUserFactCandidates } from '../../../src/main/knowledge/review-service'
import { observationRevocationContext } from '../../../src/main/knowledge/observation-revocation'
import { importLegacyPersonalMemory } from '../../../src/main/knowledge/legacy-memory-migration'
import { migrateLegacyEpisodes } from '../../../src/main/knowledge/legacy-episode-migration'
import { forgetPersonalMemory } from '../../../src/main/knowledge/personal-memory-forgetting'
import { proposePersonalMemoryCorrection } from '../../../src/main/knowledge/personal-memory-correction'
import { knowledgeContextService } from '../../../src/main/knowledge/context-service'
import { captureEngineeringUserMemory } from '../../../src/main/knowledge/engineering-user-memory'
import { capturePersonChatTurn, capturePersonEpisodeFromTurn } from '../../../src/main/knowledge/user-turn-capture'
import { recordUserMemoryAccessBestEffort } from '../../../src/main/knowledge/memory-access'
import { agentTurnRecorder } from '../../../src/main/knowledge/agent-turn-recorder'
import { settleMemoryMutations } from '../../../src/main/knowledge/memory-domain-controls'
import { knowledgeProcessingQueue } from '../../../src/main/knowledge/processing-queue'
import { executeMemoryForget, executeMemorySave, executeMemorySearch } from './agent-tools'
import { initializeProfileStorage } from './migration'
import { configService, initializePlatform, stopPlatform } from './platform'
import { legacyOperations } from './legacy-api'
import { startProfileQueue } from './queue'

const startContext = z.object({ directory: z.string(), applicationDataDirectory: z.string(), legacyMemoryDirectory: z.string().optional(), allowLegacyImport: z.boolean() })
const views: ProfileViewAPI = {
  userMemoryOverview: getUserMemoryOverview,
  personalProfileEditContext: () => userProfileService.editContext(),
  savePersonalProfile: input => userProfileService.replace(input),
  listCandidates: listProposedUserFactCandidates,
  factReviewContext: input => knowledgeReviewService.factReviewContext(input),
  rejectCandidate: input => knowledgeReviewService.rejectCandidate(input),
  applyCandidate: input => knowledgeReviewService.applyCandidate(input),
  observationRevocationContext,
  importLegacyPersonalMemory, migrateLegacyEpisodes, forgetPersonalMemory, proposePersonalMemoryCorrection,
  getPersonalSettings: configService.getPersonalMemorySettings,
  async updatePersonalSettings(input) {
    const settings = await configService.updatePersonalMemorySettings(input)
    await settleMemoryMutations()
    return settings
  },
}
const publicMethods = new Map(Object.entries(profileViewMethods).map(([name, method]) =>
  [method as string, views[name as keyof ProfileViewAPI] as (value: unknown) => Promise<unknown>]))
const json = (value: unknown): JsonValue => JSON.parse(JSON.stringify(value ?? null))
type Arg<F extends (...args: never[]) => unknown, N extends number = 0> = Parameters<F>[N]
type MemoryInput = { input: Record<string, unknown>; event?: Arg<typeof executeMemorySave, 1> }

const legacyMethods = new Map<string, (value: never) => unknown>(Object.entries({ ...views, ...legacyOperations }))

// Only the verified host may call these private methods. View requests are checked against the manifest.
async function hostCall(method: string, value: JsonValue, signal: AbortSignal) {
  if (method.startsWith('host.legacy.')) {
    const operation = legacyMethods.get(method.slice('host.legacy.'.length))
    if (!operation) throw new NativeServiceError('UNKNOWN_METHOD')
    return operation((value ?? undefined) as never)
  }
  switch (method) {
    case 'host.recall': return knowledgeContextService.searchUserOnly(z.object({ query: z.string() }).parse(value).query)
    case 'host.context': return knowledgeContextService.searchWithUser(value as unknown as Arg<typeof knowledgeContextService.searchWithUser>)
    case 'host.turn': return capturePersonChatTurn(value as Arg<typeof capturePersonChatTurn>)
    case 'host.episode': return capturePersonEpisodeFromTurn(value as Arg<typeof capturePersonEpisodeFromTurn>)
    case 'host.habit': {
      const { input, context } = value as unknown as { input: Arg<typeof captureEngineeringUserMemory>; context: Arg<typeof captureEngineeringUserMemory, 1> }
      const observation = await captureEngineeringUserMemory(input, context)
      if (observation) knowledgeProcessingQueue.scheduleImmediate(observation.workspaceId)
      return observation
    }
    case 'host.delivered': {
      const { receipt, requestId } = value as unknown as { receipt: Arg<typeof recordUserMemoryAccessBestEffort>; requestId: string }
      return recordUserMemoryAccessBestEffort(receipt, requestId, signal)
    }
    case 'host.user-memory.search': { const { input, event } = value as MemoryInput; return executeMemorySearch(input, event, signal) }
    case 'host.user-memory.save': { const { input, event } = value as MemoryInput; return executeMemorySave(input, event) }
    case 'host.user-memory.forget': return executeMemoryForget((value as MemoryInput).input)
    case 'host.terminal': {
      const { terminal, payload, semantic } = value as unknown as { terminal: Arg<typeof agentTurnRecorder.registerTerminal>; payload: Arg<typeof agentTurnRecorder.handleHookPayload>; semantic: Arg<typeof agentTurnRecorder.handleHookPayload, 1> }
      agentTurnRecorder.registerTerminal(terminal)
      return agentTurnRecorder.handleHookPayload(payload, semantic)
    }
    case 'host.terminal-close': return agentTurnRecorder.unregisterTerminal(z.string().parse(value))
    case 'host.terminals-reset': return agentTurnRecorder.dispose()
    case 'host.settings-settle': return settleMemoryMutations()
    default: throw new NativeServiceError('UNKNOWN_METHOD')
  }
}

export async function createProfileService(value: JsonValue, host: NativePeer): Promise<NativePluginImplementation> {
  const context = startContext.parse(value)
  initializePlatform(host, context.applicationDataDirectory)
  const settings = await configService.getPersonalMemorySettings()
  await initializeProfileStorage(context.directory, context.allowLegacyImport
    ? context.legacyMemoryDirectory ?? join(context.applicationDataDirectory, 'janusx', 'knowledge') : undefined, settings.inferEngineeringHabits)
  const startup = startProfileQueue()
  agentTurnRecorder.setEventSink(event => { void host.call('profile.terminal-event', json(event)).catch(() => {}) })

  const facts = join(context.directory, 'memory', 'facts')
  await mkdir(facts, { recursive: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  // Count updates include background proposals and multiple open views. No memory text crosses this channel.
  function scheduleCount() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      void listProposedUserFactCandidates().then(rows => { if (!closed) return host.call('profile.badge.update', rows.length) }).catch(() => {})
    }, 100)
  }
  const watcher = watch(facts, (_event, name) => { if (!name || name === 'candidates.jsonl') scheduleCount() })
  watcher.on('error', () => { if (!closed) scheduleCount() })
  scheduleCount()
  return {
    async call(method, value, signal) {
      signal.throwIfAborted()
      if (method.startsWith('host.')) return json(await hostCall(method, value, signal))
      const action = publicMethods.get(method)
      if (!action) throw new NativeServiceError('UNKNOWN_METHOD')
      const { input } = z.object({ input: z.unknown() }).parse(value)
      try { return { ok: true, value: json(await action(input)) } }
      catch (cause) {
        const message = cause instanceof Error ? cause.message : ''
        // The views use these conflict categories to offer reload/review. Never expose paths or record text.
        const reason = ['Personal profile changed', 'Personal profile contains forgotten content', 'Personal correction', 'Legacy '].find(prefix => message.startsWith(prefix))
        return { ok: false, error: reason ?? 'Memory operation failed' }
      }
    },
    async stop() {
      closed = true
      watcher.close()
      clearTimeout(timer)
      stopPlatform()
      agentTurnRecorder.dispose()
      knowledgeProcessingQueue.dispose()
      await startup
      await knowledgeProcessingQueue.drain()
      await settleMemoryMutations()
    },
  }
}
