// Note: .agents/notes/sessions/records/session-content-truth-kernel.md
import type { Stats } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { HistorySourceSettings } from '../../shared/history-sources'
import { hasLiveSessionTitle, RECENT_SESSION_COUNT, type LiveSessionTitleEngine } from '../../shared/ipc/session'
import { sameRuntimePath } from '../../shared/runtime/path-identity'
import { SerialQueue } from '../lib/atomic-file'
import { sourceVersion } from '../runtime-telemetry/source-version'
import { codexTitleIndexPath, readCodexThreadTitles } from './codex-thread-titles'
import { providerStoreFromTranscript } from '../external-cli/provider-paths'
import type { AgentSessionRecord, AgentSessionRegistry } from './session-registry'
import { parseJsonLine } from './transcript-kernel'
import { collectTranscriptTitle, readTranscriptLines, type TranscriptTitles } from './transcript-snapshot'

function titleSource(record: AgentSessionRecord, settings: HistorySourceSettings) {
  const { engine } = record
  if (!hasLiveSessionTitle(engine) || record.archived || record.cwd.startsWith('janusx-workspace://')) return
  // Restored records can predate the saved launch store. Use their own transcript.
  let store = record.providerStorePath
  let path = record.transcriptPath
  switch (engine) {
    case 'codex':
      store ??= path && providerStoreFromTranscript(path, 'sessions')
      path = store && codexTitleIndexPath(store)
      break
    case 'claude':
      store ??= path && providerStoreFromTranscript(path, 'projects')
      break
    case 'pi':
      store ??= path && dirname(path)
      break
    case 'opencode':
      store ??= path
      path = store
      break
    case 'agy':
      path = store && join(store, 'conversation_summaries.db')
      break
  }
  if (!path || !isAbsolute(path)) return
  const location = settings.locations.find(item => item.engine === engine && store && sameRuntimePath(item.path, store))
  if (location?.enabled ?? !settings.disabledAutomatic.includes(engine)) return { engine, path }
}

interface TranscriptCursor { engine: 'claude' | 'pi'; info: Stats; offset: number; titles: TranscriptTitles }

/** Only the live rows displayed by the sidebar. No directory walk or transcript discovery. */
export class LiveSessionTitles {
  private readonly queue = new SerialQueue()
  private readonly indexes = new Map<string, { version: string; titles: Map<string, string> }>()
  private readonly transcripts = new Map<string, TranscriptCursor>()
  private lastChecked?: string

  constructor(private readonly registry: AgentSessionRegistry) {}

  refresh(terminalIds: string[], settings: HistorySourceSettings): Promise<void> {
    return this.queue.run(async () => {
      await this.registry.load()
      const paths = new Set<string>()
      const candidates = []
      for (const id of new Set(terminalIds)) {
        const record = this.registry.recordForTerminal(id)
        if (!record?.providerSessionId) continue
        const source = titleSource(record, settings)
        if (!source) continue
        paths.add(source.path)
        candidates.push({ id, record, source, thread: record.providerSessionId })
      }
      // Keep incremental cursors for every visible source, but bound I/O per tick.
      const start = candidates.findIndex(item => item.id === this.lastChecked) + 1
      for (let index = 0; index < Math.min(RECENT_SESSION_COUNT, candidates.length); index++) {
        const { id, record, source, thread } = candidates[(start + index) % candidates.length]
        this.lastChecked = id
        try {
          const title = await this.read(source.engine, source.path, thread)
          // A terminal can close, resume another thread, or be replaced during I/O.
          if (title && this.registry.recordForTerminal(id) === record && titleSource(record, settings)?.path === source.path) {
            this.registry.noteProviderTitle(id, thread, title)
          }
        } catch {
          // Providers may create, rotate or lock the file while the terminal is live.
        }
      }
      for (const path of this.indexes.keys()) if (!paths.has(path)) this.indexes.delete(path)
      for (const path of this.transcripts.keys()) if (!paths.has(path)) this.transcripts.delete(path)
    })
  }

  private async read(engine: LiveSessionTitleEngine, path: string, thread: string) {
    if (engine === 'opencode' || engine === 'agy') {
      // Read the live database (including WAL) by primary key, without loading messages.
      const db = new DatabaseSync(path, { readOnly: true })
      try {
        const query = engine === 'opencode' ? 'SELECT title FROM session WHERE id = ?'
          : 'SELECT title FROM conversation_summaries WHERE conversation_id = ?'
        const title = db.prepare(query).get(thread)?.title
        return typeof title === 'string' ? title.trim() : undefined
      } finally { db.close() }
    }
    const info = await stat(path)
    if (!info.isFile()) return
    const version = sourceVersion(info)
    if (engine === 'codex') {
      let index = this.indexes.get(path)
      if (index?.version !== version) {
        index = { version, titles: await readCodexThreadTitles(path) }
        this.indexes.set(path, index)
      }
      return index.titles.get(thread)
    }

    const cached = this.transcripts.get(path)
    const prior = cached?.engine === engine ? cached : undefined
    if (prior && sourceVersion(prior.info) === version) return prior.titles.custom ?? prior.titles.automatic
    // Claude and Pi append metadata to the conversation file. Resume at the last
    // newline so a split title record is retried when its remaining bytes arrive.
    const append = prior && prior.info.dev === info.dev && prior.info.ino === info.ino
      && prior.info.birthtimeMs === info.birthtimeMs && info.size > prior.info.size
    const titles = append ? { ...prior.titles } : {}
    const { completeOffset } = await readTranscriptLines(path, append ? prior.offset : 0, info.size, line => {
      if (!line.includes('"custom-title"') && !line.includes('"ai-title"') && !line.includes('"session_info"')) return
      const row = parseJsonLine(line.toString('utf8'))
      if (row) collectTranscriptTitle(engine, row, titles)
    })
    this.transcripts.set(path, { engine, info, offset: completeOffset, titles })
    return titles.custom ?? titles.automatic
  }
}
