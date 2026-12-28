import { homedir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { codexHistoryFailure } from '../../../shared/superagent-worker'

// Only recheck a known resume failure. Never open a path supplied by a diagnostic,
// scan the whole database on the UI thread, or delete/rebuild a user's history.
export function checkCodexHistory(diagnostic?: string, home = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  if (!diagnostic || !codexHistoryFailure(diagnostic)) return
  const file = /thread_history_\d+\.sqlite\b/i.exec(diagnostic)![0]
  const path = join(home, file)
  if (!diagnostic.includes(path)) return
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    db.prepare('SELECT count(*) FROM sqlite_schema').get()
  } catch (error) {
    // Missing, locked or upgraded stores are for the native CLI to resolve.
    const code = (error as { errcode?: number }).errcode
    if (code === 11 || code === 26) throw new Error(diagnostic)
  } finally {
    db?.close()
  }
}
