// Note: .agents/notes/workspace/workspace-runtime-import.md
// Bundled without Electron; this process runs on the Linux workspace host.
import { createInterface } from 'node:readline'
import { realpath, stat } from 'node:fs/promises'
import { relative, isAbsolute } from 'node:path'
import { registerHarnessDocumentHandlers, type DocumentHandler } from '../harness/document-handlers'
import { harnessNoteService } from '../harness/service'
import { requireBlueprintPlugin } from '../plugins/legacy-blueprint'
import { scanExternalSessions, type ExternalSessionSink } from '../sessions/external-session-scanner'
import type { ImportExternalSessionInput } from '../sessions/session-registry'
import { readTranscriptDetail } from '../sessions/transcript-reader'
import { buildProviderResumeArgs } from '../../shared/ipc/session'

console.log = console.debug = console.info = (...args) => console.error(...args)
const handlers = new Map<string, DocumentHandler>()
registerHarnessDocumentHandlers((channel, handler) => handlers.set(channel, handler))
const sessions = new Map<string, ImportExternalSessionInput>()
const collector: ExternalSessionSink = {
  listSessions: () => [...sessions.values()], beginBatch() {}, endBatch() {},
  importExternalSession(input: ImportExternalSessionInput) { sessions.set(`${input.engine}:${input.providerSessionId}:${input.transcriptPath}`, input); return input },
}

async function scopedSession(root: string, key: string, transcriptPath?: string) {
  sessions.clear()
  await scanExternalSessions(collector, { cwdRoots: [root], remote: true })
  const matches = [...sessions.values()].filter(item => `${item.engine}:${item.providerSessionId}` === key &&
    (!transcriptPath || item.transcriptPath === transcriptPath || item.codexHistoryPrefix?.some(part => part.path === transcriptPath)))
  if (matches.length > 1) throw new Error('Remote session identity is ambiguous; select an exact history file')
  const record = matches[0]
  if (!record) throw new Error('Remote provider history is no longer available')
  const cwd = await realpath(record.cwd)
  const rel = relative(await realpath(root), cwd)
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error('Session belongs to another workspace directory')
  return record
}

async function dispatch(data: { method: string; root: string; owner: number; args: any[] }) {
  if (data.method === 'session.scan') {
    sessions.clear()
    const scan = await scanExternalSessions(collector, { cwdRoots: [data.root], remote: true })
    const root = await realpath(data.root)
    const records = [...sessions.values()].filter(record => {
      const rel = relative(root, record.cwd)
      return rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)
    })
    return { records, issues: scan.issues }
  }
  if (data.method === 'session.transcript' || data.method === 'session.resume') {
    const record = await scopedSession(data.root, data.args[0], data.args[1])
    if (data.method === 'session.transcript') return readTranscriptDetail(record.transcriptPath, record.engine, record.providerSessionId, record.codexHistoryPrefix)
    const args = buildProviderResumeArgs(record.engine, record.providerSessionId, record.transcriptPath)
    if (!args || !['claude', 'codex', 'opencode', 'pi'].includes(record.engine)) throw new Error('This provider does not support native resume')
    const detail = await readTranscriptDetail(record.transcriptPath, record.engine, record.providerSessionId, record.codexHistoryPrefix)
    if (!detail) throw new Error('Cannot read the original provider history; no process was started')
    if (!(await stat(record.cwd)).isDirectory()) throw new Error('Original session directory is unavailable')
    // The desktop's remote terminal adapter validates/resolves the CLI using the
    // same system Linux environment as installation and external terminals.
    return { args, cwd: record.cwd, engine: record.engine, command: record.engine }
  }
  if (data.method === 'blueprint.ui.save') return requireBlueprintPlugin()
  const handler = handlers.get(data.method)
  if (!handler) throw new Error('CAPABILITY_UNAVAILABLE: This operation is not available on remote workspaces yet')
  if (data.method === 'harness:index:rev') await harnessNoteService.rescan(data.root)
  return handler({ sender: { id: data.owner, once() {} } }, data.root, ...data.args)
}

// Serialize mutations and preview ownership within one long-lived backend.
let queue = Promise.resolve()
createInterface({ input: process.stdin }).on('line', line => {
  queue = queue.then(async () => {
    let id: unknown
    try {
      const data = JSON.parse(line); id = data.id
      const result = await dispatch(data)
      process.stdout.write(JSON.stringify({ id, result: result ?? null }) + '\n')
    } catch (error) {
      const failure = error as { code?: string; message?: string }
      process.stdout.write(JSON.stringify({ id, error: { ...failure, message: failure?.message ?? String(error) } }) + '\n')
    }
  })
})
