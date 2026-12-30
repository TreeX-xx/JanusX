// weave:agent-superagent-long-context
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  normalizeConversation,
  type HistoryCommit,
  type HistoryPage,
  type HistoryQuery,
  type HistoryReceipt,
  type JanusChatMessage as Message,
  type JanusChatStorageSnapshot as Snapshot,
  type PersistedJanusConversation as Row,
} from '../../shared/ipc/janus-chat'
import type { RecallSource } from './superagent/conversation-recall'

type Link = {
  delivery?: 'sent' | 'pending' | 'failed'
  k: string
  id: string
  role: Message['role']
  ts: number
  ws: string | null
  report: string | null
  size: number
  category: string
  direct: number
  nonempty: number
}
type Part = { k: string; pos: number; segment: number; rounds: number; bytes: number }
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const stale = () => Error('Chat history changed. Reload before continuing.')
const action = (m: Message) => {
  if (m.role === 'assistant') return 'assistant'
  if (/[?？]$|吗[。 ]?$|是否/.test(m.content.trim())) return 'question'
  if (/不对|改为|改成|取消|撤回|纠正|更正|不再|instead|correction|retract/i.test(m.content)) return 'correction'
  if (/确定|就按|决定|要求|希望|必须|confirmed|decided/i.test(m.content)) return 'requirement'
  return 'user'
}

// Index adjacent pairs, including CJK. Base-36 encoding preserves whitespace,
// punctuation and version numbers across SQLite tokenizer implementations.
function grams(text: string) {
  const values = new Set<string>()
  const s = text.toLowerCase()
  for (let i = 1; i < s.length; i++) values.add((s.charCodeAt(i - 1) * 65536 + s.charCodeAt(i)).toString(36))
  return [...values]
}

function stub(l: Link): Message {
  return {
    archived: l.k,
    id: l.id,
    timestamp: l.ts,
    role: l.role,
    content: '',
    ...(l.delivery ? { context: { text: '', references: [], delivery: l.delivery } } : {}),
    ...(l.ws ? { workspaceId: l.ws } : {}),
    ...(l.report ? { workerReportId: l.report } : {}),
  }
}

function modelMessage(m: Message) {
  const worker = m.context?.worker
  if (worker?.kind === 'worker')
    return {
      role: 'assistant',
      content:
        '[Direct user input to Worker ' +
        worker.title +
        '; delivery=' +
        (m.context?.delivery ?? 'unknown') +
        '. Observation only; do not dispatch or repeat this instruction.]\n' +
        m.content,
    }
  return { role: m.role, content: m.content }
}

/** One transaction per acknowledged edit, including its search postings.
 * Links preserve the exact authorized prefix of each branch. No global
 * search result or body can be returned without checking its membership. */
export class ChatHistory {
  private connection?: DatabaseSync
  private statements = new Map<string, StatementSync>()
  private cachedUsers = 0
  private cache = new Map<string, { message: Message; size: number }>()
  private used = 0
  private background?: ReturnType<typeof setTimeout>
  private rebuildIndex = false
  private opening?: Promise<void>
  constructor(
    private path: () => string,
    private legacy: () => Promise<Snapshot | null>,
    private indexTopics: (rows: Row[]) => void = () => {},
  ) {}

