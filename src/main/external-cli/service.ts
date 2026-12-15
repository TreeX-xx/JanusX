import { realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { runtimeCapability } from '../../shared/runtime/capabilities'
import { localRuntimeContext, localSystem } from '../platform/runtime-context'
import { createSystemCliInstaller } from './system-install'
import { dshProfileHint } from './managed-install'
import { clearCache } from '../janus-runner/cli-resolver'
import type {
  ExternalCliApplyResult,
  ExternalCliDetectResult,
  ExternalCliInstallResult,
  ExternalCliInstallOptions,
  ExternalCliLatestResult,
  ExternalCliSyncState,
  ExternalCliToolId,
  TerminalApplyModelRequest,
  TerminalApplyModelResult,
  TerminalModelState,
  TerminalRollbackResult,
} from '../../shared/ipc/external-cli'
import type { ExternalCliRollbackResult } from '../../shared/ipc/external-cli'
import { AuthType } from '@janusx/llm-core'
import { llmConfigStore } from '../llm/ConfigStore'
import { getExternalCliTool, OPENCODE_PACKAGES } from './tool-registry'
import type { ExternalCliToolDescriptor } from './tool-registry'
import { CliDetector } from './cli-detector'
import { CliInstaller } from './installer'
import { agyRelease, installAgy, type AgyInstallControl } from './agy-install'
import { fetchLatestVersion } from './latest'
import { compareCliVersions, isExternalCliInstallOptions, openCodeChannel } from '../../shared/ipc/external-cli'
import { fetchOpenCodeVersions } from './opencode-releases'
import { ClaudeSettingsApplier, claudeSettingsApplier } from './settings-applier'
import { isModelTerminal, terminalModelUnsupported, terminalProjectors, type TerminalProjectors } from './terminal-projectors'
import { ExternalCliSyncStateStore, externalCliSyncStateStore } from './sync-state'

// Note: 外部 CLI 版本检测与安装编排入口 —— 见 .agents/notes/terminal/cli/cc-switch-multi-terminal.md
// Note: LLM 多 CLI 管理（现有 LLM Provider 借给外部 CLI，含同步状态）走同一门面，原子备份与重读校验是硬性要求 —— 见 .agents/notes/terminal/cli/cc-switch-multi-terminal.md
export interface ExternalCliService {
  detect(toolId: ExternalCliToolId): Promise<ExternalCliDetectResult>
  latest(toolId: ExternalCliToolId): Promise<ExternalCliLatestResult>
  install(toolId: ExternalCliToolId, options?: ExternalCliInstallOptions, agy?: AgyInstallControl): Promise<ExternalCliInstallResult>
  applyProvider(toolId: ExternalCliToolId, providerId: string | null): Promise<ExternalCliApplyResult>
  syncState(): Promise<ExternalCliSyncState>
  rollbackProfile(): Promise<ExternalCliRollbackResult>
  readTerminalModel(toolId: ExternalCliToolId): Promise<TerminalModelState>
  applyTerminalModel(request: TerminalApplyModelRequest): Promise<TerminalApplyModelResult>
  rollbackTerminal(toolId: ExternalCliToolId): Promise<TerminalRollbackResult>
}

/** 从现有 LLM 引擎解析出的可同步凭证；null 表示没有可用配置。 */
export interface ExternalCliLlmCredentials {
  providerId: string
  providerName: string
  baseURL: string
  authToken: string
  model?: string
}

async function defaultResolveLlmCredentials(providerId: string | null): Promise<ExternalCliLlmCredentials | null> {
  // 凭证唯一来源是 Claude 终端的自有集合；显式 id 与终端默认都只在该集合内解析。
  const provider = providerId === null
    ? await llmConfigStore.getTerminalDefaultSettings('claude')
    : await llmConfigStore.getTerminalProvider('claude', providerId)
  if (!provider || provider.enabled === false) return null
  if (provider.authType !== AuthType.API_KEY && provider.authType !== AuthType.ANTHROPIC) return null
  const baseURL = provider.baseURL?.trim() ?? ''
  const authToken = provider.apiKey?.trim() ?? ''
  if (!baseURL || !authToken) return null
  const model = provider.modelId?.trim() || provider.defaultModelId?.trim() || undefined
  return { providerId: provider.id, providerName: provider.name, baseURL, authToken, ...(model ? { model } : {}) }
}

function notInstalled(toolId: ExternalCliToolId, error: string): ExternalCliDetectResult {
  return { toolId, installed: false, runnable: false, hint: error }
}

export class DefaultExternalCliService implements ExternalCliService {
  private readonly installer = createSystemCliInstaller()
  private installing = false

  constructor(
    private readonly detectors: Partial<Record<ExternalCliToolId, CliDetector>> = {},
    private readonly applier: ClaudeSettingsApplier = claudeSettingsApplier,
    private readonly syncStore: ExternalCliSyncStateStore = externalCliSyncStateStore,
    private readonly resolveLlmCredentials: (providerId: string | null) => Promise<ExternalCliLlmCredentials | null> = defaultResolveLlmCredentials,
    installer?: CliInstaller,
    private readonly projectors: TerminalProjectors = terminalProjectors,
    private readonly openCodeVersions: typeof fetchOpenCodeVersions = fetchOpenCodeVersions,
  ) {
    if (installer) this.installer = installer
  }

  private detectorFor(toolId: ExternalCliToolId): CliDetector {
    const existing = this.detectors[toolId]
    if (existing) return existing
    const created = new CliDetector(toolId)
    this.detectors[toolId] = created
    return created
  }

  async detect(toolId: ExternalCliToolId): Promise<ExternalCliDetectResult> {
    if (!getExternalCliTool(toolId)) return notInstalled(toolId, 'Unsupported tool.')
    clearCache()
    let probe = await this.detectorFor(toolId).detect()
    if (toolId === 'dsh' && probe.runnable) {
      const hint = await dshProfileHint()
      if (hint) probe = { ...probe, runnable: false, hint }
    }
    const target = localRuntimeContext().identity
    const dependency = probe.runnable ? 'ready' : probe.error || probe.installed ? 'failed' : 'missing'
    return { ...probe, capability: runtimeCapability('terminal', toolId, target, dependency),
      installCapability: runtimeCapability('install', toolId, target), conversationCapability: runtimeCapability('conversation', toolId, target, dependency) }
  }

  async latest(toolId: ExternalCliToolId): Promise<ExternalCliLatestResult> {
    const tool = getExternalCliTool(toolId)
    if (!tool) return { toolId }
    if (toolId === 'opencode') {
      const versions = await this.openCodeVersions()
      return { toolId, versions }
    }
    if (toolId === 'agy') return { toolId, latestVersion: (await agyRelease(localSystem().platform, localSystem().architecture).catch(() => undefined))?.version }
    if (!tool.npmPackage) return { toolId }
    return { toolId, latestVersion: await fetchLatestVersion(tool.npmPackage) }
  }

  async install(toolId: ExternalCliToolId, options?: ExternalCliInstallOptions, agy?: AgyInstallControl): Promise<ExternalCliInstallResult> {
    let tool = getExternalCliTool(toolId)
    if (!tool) return { toolId, success: false, error: 'Unsupported tool.' }
    const capability = runtimeCapability('install', toolId, localRuntimeContext().identity)
    if (capability.status !== 'available') return { toolId, success: false, error: capability.message }
    if (options !== undefined && (toolId !== 'opencode' || !isExternalCliInstallOptions(options))) {
      return { toolId, success: false, error: 'Invalid install options.' }
    }
    // 全局忙守卫：npm -g 并发写会互相破坏，串行是硬性要求。
    if (this.installing || this.installer.isBusy()) return { toolId, success: false, error: 'Another install is already running.' }
    this.installing = true
    try {
      let version: string | undefined
      let replace: ExternalCliToolDescriptor | undefined
      if (toolId === 'opencode') {
        const current = await this.detectorFor(toolId).detect()
        const currentChannel = openCodeChannel(current.version)
        // An unversioned existing binary must not silently cross release lines.
        const channel = options?.channel ?? (current.installed ? currentChannel : 'v2')
        if (!channel) return { toolId, success: false, error: 'OpenCode version is unknown. Choose a release line explicitly.' }
        if (currentChannel === 'v2' && channel === 'v1') {
          return { toolId, success: false, error: 'Switching back to OpenCode v1 is not supported by this update action.' }
        }
        version = options?.version ?? (await this.openCodeVersions())[channel]
        if (!version || !isExternalCliInstallOptions({ channel, version })) {
          return { toolId, success: false, error: 'The selected OpenCode release is unavailable. Refresh and retry.' }
        }
        if (currentChannel === channel && current.version && compareCliVersions(version, current.version) < 0) {
          return { toolId, success: false, error: 'Refusing to downgrade OpenCode. Refresh and retry.' }
        }
        tool = { ...tool, npmPackage: OPENCODE_PACKAGES[channel], manualInstallCommand: `npm i -g ${OPENCODE_PACKAGES[channel]}@${version}` }
        // npm packages share the same opencode shim; inspect/remove the v1 package on v2 installs.
        if (channel === 'v2' && current.installed && currentChannel !== 'v2') replace = { ...tool, npmPackage: OPENCODE_PACKAGES.v1 }
      }
      const outcome = toolId === 'agy' ? await installAgy((await this.detectorFor(toolId).findCandidate())?.path, agy)
        : version ? await this.installer.install(tool, version, replace) : await this.installer.install(tool)
      if (!outcome.success) return { toolId, success: false, command: outcome.command, error: outcome.error }
      if (toolId === 'agy') agy?.report({ phase: 'detecting' })
      // 安装后重探：展示=实际运行，绝不凭 exit 0 断言成功。
      clearCache()
      const probe = await this.detectorFor(toolId).detect(outcome.target ? { path: outcome.target.path, source: 'path' } : undefined)
      if (!probe.runnable || !probe.version) {
        return { toolId, success: false, command: outcome.command, error: probe.hint ?? `Install finished but ${tool.displayName} is not runnable.` }
      }
      const expectedVersion = outcome.target?.version ?? version
      if (expectedVersion && probe.version !== expectedVersion) {
        return { toolId, success: false, command: outcome.command, error: `Installed ${tool.displayName} ${expectedVersion}, but the command reports ${probe.version} (${probe.path ?? 'unknown path'}). Check PATH and re-detect before launching.` }
      }
      if (outcome.target) {
        const active = await this.detectorFor(toolId).findCandidate()
        const targetPath = outcome.target.path
        const sameCommand = active && (resolve(active.path) === resolve(targetPath)
          || await Promise.all([realpath(active.path), realpath(targetPath)]).then(([a, b]) => a === b).catch(() => false))
        if (!sameCommand) {
          return { toolId, success: false, command: outcome.command, error: `Installed ${tool.displayName} at ${outcome.target.path}, but the active command is ${active?.path ?? 'missing'}. Re-detect before launching.` }
        }
      }
      return { toolId, success: true, command: outcome.command, version: probe.version }
    } finally {
      this.installing = false
    }
  }

  async applyProvider(toolId: ExternalCliToolId, providerId: string | null): Promise<ExternalCliApplyResult> {
    if (toolId !== 'claude') return { success: false, error: 'Unsupported tool.' }
    // 凭证唯一来源是现有 LLM 引擎的 Provider；本域不存任何密钥，只记同步来源。
    const credentials = await this.resolveLlmCredentials(providerId)
    if (!credentials) return { success: false, error: 'NO_LLM_PROVIDER' }
    try {
      const outcome = await this.applier.apply(credentials)
      await this.syncStore.record({
        providerId: credentials.providerId,
        providerName: credentials.providerName,
        baseURL: outcome.applied.baseURL,
        ...(outcome.applied.model ? { model: outcome.applied.model } : {}),
        syncedAt: Date.now(),
        backupPath: outcome.backupPath,
      })
      return { success: true, providerName: credentials.providerName, backupPath: outcome.backupPath }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async syncState(): Promise<ExternalCliSyncState> {
    return this.syncStore.get()
  }

  async rollbackProfile(): Promise<ExternalCliRollbackResult> {
    try {
      const outcome = await this.applier.rollback()
      // 回滚后 Live 已不再是同步记录的内容，诚实地清空同步态。
      await this.syncStore.clear()
      return { success: true, backupPath: outcome.backupPath }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async readTerminalModel(toolId: ExternalCliToolId): Promise<TerminalModelState> {
    if (!isModelTerminal(toolId)) {
      return { toolId, configPath: null, exists: false, error: terminalModelUnsupported(toolId) }
    }
    try {
      return await this.projectors.read(toolId)
    } catch (error) {
      const configPath = await this.projectors.configPathFor(toolId).catch(() => null as string | null)
      return { toolId, configPath, exists: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async applyTerminalModel(request: TerminalApplyModelRequest): Promise<TerminalApplyModelResult> {
    if (!isModelTerminal(request.toolId)) return { success: false, error: terminalModelUnsupported(request.toolId) }
    try {
      return await this.projectors.apply(request.toolId, request.model)
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  }

  async rollbackTerminal(toolId: ExternalCliToolId): Promise<TerminalRollbackResult> {
    if (!isModelTerminal(toolId)) return { success: false, error: terminalModelUnsupported(toolId) }
    try {
      const outcome = await this.projectors.rollback(toolId)
      return { success: true, backupPath: outcome.backupPath }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  }
}

export const externalCliService: ExternalCliService = new DefaultExternalCliService()
