// Note: provider identity and store preflight for native session recovery — see
// .agents/notes/sessions/records/session-resume-detail.md
import { access, readdir, stat } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { isNativeResumeEngine } from '../../shared/ipc/session'
import { resolveSessionStorePath } from '../notifications/agent-engine-capabilities'
import { agyTranscript, hasAgyNativeSession } from './agy-sessions'
import { probeOpencodeSessionPresence } from './opencode-sessions'
import { sameRuntimePath } from '../../shared/runtime/path-identity'
import { codexRolloutChains, codexRolloutName, matchesCodexRollout, type CodexHistoryPrefix } from './codex-rollout'
import { providerStoreFromTranscript } from '../external-cli/provider-paths'

export interface SessionRecoverySource {
  engine: string
  cwd: string
  providerSessionId?: string
  transcriptPath?: string
  codexHistoryPrefix?: CodexHistoryPrefix[]
}

export interface SessionRecoveryEnvironment {
  claudeConfigDir?: string
  codexHome?: string
}

export interface PreparedSessionRecovery {
  transcriptPath: string
  environment: SessionRecoveryEnvironment
}

/** Exact identity only: a newer file in the same cwd cannot prove a conversation. */
async function findSessionFile(root: string, engine: string, id: string): Promise<string | undefined> {
  const pending = engine === 'codex' ? [join(dirname(root), 'archived_sessions'), root] : [root]
  const matches: Array<{ path: string; size: number }> = []
  let visited = 0
  while (pending.length > 0 && visited < 10_000) {
    const directory = pending.pop()!
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (++visited > 10_000) return undefined
      const path = join(directory, entry.name)
      if (entry.isDirectory()) pending.push(path)
      if (!entry.isFile()) continue
      if (engine === 'claude' && entry.name === `${id}.jsonl`) return path
      if (engine === 'codex' && (entry.name.endsWith(`-${id}.jsonl`) || codexRolloutName(path)?.threadId === id)) {
        const info = await stat(path).catch(() => null)
        if (info) matches.push({ path, size: info.size })
      }
    }
  }
  if (pending.length || !matches.length) return undefined
  if (matches.length === 1) return matches[0].path
  const chains = await codexRolloutChains(matches)
  for (const [head, prefix] of chains) if (prefix.length + 1 === matches.length) return head
  throw new Error('Multiple history files match this Codex thread without an unambiguous page chain')
}

/** Refuse unavailable history before creating a ledger row or a PTY. */
export async function prepareSessionRecovery(
  source: SessionRecoverySource,
  options: { env?: NodeJS.ProcessEnv; home?: string } = {},
): Promise<PreparedSessionRecovery> {
  const id = source.providerSessionId?.trim()
  if (!isNativeResumeEngine(source.engine) || !id) throw new Error('Session has no native history identity to restore')
  const cwd = await stat(source.cwd).catch(() => null)
  if (!cwd?.isDirectory()) throw new Error(`Session working directory is unavailable: ${source.cwd}`)

  const store = resolveSessionStorePath(
    source.engine as 'claude' | 'codex' | 'opencode' | 'agy', options.env ?? process.env, options.home ?? homedir(), source.cwd,
  )
  if (!store) throw new Error('The active provider configuration has no persistent session store')
  if (source.engine === 'agy') {
    const path = agyTranscript(store, id)
    if (source.transcriptPath && !sameRuntimePath(resolve(path), resolve(source.transcriptPath)))
      throw new Error('Antigravity history is outside the active native store')
    const native = await stat(join(store, 'conversations', id + '.db')).catch(() => null)
    if (!native?.isFile() || !native.size || !hasAgyNativeSession(store, id)) throw new Error('Antigravity native conversation is unavailable: ' + id)
    return { transcriptPath: path, environment: {} }
  }
  const path = source.transcriptPath?.trim() || (source.engine === 'opencode'
    ? store : await findSessionFile(store, source.engine, id))
  if (!path) throw new Error(`Original ${source.engine} session history was not found: ${id}`)
  const file = await stat(path).catch(() => null)
  if (!file?.isFile() || file.size === 0) throw new Error(`Original session history is unavailable: ${path}`)

  if (source.engine === 'opencode') {
    // Opencode has no CLI store selector. An exported or foreign database
    // must not be mistaken for the database its resumed TUI actually uses.
    if (!sameRuntimePath(resolve(path), resolve(store))) throw new Error('Opencode session history is outside the active session store')
    const presence = probeOpencodeSessionPresence(path, id)
    if (presence !== 'present') throw new Error(presence === 'absent'
      ? `Opencode session ${id} is no longer in the session store`
      : 'Opencode session history could not be verified; retry when the session store is readable')
    return { transcriptPath: path, environment: {} }
  }

  const matches = source.engine === 'codex' ? await matchesCodexRollout(path, id, source.codexHistoryPrefix) : basename(path) === `${id}.jsonl`
  if (!matches) throw new Error('Session history does not match the recorded provider identity')
  await access(path, constants.R_OK).catch(() => { throw new Error(`Original session history is unreadable: ${path}`) })
  const nativeStore = providerStoreFromTranscript(path, source.engine === 'claude' ? 'projects' : 'sessions')
  if (!nativeStore) throw new Error('Session history is outside a native provider session store')
  const home = dirname(nativeStore)
  return {
    transcriptPath: path,
    environment: source.engine === 'claude' ? { claudeConfigDir: home } : { codexHome: home },
  }
}
