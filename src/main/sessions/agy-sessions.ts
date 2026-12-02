// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { DatabaseSync } from 'node:sqlite'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const isAgyId = (value: unknown): value is string => typeof value === 'string'
  && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value)

export function agyTranscript(root: string, id: string): string {
  if (!isAgyId(id)) throw new Error('Invalid Antigravity conversation ID')
  return join(root, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl')
}

export function hasAgyNativeSession(root: string, id: string): boolean {
  if (!isAgyId(id)) return false
  const db = new DatabaseSync(join(root, 'conversations', id + '.db'), { readOnly: true })
  try { return Boolean(db.prepare('SELECT 1 FROM trajectory_meta WHERE cascade_id = ? LIMIT 1').get(id)) }
  finally { db.close() }
}

export function agyIdleStatus(root: string, id: string): { idle: boolean; killed: boolean } | undefined {
  const db = new DatabaseSync(join(root, 'conversation_summaries.db'), { readOnly: true })
  try {
    const row = db.prepare('SELECT status, not_fully_idle, killed FROM conversation_summaries WHERE conversation_id = ?').get(id)
    return row && { idle: row.status === 'CASCADE_RUN_STATUS_IDLE' && row.not_fully_idle === 0, killed: row.killed === 1 }
  } finally { db.close() }
}

export interface AgySummary { id: string; title?: string; cwd?: string; parent?: string; updatedAt?: string }

export function listAgySessions(root: string, limit = -1): AgySummary[] {
  const db = new DatabaseSync(join(root, 'conversation_summaries.db'), { readOnly: true })
  try {
    const rows = db.prepare(`SELECT conversation_id, title, workspace_uris, parent_conversation_id, last_modified_time
      FROM conversation_summaries ORDER BY last_modified_time DESC LIMIT ?`).all(limit)
    return rows.flatMap(row => {
      if (!isAgyId(row.conversation_id)) return []
      let cwd: string | undefined
      try {
        const uris: unknown = JSON.parse(String(row.workspace_uris))
        if (Array.isArray(uris)) cwd = uris.filter(uri => typeof uri === 'string' && uri.startsWith('file://')).map(uri => fileURLToPath(uri))
          .find(path => !(['agy-launch-hooks-v1', 'agy-office-v1'].includes(basename(path)) && basename(dirname(path)) === 'conversations' && basename(dirname(dirname(path))) === 'janusx'))
      } catch { /* A foreign workspace can still report usage. */ }
      const modified = Date.parse(String(row.last_modified_time).replace(' ', 'T'))
      return [{ id: row.conversation_id, cwd, title: typeof row.title === 'string' && row.title || undefined,
        parent: typeof row.parent_conversation_id === 'string' && row.parent_conversation_id || undefined,
        updatedAt: Number.isFinite(modified) ? new Date(modified).toISOString() : undefined }]
    })
  } finally { db.close() }
}
