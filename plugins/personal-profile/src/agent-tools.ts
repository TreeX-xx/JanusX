import { redactHighConfidenceSecrets } from '@janus-agent/agent-core'
import { knowledgeObservationService } from '../../../src/main/knowledge/observation-service'
import { knowledgeProcessingQueue } from '../../../src/main/knowledge/processing-queue'
import { searchUserMemoryDefault } from '../../../src/main/knowledge/user-recall-service'
import { randomUUID } from 'node:crypto'
import { recordUserMemoryAccessBestEffort } from '../../../src/main/knowledge/memory-access'
import { forgetPersonalMemoryQuery } from '../../../src/main/knowledge/personal-memory-forgetting'
type ToolEvent = { sessionId: string; sourceEventId: string }

const MAX_QUERY_CHARS = 500
const MAX_SAVE_CHARS = 2000
const MAX_TAGS = 20
const MAX_TAG_CHARS = 60

function boundedText(value: unknown, field: string, maxChars: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} must be a non-empty string`)
  const trimmed = value.trim()
  if (trimmed.length > maxChars) throw new Error(`${field} must be at most ${maxChars} characters`)
  return trimmed
}

function boundedTags(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('tags must be an array of strings')
  const tags = value
    .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
    .map((tag) => tag.trim().slice(0, MAX_TAG_CHARS))
  if (tags.length > MAX_TAGS) throw new Error(`tags must contain at most ${MAX_TAGS} entries`)
  return [...new Set(tags)]
}

export async function executeMemorySearch(input: Record<string, unknown>, event: ToolEvent | undefined, signal: AbortSignal) {
  const query = boundedText(input.query, 'user-memory.search query', MAX_QUERY_CHARS)
  const result = await searchUserMemoryDefault(query)
  const output = {
    matches: result.items.map((item) => ({
      id: item.id,
      kind: item.kind,
      title: item.title,
      content: item.content.slice(0, 500),
      score: item.score,
      citations: { factIds: item.factIds, observationIds: item.observationIds, episodeIds: item.episodeIds },
      ...(item.succession ? { succession: item.succession } : {}),
    })),
    truncated: result.truncated,
    eligibleCount: result.eligibleCount,
  }
  if (!signal.aborted) await recordUserMemoryAccessBestEffort(result.delivery, event ? JSON.stringify([event.sessionId, event.sourceEventId]) : randomUUID(), signal)
  return output
}

export async function executeMemorySave(input: Record<string, unknown>, event: ToolEvent | undefined) {
  const raw = boundedText(input.content, 'user-memory.save content', MAX_SAVE_CHARS)
  const tags = boundedTags(input.tags)
  const { text, redacted } = redactHighConfidenceSecrets(raw)
  const content = text.trim().slice(0, MAX_SAVE_CHARS)
  if (!content) throw new Error('user-memory.save content is empty after normalization')
  const observation = await knowledgeObservationService.capture({
    workspaceId: 'user', workspaceName: 'user', workspacePath: 'user',
    source: 'tool', type: 'user-note', actor: 'user-memory-save', content,
    sessionId: event?.sessionId, correlationId: event?.sourceEventId,
    tags: [...new Set(['user-memory', ...tags])], visibility: 'restricted',
  }, { speaker: 'assistant', memoryIntent: 'remember', sourceEventId: event?.sourceEventId })
  knowledgeProcessingQueue.scheduleImmediate('user')
  return {
    observationId: observation.id,
    status: 'queued' as const,
    redacted,
    citations: { observationIds: [observation.id] },
  }
}

export async function executeMemoryForget(input: Record<string, unknown>) {
  return forgetPersonalMemoryQuery(input)
}
