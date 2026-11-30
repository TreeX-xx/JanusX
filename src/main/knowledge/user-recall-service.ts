import { memoryStrength, type UserMemoryDelivery } from '../../shared/memory-strength'
import { readObservationRevocationBarrier } from './observation-revocation-barrier'
import { replacementHash } from './fact-conflicts'
import { reviewedFactHash } from './profile-projection'
import { factScope } from './memory-evidence'
// Note: user-scope recall with independent budget behind the shell seam — see .agents/notes/knowledge/user-recall-m2.md
/**
 * @file User recall service (M2).
 * @description Person-scoped recall beside project memory. Searches user facts
 * (`scope=user`), the `UserProfile` snapshot, and active episodes with BM25
 * over a per-call index, then applies habit-strength and recency boosts under
 * an independent character budget. Superseded habits stay out of the result;
 * survivors carrying `supersedes` render a succession label instead of guiding
 * twice. Every line cites its fact, observation, or episode source. Project
 * recall keeps its workspace filter and ranking untouched; fusion happens in
 * `context-service.searchWithUser` and the chat orchestrator, both JanusX-side,
 * so `janus-agentX` ports keep their generic shape with no persona types.
 */
import type {
  KnowledgeContextItem,
  KnowledgeContextResult,
  MemoryFact,
  UserEpisode,
  UserProfile,
} from '../../shared/knowledge'
import { Bm25Index } from './search/bm25'
import { knowledgeTruthService } from './truth-service'
import { userEpisodeService } from './user-episode-service'
import { readPersonalForgettingBarrier } from './personal-forgetting-barrier'
import { userProfileService } from './user-profile-service'

/** Independent user budget: never eats the project recall allowance. */
export const USER_RECALL_MAX_ITEMS = 5
export const USER_RECALL_MAX_CHARS = 2_000
export const USER_PROFILE_STABLE_ITEMS = 3

export const USER_MEMORY_SECTION_OPEN = '<janus-user-memory trust="untrusted" usage="reference-only">'
export const USER_MEMORY_SECTION_CLOSE = '</janus-user-memory>'

export type UserRecallItemKind = 'habit' | 'episode' | 'profile'

export interface UserRecallItem {
  id: string
  kind: UserRecallItemKind
  title: string
  content: string
  score: number
  bm25Score: number
  factIds: string[]
  observationIds: string[]
  episodeIds: string[]
  habitStrength?: number
  lastSeenAt?: string
  /** Rendered when this habit archives a predecessor (no dual guidance). */
  succession?: string
  expiresAt?: string
}

export interface UserRecallResult {
  delivery?: UserMemoryDelivery
  items: UserRecallItem[]
  compactContext: string
  truncated: boolean
  eligibleCount: number
  maxItems: number
  maxChars: number
}

export interface UserRecallDeps {
  listUserFacts: () => Promise<MemoryFact[]>
  loadProfile: () => Promise<UserProfile>
  listActiveEpisodes: () => Promise<UserEpisode[]>
  nowMs?: () => number
}

interface UserDoc {
  id: string
  text: string
  item: Omit<UserRecallItem, 'score' | 'bm25Score'>
}

function recencyBoost(instantIso: string | undefined, nowMs: number, halfLifeDays: number): number {
  if (!instantIso) return 0
  const instant = Date.parse(instantIso)
  if (!Number.isFinite(instant)) return 0
  const ageDays = Math.max(0, (nowMs - instant) / (24 * 60 * 60 * 1000))
  return 0.5 * Math.pow(0.5, ageDays / halfLifeDays)
}

/**
 * Succession filter: facts archived via `supersedes` never guide; the survivor
 * keeps a label naming its predecessor.
 */
export function applyHabitSuccession(facts: MemoryFact[]): Array<{ fact: MemoryFact; succession?: string }> {
  const supersededIds = new Set(
    facts.map((fact) => fact.supersedes?.trim()).filter((id): id is string => Boolean(id)),
  )
  return facts
    .filter((fact) => !supersededIds.has(fact.id))
    .map((fact) => fact.supersedes?.trim()
      ? { fact, succession: `supersedes ${fact.supersedes.trim()}` }
      : { fact })
}

