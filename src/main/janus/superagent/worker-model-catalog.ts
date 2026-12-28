import { homedir } from 'node:os'
import type { ConversationModelOption } from '../../../shared/conversation-display'
import type { WorkerBackend } from '../../../shared/superagent'
import { CliDetector } from '../../external-cli/cli-detector'
import { managedCliEnv } from '../../external-cli/managed-paths'
import { CodexManagedTransport } from '../../terminal/codex-managed-transport'
import { resolveCodexServerBinary } from '../../terminal/codex-conversation'
import { resolveClaudeBinary } from '../../terminal/claude-conversation'
import { readClaudeCatalog } from '../../terminal/claude-models'
import { parseWorkerModelSettings, type WorkerModelSettings } from '../../../shared/superagent-worker-settings'

export type WorkerModelOption = ConversationModelOption & { isDefault?: boolean }
export type ModelChange = { model?: string; effort?: string }

/** Preserve an omitted model. Switching models drops the old model's effort. */
export function changeWorkerModel(current: WorkerModelSettings, change: ModelChange) {
  if (change.model === undefined && change.effort === undefined) throw new Error('Specify a Worker model or reasoning effort')
  const model = change.model ?? current.model
  return parseWorkerModelSettings({ terminal: current.terminal, model,
    effort: change.effort ?? (model === current.model ? current.effort : null) })
}

/** An execution checks the native catalog again before its first delivery. */
export function validateWorkerModel(selection: WorkerModelSettings, models: WorkerModelOption[]) {
  const candidates = selection.model ? models.filter(row => row.model === selection.model) : models.filter(row => row.isDefault)
  if (!candidates.length && selection.model === null) candidates.push(...models)
  if (!candidates.length) throw new Error('Worker model unavailable. Read the enabled engine model catalog and retry.')
  if (selection.effort && !candidates.every(row => row.efforts.some(option => option.effort === selection.effort))) {
    if (candidates.length > 1) throw new Error('Native default model is uncertain. Specify a model supporting this reasoning effort.')
    throw new Error('Unsupported reasoning effort for this model. Supported: ' + candidates[0].efforts.map(row => row.effort).join(', '))
  }
}

/** Global defaults use native user configuration, just like Worker launch.
 * No LLM channel lookup, configuration write, thread creation or model turn.
 */
export async function readWorkerModelCatalog(backend: WorkerBackend): Promise<WorkerModelOption[]> {
  const candidate = await new CliDetector(backend).findCandidate()
  if (!candidate) throw new Error(`${backend} is not installed`)
  const env = managedCliEnv(), cwd = homedir()
  if (backend === 'claude') {
    const catalog = await readClaudeCatalog({ binary: resolveClaudeBinary(candidate.path), cwd, env,
      settings: JSON.stringify({ disableAllHooks: true }), signal: new AbortController().signal })
    return catalog.models
  }
  const transport = new CodexManagedTransport(() => {}, () => {})
  try {
    await transport.start({ command: resolveCodexServerBinary(candidate.path), args: [], cwd, env })
    const models = new Map<string, WorkerModelOption>(), cursors = new Set<string>()
    let cursor: string | undefined
    do {
      const result = await transport.call('model/list', { limit: 100, ...(cursor ? { cursor } : {}) })
      if (!Array.isArray(result.data)) throw new Error('Invalid Codex model catalog')
      for (const raw of result.data) {
        if (!raw || raw.hidden || typeof raw.model !== 'string' || !raw.model || raw.model.length > 200) continue
        const efforts: ConversationModelOption['efforts'] = (Array.isArray(raw.supportedReasoningEfforts) ? raw.supportedReasoningEfforts : [])
          .filter((row: { reasoningEffort?: unknown } | null) => row && typeof row.reasoningEffort === 'string')
          .map((row: { reasoningEffort: string; description?: unknown }) => ({ effort: row.reasoningEffort, description: String(row.description ?? '').slice(0, 1000) }))
        models.set(raw.model, { model: raw.model, ...(raw.isDefault === true ? { isDefault: true } : {}),
          displayName: String(raw.displayName || raw.model).slice(0, 200),
          description: String(raw.description ?? '').slice(0, 2000), efforts,
          defaultEffort: efforts.some(row => row.effort === raw.defaultReasoningEffort) ? raw.defaultReasoningEffort : efforts[0]?.effort ?? null })
      }
      cursor = typeof result.nextCursor === 'string' && result.nextCursor ? result.nextCursor : undefined
      if (cursor && (cursors.has(cursor) || cursors.size >= 9 || models.size > 500)) throw new Error('Codex model catalog pagination limit reached')
      if (cursor) cursors.add(cursor)
    } while (cursor)
    // The CLI user may have selected a different default than the catalog's recommendation.
    const configured = (await transport.call('config/read', { includeLayers: false })).config?.model
    if (typeof configured === 'string' && configured) {
      for (const row of models.values()) row.isDefault = row.model === configured
    }
    return [...models.values()]
  } finally {
    await transport.stop()
  }
}

/** Collapse concurrent settings reads; refreshes after completion always reread native config. */
export class WorkerModelCatalog {
  private pending = new Map<WorkerBackend, Promise<WorkerModelOption[]>>()
  constructor(private readonly read = readWorkerModelCatalog) {}
  get(value: unknown): Promise<WorkerModelOption[]> {
    if (value !== 'codex' && value !== 'claude') return Promise.reject(new Error('Unsupported Worker backend'))
    const existing = this.pending.get(value)
    if (existing) return existing
    const request = Promise.resolve().then(() => this.read(value)).finally(() => this.pending.delete(value))
    this.pending.set(value, request)
    return request
  }
}
