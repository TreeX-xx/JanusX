import type { BrowserWindow } from 'electron'
import { ipcMain } from 'electron'
import { ROUNDTABLE_CHANNELS, type RoundtableStartInput } from '../../shared/ipc/roundtable'
import type { RoundtableService } from '../roundtable/service'
import type { PluginService } from '../plugins/service'
import type { RoundtableAdvanceOptions, RoundtableEventEnvelope, RoundtableState } from '../../shared/roundtable/events'

function requestKey(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !value.trim() || value.length > 128) throw new Error('Invalid roundtable request id')
  return value
}

function advanceOptions(input: unknown): RoundtableAdvanceOptions | undefined {
  if (input === undefined) return undefined
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid roundtable advance options')
  const { expectedRound, questionId } = input as Record<string, unknown>
  if (expectedRound !== undefined && (typeof expectedRound !== 'number' || !Number.isSafeInteger(expectedRound) || expectedRound < 0)) throw new Error('Invalid expected round')
  if (questionId !== undefined && (typeof questionId !== 'string' || !questionId || questionId.length > 512)) throw new Error('Invalid roundtable question')
  return { expectedRound, questionId }
}

function validateStartInput(input: unknown): RoundtableStartInput {
  if (typeof input === 'string') return { prompt: input }
  if (!input || typeof input !== 'object') throw new Error('Invalid roundtable start input')
  const value = input as Record<string, unknown>
  if (typeof value.prompt !== 'string') throw new Error('Roundtable prompt must be a string')
  const resources = value.workspaceResources
  if (resources !== undefined && !Array.isArray(resources)) throw new Error('Invalid roundtable workspace resources')
  const workspaceResources = resources?.map((resource: unknown) => {
    if (!resource || typeof resource !== 'object' || !('workspaceId' in resource) || typeof resource.workspaceId !== 'string'
      || !('workspaceName' in resource) || typeof resource.workspaceName !== 'string'
      || !('workspacePath' in resource) || typeof resource.workspacePath !== 'string') throw new Error('Invalid roundtable workspace resource')
    return { workspaceId: resource.workspaceId, workspaceName: resource.workspaceName, workspacePath: resource.workspacePath }
  })
  const { toolTimeoutMs, returnOnStart } = value
  if (returnOnStart !== undefined && typeof returnOnStart !== 'boolean') throw new Error('Invalid roundtable receipt request')
  if (toolTimeoutMs !== undefined && (typeof toolTimeoutMs !== 'number' || !Number.isInteger(toolTimeoutMs) || toolTimeoutMs < 1000 || toolTimeoutMs > 120000)) throw new Error('Invalid roundtable tool timeout')
  return { prompt: value.prompt, workspaceResources, toolTimeoutMs, returnOnStart, requestId: requestKey(value.requestId) }
}
export function registerRoundtableHandlers(getMainWindow: () => BrowserWindow | null, plugins: Pick<PluginService, 'acquireRoundtable'>): void {
  const services = new WeakMap<AbortSignal, RoundtableService>()
  const publish = (event: RoundtableEventEnvelope) => {
    const window = getMainWindow()
    if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(ROUNDTABLE_CHANNELS.event, event)
  }
  async function use<T>(operation: (service: RoundtableService) => Promise<T>): Promise<T> {
    const access = await plugins.acquireRoundtable()
    try {
      const { RoundtableService } = await import('../roundtable/service')
      access.signal.throwIfAborted()
      let service = services.get(access.signal)
      if (!service) {
        service = new RoundtableService(access, publish)
        services.set(access.signal, service)
      }
      return await operation(service)
    } finally { access.release() }
  }
  ipcMain.handle(ROUNDTABLE_CHANNELS.listMeetings, () => use(service => service.listMeetings()))
  ipcMain.handle(ROUNDTABLE_CHANNELS.start, (_event, input) => {
    const request = validateStartInput(input)
    if (!request.returnOnStart) return use(service => service.start(request))
    let acknowledge!: (state: RoundtableState) => void
    const receipt = new Promise<RoundtableState>(resolve => { acknowledge = resolve })
    const finished = use(service => service.start(request, acknowledge))
    // The invocation retains its plugin grant until the background round and its journal have settled.
    return Promise.race([receipt, finished])
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.advance, (_event, sessionId: string, input?: string, requestId?: string, options?: unknown) => {
    if (typeof sessionId !== 'string' || (input !== undefined && typeof input !== 'string')) throw new Error('Invalid roundtable advance')
    const key = requestKey(requestId)
    const command = advanceOptions(options)
    return use(service => service.advance(sessionId, input, key, command))
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.adopt, (_event, sessionId: string, factId: string) => {
    if (typeof sessionId !== 'string' || typeof factId !== 'string' || !factId || factId.length > 512) throw new Error('Invalid roundtable adoption')
    return use(service => service.adopt(sessionId, factId))
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.eventsSince, (_event, sessionId: string, after: number) => {
    if (typeof sessionId !== 'string' || !Number.isSafeInteger(after) || after < 0) throw new Error('Invalid roundtable event cursor')
    return use(service => service.eventsSince(sessionId, after))
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.end, (_event, sessionId: string) => use(service => service.end(sessionId)))
  ipcMain.handle(ROUNDTABLE_CHANNELS.state, (_event, sessionId: string) => use(service => service.restore(sessionId)))
  ipcMain.handle(ROUNDTABLE_CHANNELS.restore, (_event, sessionId: string) => use(service => service.restore(sessionId)))
  ipcMain.handle(ROUNDTABLE_CHANNELS.export, (_event, sessionId: string, format: unknown) => {
    if (format !== undefined && format !== 'minutes' && format !== 'record') throw new Error('Invalid roundtable export format')
    return use(service => service.exportMarkdown(sessionId, format))
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.bundleBuild, (_event, sessionId: string, input: unknown) => {
    if (typeof sessionId !== 'string' || !sessionId) throw new Error('Invalid roundtable session id')
    if (!input || typeof input !== 'object') throw new Error('Invalid bundle build input')
    const value = input as Record<string, unknown>
    if (typeof value.repoId !== 'string' || !value.repoId) throw new Error('Bundle build needs a repoId')
    if (value.root !== undefined && typeof value.root !== 'string') throw new Error('Invalid bundle checkout root')
    if (value.factIds !== undefined && (!Array.isArray(value.factIds) || value.factIds.some((id) => typeof id !== 'string'))) {
      throw new Error('Invalid bundle fact ids')
    }
    if (value.bundleId !== undefined && typeof value.bundleId !== 'string') throw new Error('Invalid bundle id')
    if (value.revision !== undefined && (!Number.isInteger(value.revision) || (value.revision as number) < 1)) {
      throw new Error('Invalid bundle revision')
    }
    if (value.parentUri !== undefined && typeof value.parentUri !== 'string') throw new Error('Invalid bundle parentUri')
    if (value.excluded !== undefined && (!Array.isArray(value.excluded) || value.excluded.some((e) => {
      if (!e || typeof e !== 'object') return true
      const entry = e as Record<string, unknown>
      return typeof entry.factId !== 'string' || typeof entry.reason !== 'string'
    }))) throw new Error('Invalid bundle exclusions')
    return use(service => service.buildBundle(sessionId, value as {
      factIds?: string[]
      repoId: string
      bundleId?: string
      revision?: number
      parentUri?: string
      excluded?: Array<{ factId: string; reason: string }>
    }))
  })
  ipcMain.handle(ROUNDTABLE_CHANNELS.bundleApply, (_event, root: string, bundle: unknown, reason: string) => {
    if (typeof root !== 'string' || !root) throw new Error('Invalid bundle apply root')
    if (!bundle || typeof bundle !== 'object') throw new Error('Invalid bundle')
    if (typeof reason !== 'string' || !reason) throw new Error('Bundle apply needs a reason')
    return use(service => service.applyBundle(root, bundle as Parameters<RoundtableService['applyBundle']>[1], reason))
  })
}