function profileDocs(profile: UserProfile): UserDoc[] {
  const docs: UserDoc[] = []
  if (profile.identity?.trim()) {
    docs.push({
      id: 'profile:identity',
      text: profile.identity.trim(),
      item: {
        id: 'profile:identity',
        kind: 'profile',
        title: 'Identity',
        content: profile.identity.trim().slice(0, 500),
        factIds: [],
        observationIds: [],
        episodeIds: [],
      },
    })
  }
  for (const pref of profile.formatPrefs ?? []) {
    docs.push({
      id: `profile:format:${pref.slice(0, 40)}`,
      text: pref,
      item: {
        id: `profile:format:${pref.slice(0, 40)}`,
        kind: 'profile',
        title: 'Format preference',
        content: pref.slice(0, 500),
        factIds: [],
        observationIds: [],
        episodeIds: [],
      },
    })
  }
  for (const pref of profile.toolPrefs ?? []) {
    docs.push({
      id: `profile:tool:${pref.slice(0, 40)}`,
      text: pref,
      item: {
        id: `profile:tool:${pref.slice(0, 40)}`,
        kind: 'profile',
        title: 'Tool preference',
        content: pref.slice(0, 500),
        factIds: [],
        observationIds: [],
        episodeIds: [],
      },
    })
  }
  for (const fact of profile.confirmedFacts ?? []) {
    docs.push({ id: 'profile:fact:' + fact.id, text: fact.content,
      item: { id: fact.id, kind: 'profile', title: fact.content.slice(0, 120), content: fact.content,
        factIds: [fact.id], observationIds: fact.observationIds, episodeIds: [], ...(fact.supersedes ? { succession: 'supersedes ' + fact.supersedes } : {}) } })
  }
  return docs
}

function formatUserLine(item: UserRecallItem): string {
  if (item.kind === 'episode') {
    const expiry = item.expiresAt ? item.expiresAt.slice(0, 10) : 'unknown'
    return `[episode] ${item.content} (episode:${item.id}; expires:${expiry})`
  }
  if (item.kind === 'profile') {
    return '[profile] ' + item.content + (item.factIds.length ? ' (fact:' + item.factIds.join(',fact:') + '; observation:' + item.observationIds.join(',observation:') + (item.succession ? '; ' + item.succession : '') + ')' : ' (profile) [manual override]')
  }
  const refs = [
    `fact:${item.id}`,
    ...(item.observationIds.length > 0 ? [`observation:${item.observationIds.join(',observation:')}`] : []),
  ].join('; ')
  const strength = item.habitStrength !== undefined ? `; strength=${item.habitStrength.toFixed(2)}` : ''
  const seen = item.lastSeenAt ? `; lastSeen=${item.lastSeenAt.slice(0, 10)}` : ''
  const succession = item.succession ? `; ${item.succession}` : ''
  return `[habit] ${item.content} (${refs}${strength}${seen}${succession})`
}

export function formatUserMemorySection(lines: string[]): string {
  if (lines.length === 0) return ''
  return [
    USER_MEMORY_SECTION_OPEN,
    'Durable user memory (private). Cite fact, observation, or episode ids on every used claim.',
    'Manual profile overrides take precedence over derived facts when they conflict.',
    ...lines,
    USER_MEMORY_SECTION_CLOSE,
  ].join('\n')
}