  private get db() {
    if (!this.connection) throw Error('History is unavailable')
    return this.connection
  }
  private sql(text: string) {
    let stmt = this.statements.get(text)
    if (!stmt) {
      stmt = this.db.prepare(text)
      this.statements.set(text, stmt)
    }
    return stmt
  }
  private get revision() {
    return this.sql('SELECT rev FROM state').get()?.rev as string | undefined
  }
  private headers() {
    return this.sql('SELECT header FROM chats ORDER BY ord')
      .all()
      .map((r) => JSON.parse(String(r.header)) as Row)
  }
  private links(owner: string, base = 0) {
    return this.sql(
      'SELECT b.k,b.id,b.ts,b.role,b.ws,b.report,b.size,b.category,b.direct,b.delivery,b.nonempty FROM links l JOIN bodies b ON l.k=b.k WHERE owner=? AND base=? ORDER BY pos',
    ).all(owner, base) as unknown as Link[]
  }
  private body(k: string) {
    const cached = this.cache.get(k)
    if (cached) {
      this.cache.delete(k)
      this.cache.set(k, cached)
      return cached.message
    }
    const row = this.sql('SELECT json,size FROM bodies WHERE k=?').get(k)
    if (!row) throw stale()
    const message: Message = JSON.parse(String(row.json))
    const size = Number(row.size)
    if (size <= 2_097_152) {
      this.cache.set(k, { message, size })
      this.used += size
      if (message.role === 'user') this.cachedUsers++
      while (this.used > 2_097_152 || this.cache.size > 100 || this.cachedUsers > 50) {
        const key = this.cache.keys().next().value!
        if (this.cache.get(key)!.message.role === 'user') this.cachedUsers--
        this.used -= this.cache.get(key)!.size
        this.cache.delete(key)
      }
    }
    return message
  }
  private message(owner: string, link: Link): Message {
    const timeline = this.sql('SELECT timeline FROM links WHERE owner=? AND base=0 AND k=?').get(
      owner,
      link.k,
    )?.timeline
    return { ...this.body(link.k), ...(timeline ? JSON.parse(String(timeline)) : {}) }
  }
  close() {
    clearTimeout(this.background)
    this.cache.clear()
    this.used = this.cachedUsers = 0
    this.statements.clear()
    this.connection?.close()
    this.connection = undefined
    this.opening = undefined
  }
  private async initialize() {
    const file = this.path()
    mkdirSync(dirname(file), { recursive: true })
    this.connection = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS state(rev TEXT NOT NULL, active TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY, ord INTEGER NOT NULL, header TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS bodies(k TEXT UNIQUE, id TEXT, ts INTEGER, role TEXT, ws TEXT, report TEXT,
        size INTEGER, category TEXT, direct INTEGER, delivery TEXT, nonempty INTEGER, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS links(owner TEXT REFERENCES chats(id) ON DELETE CASCADE, base INTEGER, pos INTEGER,
        k TEXT REFERENCES bodies(k), timeline TEXT, segment INTEGER, rounds INTEGER, bytes INTEGER, PRIMARY KEY(owner,base,pos));
      CREATE INDEX IF NOT EXISTS membership ON links(k,owner,base);
      CREATE TABLE IF NOT EXISTS extracts(k TEXT PRIMARY KEY REFERENCES bodies(k) ON DELETE CASCADE, summary TEXT);
      CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(tokens,content='',detail=none,contentless_delete=1);
      CREATE TABLE IF NOT EXISTS orphaned(k TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS pending_extracts(k TEXT PRIMARY KEY REFERENCES bodies(k) ON DELETE CASCADE);
      CREATE TRIGGER IF NOT EXISTS queue_extract AFTER INSERT ON bodies WHEN
        new.direct=0 AND new.category IN ('correction','requirement') BEGIN
        INSERT OR IGNORE INTO pending_extracts VALUES(new.k);
      END;
      CREATE TRIGGER IF NOT EXISTS prune AFTER DELETE ON links BEGIN
        INSERT OR IGNORE INTO orphaned VALUES(old.k);
      END;
    `)
    this.rebuildIndex = !!this.sql(
      'SELECT (SELECT count(*) FROM bodies) <> (SELECT count(*) FROM words) AS missing',
    ).get()?.missing
    this.schedule()
    if (!this.revision) {
      const snapshot = await this.legacy()
      if (snapshot)
        this.commit(
          {
            revision: null,
            active: snapshot.activeConversationId,
            rows: snapshot.conversations.map((row) => ({ row, keep: 0, keepBase: 0 })),
          },
          true,
        )
    }
  }
  // Local extractive summaries cost no model calls. Work runs in idle
  // batches; only immutable message versions can contribute to a later view.
  private schedule(idle = false) {
    clearTimeout(this.background)
    this.background = setTimeout(
      () => {
        try {
          this.db.exec('BEGIN IMMEDIATE')
          for (const row of this.sql('SELECT k FROM orphaned LIMIT 128').all()) {
            const k = String(row.k)
            if (!this.sql('SELECT 1 FROM links WHERE k=?').get(k)) {
              this.sql('DELETE FROM words WHERE rowid=(SELECT rowid FROM bodies WHERE k=?)').run(k)
              this.sql('DELETE FROM bodies WHERE k=?').run(k)
              const cached = this.cache.get(k)
              if (cached) {
                this.cache.delete(k)
                this.used -= cached.size
                if (cached.message.role === 'user') this.cachedUsers--
              }
            }
            this.sql('DELETE FROM orphaned WHERE k=?').run(k)
          }
          if (this.rebuildIndex) {
            const batch = this.sql(
              'SELECT rowid,json FROM bodies WHERE rowid NOT IN (SELECT rowid FROM words) LIMIT 32',
            ).all()
            for (const r of batch)
              this.sql('INSERT INTO words(rowid,tokens) VALUES(?,?)').run(
                r.rowid,
                grams(JSON.parse(String(r.json)).content).join(' '),
              )
            this.rebuildIndex = batch.length === 32
          }
          for (const item of this.sql('SELECT k FROM pending_extracts LIMIT 32').all()) {
            const k = String(item.k)
            const row = this.sql(
              "SELECT json FROM bodies WHERE k=? AND direct=0 AND category IN ('correction','requirement')",
            ).get(k)
            if (row) {
              const text = String(JSON.parse(String(row.json)).content)
                .replace(/\s+/g, ' ')
                .trim()
              const summary = text.length > 160 ? text.slice(0, 90) + '…' + text.slice(-65) : text
              this.sql('INSERT OR IGNORE INTO extracts VALUES(?,?)').run(k, summary)
            }
            this.sql('DELETE FROM pending_extracts WHERE k=?').run(k)
          }
          this.db.exec('COMMIT')
          if (
            this.rebuildIndex ||
            this.sql('SELECT 1 FROM pending_extracts UNION ALL SELECT 1 FROM orphaned LIMIT 1').get()
          )
            this.schedule()
        } catch (error) {
          if (this.db.isTransaction) this.db.exec('ROLLBACK')
          this.rebuildIndex = true
          console.warn('Postponing chat history maintenance', error)
        }
      },
      idle ? 800 : 40,
    )
    this.background.unref()
  }
  async open(full = false) {
    this.opening ??= this.initialize().catch((error) => {
      this.close()
      throw error
    })
    await this.opening
    const state = this.sql('SELECT * FROM state').get()
    if (!state) return { revision: null, snapshot: null }
    const rows = this.headers()
    this.indexTopics(rows)
    let rounds = 0,
      bytes = 0
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i]
      const links = this.links(row.id)
      if (row.topic) row.topic.base = this.links(row.id, 1).map((l) => (full ? this.body(l.k) : stub(l)))
      row.messages = new Array(links.length)
      for (let j = links.length - 1; j >= 0; j--) {
        const link = links[j]
        if (row.topic) bytes += link.size
        const cold =
          !full &&
          row.topic &&
          (rounds >= 30 || bytes > 4_194_304 || link.size > 32768) &&
          !row.topic.inputs.some((i) => i.message.id === link.id)
        row.messages[j] = cold
          ? stub(link)
          : { ...this.message(row.id, link), ...(!full && row.topic ? { bodyKey: link.k } : {}) }
        if (row.topic && link.role === 'user') rounds++
      }
    }
    return {
      revision: String(state.rev),
      snapshot: { version: 1 as const, activeConversationId: String(state.active), conversations: rows },
    }
  }

  private saveBody(m: Message) {
    const { id, role, content, timestamp, workspaceId, workerReportId, context } = m
    const json = JSON.stringify({ id, role, content, timestamp, workspaceId, workerReportId, context })
    const k = hash(json)
    const result = this.sql('INSERT OR IGNORE INTO bodies VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
      k,
      m.id,
      m.timestamp,
      m.role,
      m.workspaceId ?? null,
      m.workerReportId ?? null,
      Buffer.byteLength(json),
      action(m),
      Number(m.context?.worker?.kind === 'worker'),
      m.context?.delivery ?? null,
      Number(!!m.content.trim()),
      json,
    )
    if (result.changes)
      this.sql('INSERT INTO words(rowid,tokens) VALUES(?,?)').run(result.lastInsertRowid, grams(m.content).join(' '))
    return k
  }
  private append(owner: string, base: number, keep: number, raw: Message[], normalized: Message[], migrating: boolean) {
    if (!Number.isSafeInteger(keep) || keep < 0 || raw.length !== normalized.length) throw stale()
    const prior = this.sql('SELECT * FROM links WHERE owner=? AND base=? AND pos=?').get(owner, base, keep - 1) as
      | Part
      | undefined
    if (keep && !prior) throw stale()
    const details = new Map<string, string>()
    if (!base && raw.some((m) => m.archived))
      for (const entry of this.sql(
        'SELECT k,timeline FROM links WHERE owner=? AND base=0 AND pos>=? AND timeline IS NOT NULL',
      ).all(owner, keep))
        details.set(String(entry.k), String(entry.timeline))
    this.sql('DELETE FROM links WHERE owner=? AND base=? AND pos>=?').run(owner, base, keep)
    let { segment = 0, rounds = 0, bytes = 0 } = prior ?? {}
    return normalized.map((m, i) => {
      const key = raw[i].archived
      if (
        key &&
        (migrating ||
          m.content ||
          !this.sql('SELECT 1 FROM bodies WHERE k=? AND id=? AND role=? AND ts=?').get(key, m.id, m.role, m.timestamp))
      )
        throw stale()
      const k = key ?? this.saveBody(m)
      const size = Number(this.sql('SELECT size FROM bodies WHERE k=?').get(k)!.size)
      if ((rounds >= 100 && m.role === 'user') || (bytes && bytes + size > 1_048_576)) {
        segment++
        bytes = rounds = 0
      }
      bytes += size
      if (m.role === 'user') rounds++
      const timeline = key
        ? (details.get(k) ?? null)
        : m.timeline || m.sources
          ? JSON.stringify({ timeline: m.timeline, sources: m.sources })
          : null
      this.sql('INSERT INTO links VALUES(?,?,?,?,?,?,?,?)').run(
        owner,
        base,
        keep + i,
        k,
        timeline,
        segment,
        rounds,
        bytes,
      )
      return k
    })
  }

  async replace(snapshot: Snapshot) {
    await this.open()
    this.commit({
      revision: this.revision ?? null,
      active: snapshot.activeConversationId,
      rows: snapshot.conversations.map((row) => ({ row, keep: 0, keepBase: 0 })),
    })
  }
  commit(change: HistoryCommit, migrating = false): HistoryReceipt {
    const revision = randomUUID(),
      keys: HistoryReceipt['keys'] = []
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if ((this.revision ?? null) !== change.revision || !change.rows.length) throw stale()
      const old = new Map(this.headers().map((r, i) => [r.id, i]))
      const seen = new Set<string>()
      for (const [pos, item] of change.rows.entries()) {
        const id = typeof item === 'string' ? item : item.row.id
        if (seen.has(id) || !id || (typeof item === 'string' && !old.has(id))) throw stale()
        seen.add(id)
        if (typeof item === 'string') {
          if (old.get(id) !== pos) this.sql('UPDATE chats SET ord=? WHERE id=?').run(pos, id)
          continue
        }
        const row = normalizeConversation(item.row)
        if (!row || row.id !== id || !!row.topic !== !!item.row.topic) throw stale()
        const header = JSON.stringify({ ...row, messages: [], topic: row.topic && { ...row.topic, base: [] } })
        this.sql(
          'INSERT INTO chats VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET ord=excluded.ord,header=excluded.header',
        ).run(id, pos, header)
        const messages = this.append(id, 0, item.keep, item.row.messages, row.messages, migrating)
        const base = this.append(id, 1, item.keepBase, item.row.topic?.base ?? [], row.topic?.base ?? [], migrating)
        keys.push({ id, messages, base })
      }
      for (const id of old.keys()) if (!seen.has(id)) this.sql('DELETE FROM chats WHERE id=?').run(id)
      if (!seen.has(change.active)) throw stale()
      this.db.exec('DELETE FROM state')
      this.sql('INSERT INTO state VALUES(?,?)').run(revision, change.active)
      if (migrating) {
        // Verify ordered links before publishing the first SQLite revision.
        for (const item of change.rows)
          if (typeof item !== 'string') {
            const row = item.row
            for (const [base, list] of [row.messages, row.topic?.base ?? []].entries()) {
              const saved = this.links(row.id, base)
              if (
                list.length !== saved.length ||
                list.some((m, i) => m.id !== saved[i].id || m.content !== this.body(saved[i].k).content)
              )
                throw stale()
            }
          }
      }
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    this.indexTopics(this.headers())
    this.schedule(true)
    return { revision, keys }
  }

  private candidates(terms: string[]) {
    if (this.rebuildIndex || !terms.length || terms.some((s) => s.length < 2)) return
    const groups = terms.map((t) => '(' + grams(t).slice(0, 16).join(' AND ') + ')')
    const results = this.sql('SELECT k FROM bodies WHERE rowid IN (SELECT rowid FROM words WHERE words MATCH ?)').all(
      groups.join(' OR '),
    )
    return new Set(results.map((r) => String(r.k)))
  }

  // Only the persisted membership of this exact turn is authoritative.
  // Neither a selected UI project nor a guessed reference grants access.
  scope(id: string, workspace: string | undefined, input: string, allowed: () => boolean): RecallSource | undefined {
    if (!this.connection || !allowed()) return
    const collect = () => {
      const rows = this.headers(),
        row = rows.find((r) => r.id === id),
        t = row?.topic
      if (!t || t.resolvingWorkspace || t.state !== 'ready' || (t.workspaceId || undefined) !== workspace) return
      const own = this.links(id)
      const end = own.findIndex((m) => m.id === input && m.role === 'user')
      const timestamp = own[end]?.ts ?? t.inputs.find((i) => i.message.id === input)?.message.timestamp
      if (timestamp === undefined) return
      const links = [...this.links(id, 1), ...own.slice(0, end < 0 ? own.length : end)]
      if (!t.inspect && !t.waitFor) {
        const extra: Link[] = []
        for (const sibling of rows) {
          const s = sibling.topic
          if (
            !s ||
            s.rootId !== t.rootId ||
            s.workspaceId !== t.workspaceId ||
            s.resolvingWorkspace ||
            sibling.id === id
          )
            continue
          const inspection =
            !t.direct &&
            s.inspect === id &&
            s.state === 'ready' &&
            !s.inputs.length &&
            !s.diagnostic &&
            !sibling.pendingActions?.length &&
            !sibling.activeRunRefs?.length
          if (inspection || s.direct) extra.push(...this.links(sibling.id).filter((l) => l.ts <= timestamp))
        }
        if (extra.length) {
          links.push(...extra)
          links.sort((a, b) => a.ts - b.ts)
        }
      }
      const seen = new Set<string>([input])
      return {
        scope: JSON.stringify([id, t.rootId, t.workspaceId, row.contextEpoch, t.fork?.id, t.inspect, t.waitFor]),
        links: links.filter((l) => (!l.ws || l.ws === workspace) && l.nonempty && !seen.has(l.id) && !!seen.add(l.id)),
      }
    }
    const snapshot = collect()
    if (!snapshot) return
    let rev = this.revision
    const valid = () => {
      if (!allowed()) return false
      if (rev === this.revision) return true
      const next = collect()
      if (!next || next.scope !== snapshot.scope) return false
      // Later inserts are fine. A rewrite, reorder or removal invalidates
      // the original neighbors and every cursor into this snapshot.
      let position = 0
      for (const link of next.links) if (snapshot.links[position]?.k === link.k) position++
      if (position !== snapshot.links.length) return false
      rev = this.revision
      return true
    }
    const get = (key: string) => modelMessage(this.body(key)).content
    const hints: string[] = []
    let users = 0
    for (let i = snapshot.links.length - 1; i >= 0 && hints.length < 4; i--) {
      const l = snapshot.links[i]
      if (l.role !== 'user' || ++users <= 15 || l.direct || !['requirement', 'correction'].includes(l.category))
        continue
      const summary = this.sql('SELECT summary FROM extracts WHERE k=?').get(l.k)?.summary
      if (summary) hints.unshift(String(summary))
    }
    return {
      valid,
      hints,
      identity: snapshot.scope,
      candidates: (terms) => this.candidates(terms),
      rows: snapshot.links.map((l) => ({
        key: l.k,
        size: l.size,
        reportId: l.report && l.ws === workspace ? l.report : undefined,
        role: l.direct ? 'assistant' : l.role,
        category: l.category,
        get content() {
          return get(l.k)
        },
      })),
    }
  }

  query(q: HistoryQuery, allowed: (workspace?: string) => boolean): HistoryPage {
    if (!allowed()) throw stale()
    if (q.kind === 'usage' || q.kind === 'clear') {
      if (q.kind === 'clear') {
        this.cache.clear()
        this.used = this.cachedUsers = 0
      }
      const original = Number(this.sql('SELECT SUM(size) FROM bodies').get()?.['SUM(size)'] ?? 0)
      const disk = [this.path(), this.path() + '-wal'].reduce((n, p) => {
        try {
          return n + statSync(p).size
        } catch {
          return n
        }
      }, 0)
      const index = Number(this.sql('SELECT SUM(length(block)) AS n FROM words_data').get()?.n ?? 0)
      return { items: [], usage: { original, index, cache: this.used, disk } }
    }
    const ids = new Set(q.topics)
    const access = new Map<string | undefined, boolean>()
    const visibleProject = (workspace?: string) => {
      if (!access.has(workspace)) access.set(workspace, allowed(workspace))
      return access.get(workspace)
    }
    const rows = this.headers().filter(
      (r) =>
        (r.id === q.root && !r.topic) ||
        (ids.has(r.id) &&
          r.topic?.rootId === q.root &&
          !r.topic.resolvingWorkspace &&
          visibleProject(r.topic.workspaceId || undefined)),
    )
    const visible = (row: Row, link: Link) => visibleProject(link.ws ?? row.topic?.workspaceId ?? undefined)
    const items: Message[] = []
    if (q.kind === 'read') {
      if (
        !Array.isArray(q.keys) ||
        q.keys.length > 256 ||
        (q.offset !== undefined && (!Number.isSafeInteger(q.offset) || q.offset < 0))
      )
        throw stale()
      const byId = new Map(rows.map((r) => [r.id, r]))
      for (const k of q.keys) {
        const entries = this.sql(
          'SELECT b.k,b.id,b.ts,b.ws,l.owner FROM links l JOIN bodies b ON b.k=l.k WHERE l.k=? AND l.base=0',
        ).all(k)
        const entry = entries.find(
          (e) => byId.has(String(e.owner)) && visible(byId.get(String(e.owner))!, e as unknown as Link),
        )
        if (!entry) continue
        if (q.preview) {
          const { id, timestamp, role, content } = this.body(k)
          items.push({ id, timestamp, role, content: content.slice(0, 240), archived: k })
          continue
        }
        const m = this.body(k)
        const at = q.offset ?? 0
        if (at > m.content.length || /[\uDC00-\uDFFF]/.test(m.content[at] ?? '')) throw stale()
        let end = at + 32_768
        if (/[\uDC00-\uDFFF]/.test(m.content[end] ?? '')) end--
        // The full timeline can contain another copy of a long answer. Only
        // transfer it when the reader reaches the final page.
        const remaining = end < m.content.length
        const details = remaining ? m : this.message(String(entry.owner), entry as unknown as Link)
        items.push({ ...details, archived: k, content: m.content.slice(at, end), remaining })
        if (end < m.content.length && q.keys.length === 1) return { items, next: String(end) }
      }
      return { items }
    }
    if (q.kind !== 'search') throw stale()
    const term = q.query.trim().toLowerCase().slice(0, 160)
    const match = term ? this.candidates([term]) : undefined
    let after = !q.before
    const found = new Set<string>()
    const day = q.day ? new Date(q.day + 'T00:00:00').toDateString() : ''
    for (const row of rows.reverse())
      for (const l of this.links(row.id).reverse()) {
        if (!visible(row, l) || found.has(l.k)) continue
        found.add(l.k)
        if (!after) {
          if (l.k === q.before) after = true
          continue
        }
        if (
          (q.userOnly && l.role !== 'user') ||
          (day && new Date(l.ts).toDateString() !== day) ||
          (match && !match.has(l.k))
        )
          continue
        const m = this.body(l.k),
          at = m.content.toLowerCase().indexOf(term)
        if (at < 0) continue
        if (items.length === 20) return { items, next: items.at(-1)?.archived }
        items.push({ ...stub(l), content: m.content.slice(Math.max(0, at - 48), at + 160) })
      }
    return { items }
  }
}
