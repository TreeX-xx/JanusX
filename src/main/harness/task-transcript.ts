// Note: durable implementation observations stay local — see .agents/notes/agent/harness/desktop-task-implementation.md
import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { redactHighConfidenceSecrets } from '@janus-agent/agent-core'
import { assertAssetPath } from '@janus-agent/harness-node'
import type { HarnessImplementationTurn, HarnessTranscript } from '../../shared/ipc/harness'

const MAX_TURNS = 8
const MAX_TEXT = 16_000
const MAX_TOOLS = 64
const MAX_BYTES = 4 * 1024 * 1024
const safe = (text: string, limit: number) => redactHighConfidenceSecrets(text).text.slice(0, limit)

async function transcriptPath(root: string, runId: string): Promise<string> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(runId)) throw Object.assign(new Error('Invalid run id'), { code: 'SCHEMA_INVALID' })
  const relative = `.agents/.local/runs/${runId}/implementation.json`
  await assertAssetPath(root, relative)
  const path = resolve(await realpath(root), relative)
  return path
}

function isTurn(value: unknown): value is HarnessImplementationTurn {
  if (!value || typeof value !== 'object') return false
  const turn = value as HarnessImplementationTurn
  return ['id', 'taskUri', 'baselineHash', 'providerId', 'modelId', 'text', 'startedAt', 'updatedAt'].every((key) => typeof turn[key as keyof HarnessImplementationTurn] === 'string')
    && Number.isInteger(turn.attempt) && turn.attempt > 0
    && ['running', 'completed', 'cancelled', 'failed', 'interrupted'].includes(turn.status)
    && typeof turn.truncated === 'boolean' && turn.text.length <= MAX_TEXT
    && (turn.error === undefined || typeof turn.error === 'string')
    && Array.isArray(turn.tools) && turn.tools.length <= MAX_TOOLS
    && turn.tools.every((tool) => tool && typeof tool.id === 'string' && typeof tool.name === 'string' && typeof tool.status === 'string' && (tool.summary === undefined || typeof tool.summary === 'string'))
}

export async function readTaskTranscript(root: string, runId: string): Promise<HarnessTranscript> {
  const path = await transcriptPath(root, runId)
  let raw: string
  try {
    if ((await stat(path)).size > MAX_BYTES) throw Object.assign(new Error('Implementation history exceeds its size limit'), { code: 'RECOVERY_REQUIRED' })
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { runId, active: false, turns: [] }
    throw error
  }
  try {
    const data = JSON.parse(raw)
    if (data.schema !== 'harness-implementation/1' || data.runId !== runId || !Array.isArray(data.turns) || data.turns.length > MAX_TURNS || !data.turns.every(isTurn)) throw new Error('Invalid implementation history')
    const turns: HarnessImplementationTurn[] = data.turns.map((turn: HarnessImplementationTurn) => ({
      id: turn.id, taskUri: turn.taskUri, attempt: turn.attempt, baselineHash: turn.baselineHash,
      providerId: turn.providerId, modelId: turn.modelId,
      status: turn.status === 'running' ? 'interrupted' : turn.status,
      text: safe(turn.text, MAX_TEXT), tools: turn.tools.map((tool) => ({ id: tool.id, name: safe(tool.name, 160), status: tool.status === 'running' ? 'interrupted' : tool.status, ...(tool.summary ? { summary: safe(tool.summary, 512) } : {}) })),
      ...(turn.error ? { error: safe(turn.error, 1000) } : {}), truncated: turn.truncated,
      startedAt: turn.startedAt, updatedAt: turn.updatedAt,
    }))
    return { runId, active: false, turns }
  } catch (error) {
    throw Object.assign(new Error(`Cannot read implementation history: ${String(error)}`), { code: 'RECOVERY_REQUIRED' })
  }
}