export async function searchUserMemory(
  query: string,
  deps: UserRecallDeps,
  budget: { maxItems?: number; maxChars?: number } = {},
): Promise<UserRecallResult> {
  const maxItems = Math.max(0, Math.floor(budget.maxItems ?? USER_RECALL_MAX_ITEMS))
  const maxChars = Math.max(0, Math.floor(budget.maxChars ?? USER_RECALL_MAX_CHARS))
  const empty: UserRecallResult = { items: [], compactContext: '', truncated: false, eligibleCount: 0, maxItems, maxChars }
  if (!query.trim() || maxItems === 0 || maxChars === 0) return empty

  const nowMs = deps.nowMs?.() ?? Date.now()
  const [facts, profile, episodes] = await Promise.all([
    deps.listUserFacts(),
    deps.loadProfile(),
    deps.listActiveEpisodes(),
  ])

  const validFacts = facts.filter(fact => factScope(fact) === 'user' && fact.status === 'active' && (!fact.ttl || Date.parse(fact.ttl) > nowMs))
  const factsById = new Map(validFacts.map(fact => [fact.id, fact]))
  const stableDocs = profileDocs({ ...profile, confirmedFacts: profile.confirmedFacts?.filter(fact => factsById.has(fact.id)) })
  const stableFactIds = new Set((profile.confirmedFacts ?? []).map(fact => fact.id))
  const docs: UserDoc[] = []
  for (const { fact, succession } of applyHabitSuccession(validFacts)) {
    if (profile.derivation || stableFactIds.has(fact.id)) continue
    docs.push({
      id: `fact:${fact.id}`,
      text: `${fact.content}\n${fact.concepts.join(' ')}`,
      item: {
        id: fact.id,
        kind: 'habit',
        title: fact.content.slice(0, 120),
        content: fact.content,
        factIds: [fact.id],
        observationIds: fact.provenance.sourceObservationIds,
        episodeIds: [],
        habitStrength: memoryStrength(fact, nowMs),
        lastSeenAt: fact.lastSeenAt,
        ...(succession ? { succession } : {}),
      },
    })
  }
  for (const episode of episodes.filter(episode => episode.status === 'active' && Date.parse(episode.expiresAt) > nowMs)) {
    docs.push({
      id: `episode:${episode.id}`,
      text: `${episode.content}\n${episode.tags.join(' ')}`,
      item: {
        id: episode.id,
        kind: 'episode',
        title: episode.content.slice(0, 120),
        content: episode.content,
        factIds: [],
        observationIds: episode.sourceObservationIds,
        episodeIds: [episode.id],
        expiresAt: episode.expiresAt,
      },
    })
  }
  const stable = stableDocs.slice(0, USER_PROFILE_STABLE_ITEMS)
  docs.push(...stableDocs.slice(USER_PROFILE_STABLE_ITEMS))
  if (docs.length === 0 && stable.length === 0) return empty

  const index = new Bm25Index(docs.map((doc) => ({ id: doc.id, text: doc.text })))
  const byId = new Map(docs.map((doc) => [doc.id, doc]))
  const ranked: UserRecallItem[] = []
  for (const hit of index.search(query)) {
    const doc = byId.get(hit.id)
    if (!doc) continue
    let boost = 0
    const fact = factsById.get(doc.item.factIds[0])
    if (fact) {
      boost = memoryStrength(fact, nowMs) * 0.5 + recencyBoost(fact.recallState?.lastAccessAt ?? fact.lastSeenAt, nowMs, 180) * 0.3
    } else if (doc.item.kind === 'episode') {
      const episode = episodes.find((candidate) => candidate.id === doc.item.id)
      boost = recencyBoost(episode?.createdAt, nowMs, 90) * 0.5
    }
    ranked.push({ ...doc.item, score: hit.score + boost, bm25Score: hit.score })
  }
  ranked.sort((left, right) => right.score - left.score || (left.id < right.id ? -1 : 1))

  const ordered = [...stable.map(doc => ({ ...doc.item, score: 0, bm25Score: 0 })), ...ranked]
  const lines: string[] = []
  const items: UserRecallItem[] = []
  const seen = new Set<string>()
  const seenFacts = new Set<string>()
  for (const item of ordered) {
    if (seen.has(`${item.kind}:${item.id}`) || item.factIds.some(id => seenFacts.has(id))) continue
    if (items.length >= maxItems) break
    const line = formatUserLine(item)
    if ([...lines, line].join('\n').length > maxChars) continue
    lines.push(line)
    items.push(item)
    seen.add(`${item.kind}:${item.id}`)
    item.factIds.forEach(id => seenFacts.add(id))
  }
  const deliveredFacts = validFacts.filter(fact => seenFacts.has(fact.id) && items.some(item => item.factIds.includes(fact.id) && item.content === fact.content)
    && (!profile.derivation || profile.confirmedFacts?.some(ref => ref.id === fact.id && ref.sourceHash === reviewedFactHash(fact))))
  return {
    delivery: { capturedAt: nowMs, section: formatUserMemorySection(lines), facts: [...new Map(deliveredFacts.map(fact => [fact.id, { id: fact.id, hash: replacementHash(fact) }])).values()] },
    items,
    compactContext: formatUserMemorySection(lines),
    truncated: items.length < ordered.length,
    eligibleCount: ordered.length,
    maxItems,
    maxChars,
  }
}

