import type {
  PersistedJanusConversation as Row,
  HistoryChange,
  JanusChatMessage as Message,
  JanusChatAPI,
  JanusChatStorageSnapshot as Snapshot,
} from '../../../../shared/ipc/janus-chat'

// Both React autosave and the scheduler await the same durable write. Only
// compare immutable row references after the previous write has succeeded.
export class ChatPersistence {
  private keys = new WeakMap<Message, string>()
  private sizes = new WeakMap<Message, number>()
  private ready = false

  async load(api: JanusChatAPI) {
    if (!api.openHistory || !api.commitHistory) return api.load()
    const { snapshot, revision } = await api.openHistory()
    this.ready = true
    if (snapshot && revision) {
      this.acknowledged = { id: revision, rows: new Map(snapshot.conversations.map((c) => [c.id, c])) }
      for (const row of snapshot.conversations) {
        for (const m of row.messages) if (m.bodyKey) this.keys.set(m, m.bodyKey)
      }
    }
    return snapshot
  }

  // Warming the same frozen prefix must not invalidate its model checkpoint.
  // Only trust the exact acknowledged object, never a key copied during an edit.
  sameBody(a: Message, b: Message) {
    const key = a.archived ?? this.keys.get(a)
    return !!key && key === (b.archived ?? this.keys.get(b))
  }

  // Drop bodies only after durable acknowledgement. Keep message identities
  // for routing, fork positions, pending deliveries and the viewport anchor.
  cool(rows: Row[]) {
    let rounds = 0,
      bytes = 0,
      changed = false
    const next = rows.slice()
    for (let i = rows.length - 1; i >= 0; i--) {
      const c = rows[i]
      if (!c.topic || c.topic.inputs.length || c.topic.diagnostic) continue
      const drop = (list: Message[], base = false) => {
        let result = list
        for (let j = list.length - 1; j >= 0; j--) {
          const m = list[j]
          if (!base && m.role === 'user') rounds++
          if (m.archived) continue
          const key = this.keys.get(m)
          if (!key) continue
          const size = this.sizes.get(m) ?? JSON.stringify(m).length * 2
          this.sizes.set(m, size)
          if (!base && (bytes += size) <= 4_194_304 && rounds <= 100 && m.content.length <= 32768) continue
          if (result === list) result = list.slice()
          result[j] = {
            archived: key,
            id: m.id,
            role: m.role,
            timestamp: m.timestamp,
            content: '',
            workspaceId: m.workspaceId,
            workerReportId: m.workerReportId,
            ...(m.context?.delivery ? { context: { delivery: m.context.delivery, text: '', references: [] } } : {}),
          }
        }
        return result
      }
      const messages = drop(c.messages),
        base = drop(c.topic.base, true)
      if (messages !== c.messages || base !== c.topic.base) {
        changed = true
        next[i] = { ...c, messages, topic: { ...c.topic, base } }
      }
    }
    return changed ? next : rows
  }

  private delta(row: Row, old?: Row): HistoryChange {
    const prefix = (list: Message[], prior: Message[] = []) => {
      if (list === prior) return list.length
      let i = 0
      while (
        i < list.length &&
        i < prior.length &&
        (list[i] === prior[i] || (!!list[i].archived && this.sameBody(list[i], prior[i])))
      )
        i++
      return i
    }
    const keep = prefix(row.messages, old?.messages)
    const keepBase = row.topic ? prefix(row.topic.base, old?.topic?.base) : 0
    return {
      keep,
      keepBase,
      row: {
        ...row,
        messages: row.messages.slice(keep),
        topic: row.topic && { ...row.topic, base: row.topic.base.slice(keepBase) },
      },
    }
  }

  private last?: { snapshot: Snapshot; saved: Promise<void> }
  private acknowledged?: { id: string; rows: Map<string, Snapshot['conversations'][number]> }

  save(api: JanusChatAPI, snapshot: Snapshot) {
    const prior = this.last
    if (
      prior &&
      snapshot.activeConversationId === prior.snapshot.activeConversationId &&
      snapshot.conversations.length === prior.snapshot.conversations.length &&
      snapshot.conversations.every((row, i) => row === prior.snapshot.conversations[i])
    )
      return prior.saved

    const write = async () => {
      if (api.commitHistory && api.openHistory) {
        if (!this.ready) throw Error('History has not loaded. Refusing to overwrite it.')
        const base = this.acknowledged
        const changes = snapshot.conversations.map((row) =>
          base?.rows.get(row.id) === row ? row.id : this.delta(row, base?.rows.get(row.id)),
        )
        const saved = await api.commitHistory({
          revision: base?.id ?? null,
          active: snapshot.activeConversationId,
          rows: changes,
        })
        const deltas = new Map(changes.flatMap((c) => (typeof c === 'string' ? [] : [[c.row.id, c.row] as const])))
        for (const item of saved.keys) {
          const row = deltas.get(item.id)!
          item.messages.forEach((key, i) => this.keys.set(row.messages[i], key))
          item.base.forEach((key, i) => this.keys.set(row.topic!.base[i], key))
        }
        this.acknowledged = { id: saved.revision, rows: new Map(snapshot.conversations.map((c) => [c.id, c])) }
        return
      }
      if (!api.saveChanges) return api.save(snapshot)
      const base = this.acknowledged
      const id = await api.saveChanges({
        baseId: base?.id ?? null,
        activeConversationId: snapshot.activeConversationId,
        conversations: snapshot.conversations.map((row) => (base?.rows.get(row.id) === row ? row.id : row)),
      })
      this.acknowledged = { id, rows: new Map(snapshot.conversations.map((row) => [row.id, row])) }
    }
    const saved = prior ? prior.saved.then(write, write) : write()
    this.last = { snapshot, saved }
    void saved.catch(() => {
      if (this.last?.saved === saved) this.last = undefined
    })
    return saved
  }
}
