// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
import type { NativePluginService } from '../plugins/native-service'
import type { JsonValue } from '@janusx/plugin-sdk'
import type { UserMemoryDelivery } from '../../shared/memory-strength'
import type { KnowledgeContextRequest, KnowledgeContextResult } from '../../shared/knowledge'
import type { UserRecallResult } from '../knowledge/user-recall-service'
import type { captureEngineeringUserMemory as captureEngineering } from '../knowledge/engineering-user-memory'
import type { capturePersonChatTurn as captureTurn, capturePersonEpisodeFromTurn as captureEpisode } from '../knowledge/user-turn-capture'
import { configService } from '../config/service'

let getActive: (projectId?: string) => NativePluginService | undefined = () => undefined
export function connectProfilePlugin(resolve: typeof getActive) { getActive = resolve }
export function activeProfilePlugin(projectId?: string) { return getActive(projectId) }

export async function callProfile<T>(service: NativePluginService, method: string, input: unknown, signal?: AbortSignal): Promise<T> {
  // Optional fields in native packets must be omitted, including inside arrays of messages and evidence.
  const value = JSON.parse(JSON.stringify(input ?? null)) as JsonValue
  const result = await service.call(method, value, signal ? AbortSignal.any([service.signal, signal]) : service.signal)
  if (!service.active) throw new Error('Personal profile was disabled')
  return result as T
}
type Setting = 'useInChat' | 'inferEngineeringHabits' | 'captureConversations'
export async function allowedProfile(setting: Setting, projectId?: string) {
  const service = getActive(projectId)
  if (!service || !(await configService.getPersonalMemorySettings())[setting] || getActive(projectId) !== service) return
  return service
}

function emptyProject(request: KnowledgeContextRequest): KnowledgeContextResult {
  const bound = (value: number | undefined, fallback: number) => Number.isFinite(value) ? Math.max(0, Math.floor(value!)) : fallback
  return { items: [], compactContext: '', truncated: false, eligibleCount: 0,
    maxItems: bound(request.maxItems, 8), maxChars: bound(request.maxChars, 4000) }
}
export const profileChatContext = {
  search: async (request: KnowledgeContextRequest) => emptyProject(request),
  async searchUserOnly(query: string): Promise<UserRecallResult> {
    const service = await allowedProfile('useInChat')
    if (service) return callProfile(service, 'host.recall', { query }, AbortSignal.timeout(3000))
    return { items: [], compactContext: '', eligibleCount: 0, truncated: false, maxItems: 5, maxChars: 2000 }
  },
  async searchWithUser(request: KnowledgeContextRequest): Promise<KnowledgeContextResult> {
    const service = await allowedProfile('useInChat')
    if (service) return callProfile(service, 'host.context', request, AbortSignal.timeout(3000))
    return emptyProject(request)
  },
}

export const capturePersonChatTurn: typeof captureTurn = input => capturePersonal('host.turn', input)
export const capturePersonEpisodeFromTurn: typeof captureEpisode = input => capturePersonal('host.episode', input)
async function capturePersonal(method: string, input: Parameters<typeof captureTurn>[0]) {
  try {
    const service = await allowedProfile('captureConversations')
    if (service) await callProfile(service, method, input, AbortSignal.timeout(3000))
  } catch { /* A cancelled or unavailable optional memory service must not interrupt chat. */ }
}
export const captureEngineeringUserMemory: typeof captureEngineering = async (input, context) => {
  if (context.speaker !== 'user') return
  try {
    const service = await allowedProfile('inferEngineeringHabits', input.workspaceId)
    if (service) return (await callProfile<Awaited<ReturnType<typeof captureEngineering>> | null>(service, 'host.habit', { input, context }, AbortSignal.timeout(3000))) ?? undefined
  } catch { /* Chat continues if the optional service goes away. */ }
}
export async function recordUserMemoryAccessBestEffort(receipt: UserMemoryDelivery | undefined, requestId: string, signal?: AbortSignal) {
  if (!receipt?.facts.length || signal?.aborted) return
  try {
    const service = await allowedProfile('useInChat')
    if (service) {
      const timeout = AbortSignal.timeout(3000)
      await callProfile(service, 'host.delivered', { receipt, requestId }, signal ? AbortSignal.any([signal, timeout]) : timeout)
    }
  } catch { /* Delivery accounting is best effort. */ }
}