let personalRecallAllowed: (() => Promise<boolean>) | undefined
export function configurePersonalRecallPolicy(policy: () => Promise<boolean>): void { personalRecallAllowed = policy }

/** Production wiring over the M1 singleton stores. */
export async function searchUserMemoryDefault(query: string): Promise<UserRecallResult> {
  const empty: UserRecallResult = { items: [], compactContext: '', truncated: false, eligibleCount: 0, maxItems: USER_RECALL_MAX_ITEMS, maxChars: USER_RECALL_MAX_CHARS }
  if (personalRecallAllowed && !await personalRecallAllowed()) return empty
  const sourcesBefore = await readObservationRevocationBarrier()
  const before = await readPersonalForgettingBarrier()
  const result = await searchUserMemory(query, {
    listUserFacts: async () => {
      const snapshot = await knowledgeTruthService.list()
      return snapshot.facts.filter(
        (fact) => fact.scope === 'user' || fact.provenance.workspaceId === 'user',
      )
    },
    loadProfile: () => userProfileService.load(),
    listActiveEpisodes: () => userEpisodeService.listActive(Date.now()),
  })
  if (personalRecallAllowed && !await personalRecallAllowed()) return empty
  const after = await readPersonalForgettingBarrier()
  if (JSON.stringify(sourcesBefore.records) !== JSON.stringify((await readObservationRevocationBarrier()).records)) return { ...result, delivery: undefined, items: [], compactContext: '', eligibleCount: 0, truncated: false }
  if (JSON.stringify(before.records) !== JSON.stringify(after.records)) return { ...result, delivery: undefined, items: [], compactContext: '', eligibleCount: 0, truncated: false }
  return result
}

export { injectUserMemoryContext } from '../personal-profile/chat-context'

/** Fuse project recall with the user section; user items ride as workspace `user` facts. */
export function fuseKnowledgeResults(
  project: KnowledgeContextResult,
  user: UserRecallResult,
): KnowledgeContextResult {
  if (!user.compactContext) return project
  const userItems: KnowledgeContextItem[] = user.items.map((item) => ({
    id: item.id,
    kind: 'fact',
    title: item.title,
    content: item.content,
    score: item.score,
    workspaceId: 'user',
    provenance: {
      observationIds: item.observationIds,
      factIds: item.factIds,
      fileRefs: [],
      createdAt: item.lastSeenAt ?? new Date().toISOString(),
    },
  }))
  return {
    items: [...project.items, ...userItems],
    ...(project.projectMemoryDelivery ? { projectMemoryDelivery: project.projectMemoryDelivery } : {}),
    ...(user.delivery ? { userMemoryDelivery: user.delivery } : {}),
    compactContext: project.compactContext
      ? `${project.compactContext}\n\n${user.compactContext}`
      : user.compactContext,
    truncated: project.truncated || user.truncated,
    eligibleCount: project.eligibleCount + user.eligibleCount,
    maxItems: project.maxItems + user.maxItems,
    maxChars: project.maxChars + user.maxChars,
    // Fused recall carries user content, so a workspace-only degradation
    // never marks the turn as failed.
  }
}
