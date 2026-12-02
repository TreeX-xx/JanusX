import { create } from 'zustand'
import { externalCliService } from '@/services/external-cli'
import type { ExternalCliDetectResult, ExternalCliInstallOptions, ExternalCliInstallResult, ExternalCliToolId } from '../../../shared/ipc/external-cli'

type Probe = ExternalCliDetectResult & { checkedAt: number; error?: string }
export const useCliReadiness = create<{ probes: Record<string, Probe> }>(() => ({ probes: {} }))
const pending = new Map<string, Promise<Probe>>()
export function probeCli(toolId: ExternalCliToolId, workspaceId?: string, force = false): Promise<Probe> {
  const key = `${workspaceId ?? 'local'}:${toolId}`
  const active = pending.get(key)
  if (active) return force ? active.then(() => probeCli(toolId, workspaceId, true)) : active
  const cached = useCliReadiness.getState().probes[key]
  if (!force && cached && Date.now() - cached.checkedAt < 30_000) return Promise.resolve(cached)
  const promise = (async (): Promise<Probe> => {
    try {
      if (workspaceId && !window.electron.workspaceRuntime) throw new Error('Workspace runtime is unavailable')
      const result = workspaceId
        ? await window.electron.workspaceRuntime!.detectCli(workspaceId, toolId).then(result => ({ toolId, installed: result.installed, runnable: result.installed }))
        : await window.electron.externalCli.detect(toolId)
      return { ...result, checkedAt: Date.now() }
    } catch (error) {
      return { toolId, installed: false, runnable: false, checkedAt: Date.now(), error: String(error) }
    }
  })().then(result => {
    useCliReadiness.setState(state => ({ probes: { ...state.probes, [key]: result } }))
    return result
  }).finally(() => pending.delete(key))
  pending.set(key, promise)
  return promise
}

type Setup = { toolId: ExternalCliToolId; busy: boolean; checking?: boolean; error?: string; broken?: boolean; ready?: boolean }
export const useLocalCliSetup = create<{ request: Setup | null }>(() => ({ request: null }))
type CompletedInstall = { result: ExternalCliInstallResult; options?: ExternalCliInstallOptions }
export const useLocalCliInstall = create<{
  activeTool: ExternalCliToolId | null
  errors: Partial<Record<ExternalCliToolId, string>>
  completed: CompletedInstall | null
}>(() => ({ activeTool: null, errors: {}, completed: null }))

export function dismissLocalCliInstall(completed: CompletedInstall): void {
  if (useLocalCliInstall.getState().completed === completed) useLocalCliInstall.setState({ completed: null })
}

const INSTALL_BUSY = 'Another install is already running.'
const isReady = (probe: Probe) => probe.capability ? probe.capability.status === 'available' : probe.runnable

export async function installLocalCli(toolId: ExternalCliToolId, options?: ExternalCliInstallOptions): Promise<ExternalCliInstallResult> {
  if (useLocalCliInstall.getState().activeTool) return { toolId, success: false, error: INSTALL_BUSY }
  useLocalCliInstall.setState(state => ({ activeTool: toolId, completed: null, errors: { ...state.errors, [toolId]: undefined } }))
  let result: ExternalCliInstallResult
  try {
    result = await externalCliService.install(toolId, options)
    if (result.success) {
      const probe = await probeCli(toolId, undefined, true)
      if (!isReady(probe)) result = { ...result, success: false, error: probe.error ?? probe.hint ?? 'The installed tool could not be detected.' }
    }
  } catch (error) {
    result = { toolId, success: false, error: error instanceof Error ? error.message : String(error) }
  }
  const { request } = useLocalCliSetup.getState()
  if (result.success && request?.toolId === toolId) {
    useLocalCliSetup.setState({ request: { toolId, busy: false, ready: true } })
  }
  useLocalCliInstall.setState(state => ({
    activeTool: null,
    errors: { ...state.errors, [toolId]: result.success ? undefined : result.error || 'Installation failed' },
    completed: { result, options },
  }))
  return result
}

let finish: ((ready: boolean) => void) | undefined
export function closeLocalCliSetup(ready = false): void {
  const resolve = finish
  finish = undefined
  useLocalCliSetup.setState({ request: null })
  resolve?.(ready)
}

export async function ensureLocalCli(toolId: ExternalCliToolId): Promise<boolean> {
  if (!window.electron?.externalCli?.detect) return true
  // A second click must not replace the first pending launch intent.
  if (useLocalCliSetup.getState().request) return false
  const installing = useLocalCliInstall.getState().activeTool === toolId
  const cached = useCliReadiness.getState().probes[`local:${toolId}`]
  if (!installing && cached && isReady(cached) && Date.now() - cached.checkedAt < 30_000) return true
  const ready = new Promise<boolean>(resolve => { finish = resolve })
  const request: Setup = { toolId, busy: false, checking: !installing, broken: cached?.installed }
  useLocalCliSetup.setState({ request })
  if (installing) return ready
  const result = await probeCli(toolId)
  if (useLocalCliSetup.getState().request !== request) return ready
  if (isReady(result)) closeLocalCliSetup(true)
  else useLocalCliSetup.setState({ request: { ...request, checking: false, broken: result.installed, error: result.error ?? (result.installed ? result.hint : undefined) ?? (result.capability?.status === 'probe-error' ? result.capability.message : undefined) } })
  return ready
}

export async function prepareLocalCli(install: boolean): Promise<void> {
  const current = useLocalCliSetup.getState().request
  if (!current || current.busy || current.checking || current.ready) return
  const { activeTool } = useLocalCliInstall.getState()
  if (activeTool === current.toolId) return
  useLocalCliInstall.setState(state => ({ errors: { ...state.errors, [current.toolId]: undefined } }))
  if (install) {
    const capability = useCliReadiness.getState().probes[`local:${current.toolId}`]?.installCapability
    const error = activeTool ? INSTALL_BUSY : capability && capability.status !== 'available' ? capability.message : undefined
    if (error) {
      useLocalCliSetup.setState({ request: { ...current, error } })
      return
    }
    closeLocalCliSetup()
    await installLocalCli(current.toolId)
    return
  }
  const request = { ...current, busy: true, error: undefined }
  useLocalCliSetup.setState({ request })
  try {
    const probe = await probeCli(request.toolId, undefined, true)
    if (useLocalCliSetup.getState().request !== request) return
    if (isReady(probe)) closeLocalCliSetup(true)
    else useLocalCliSetup.setState({ request: { ...request, busy: false, broken: probe.installed,
      error: probe.error ?? (probe.installed ? probe.hint : undefined) } })
  } catch (error) {
    if (useLocalCliSetup.getState().request === request) useLocalCliSetup.setState({ request: { ...request, busy: false, error: error instanceof Error ? error.message : String(error) } })
  }
}
