import { app } from 'electron'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { localDefaultShell } from '../platform/local-shell'
import { configService } from '../config/service'
import { createCompanionTerminal, submitCompanionTerminalLine } from '../ipc/terminal-handlers'
import { listRegisteredWorkspaces, resolveRegisteredWorkspace } from './workspace-registry'
import { CompanionActionTokens, CompanionAuditStore, CompanionBindingStore, CompanionDedupe, CompanionGateway, MainProcessTerminalControl } from './index'
import { remoteRequestSchema, remoteSignatureSchema, type FeishuRemoteProviderConfig } from '@janusx/plugin-sdk/remote-notifications'
import type { NativeHandler, JsonValue } from '@janusx/plugin-sdk'

function createGateway(config: FeishuRemoteProviderConfig, active: () => boolean, allowedProject: (id: string) => boolean) {
  const terminals = new MainProcessTerminalControl(submitCompanionTerminalLine)
  function permitted(id: string) {
    const terminal = terminals.getTerminal(id)
    return !!terminal && active() && allowedProject(terminal.workspaceId)
  }
  function verifyTarget(id: string) { if (!permitted(id)) throw new Error('Terminal access revoked') }
  const root = join(app.getPath('userData'), 'janusx', 'companion')
  return new CompanionGateway({
    policy: () => ({
      enabled: Boolean(active() && config.inboundControlEnabled),
      mode: config.mode ?? 'webhook',
      allowedOpenIds: config.allowedOpenIds ?? [],
      maxPromptLength: config.maxPromptLength,
    }),
    bindings: new CompanionBindingStore(join(root, 'bindings.json')),
    tokens: new CompanionActionTokens(createHash('sha256').update(
      `janusx:${config.appId}:${config.appSecret}`,
    ).digest('hex')),
    dedupe: new CompanionDedupe(join(root, 'dedupe.json')),
    audit: new CompanionAuditStore(
      join(root, 'audit.jsonl'),
      config.auditRetentionDays * 24 * 60 * 60 * 1000,
    ),
    terminals: {
      getTerminal: id => permitted(id) ? terminals.getTerminal(id) : undefined,
      listTerminals: () => terminals.listTerminals().filter(item => active() && allowedProject(item.workspaceId)),
      submitLine(id, text) { verifyTarget(id); terminals.submitLine(id, text) },
      interrupt(id) { verifyTarget(id); terminals.interrupt(id) },
      getPendingApprovalId: id => permitted(id) ? terminals.getPendingApprovalId(id) : undefined,
      hasPendingApproval: id => permitted(id) && terminals.hasPendingApproval(id),
      respondToApproval(id, approved) { verifyTarget(id); terminals.respondToApproval(id, approved) },
      clearPendingApproval(id) { if (permitted(id)) terminals.clearPendingApproval(id) },
    },
    createTerminal: async (workspaceId, engine) => {
      const rootDir = join(app.getPath('userData'), 'janusx', 'workspaces')
      const record = await resolveRegisteredWorkspace(rootDir, workspaceId)
      if (!active() || !allowedProject(workspaceId)) throw new Error('Workspace access revoked')
      const workspacePath = record.path
      const terminalId = randomUUID()
      await createCompanionTerminal({
        id: terminalId,
        workspaceId,
        cwd: workspacePath,
        shell: localDefaultShell(),
        preset: engine,
      })
      return terminalId
    },
    listWorkspaces: async () => {
      const rootDir = join(app.getPath('userData'), 'janusx', 'workspaces')
      return (await listRegisteredWorkspaces(rootDir)).filter(item => active() && allowedProject(item.id))
    },
    bindingTtlMs: config.bindingTtlMinutes * 60 * 1000,
  })
}

/** One authorized native-process generation. Configuration and revocation are checked at the host. */
export function createRemoteSessionHost(active: () => boolean, allowedProject: (id: string) => boolean): NativeHandler {
  let current: { key: string; gateway: CompanionGateway } | undefined
  return async (method, value, signal) => {
    const remote = await configService.getRemoteNotificationSettings()
    signal.throwIfAborted()
    if (!active()) throw new Error('Remote plugin is inactive')
    if (method === 'remote.settings.read') return remote as unknown as JsonValue
    if (method === 'remote.settings.save') {
      const updated = await configService.updateNotificationSettings({ remote: value as unknown as typeof remote })
      current = undefined
      return updated.remote as unknown as JsonValue
    }
    const config = remote.providers.feishu
    if (!remote.enabled || !config.enabled || config.mode !== 'app' || !config.inboundControlEnabled) throw new Error('Remote control is disabled')
    const key = JSON.stringify(config)
    if (current?.key !== key) current = { key, gateway: createGateway(config, () => current?.key === key && active(), allowedProject) }
    if (method === 'remote.execute') {
      const request = remoteRequestSchema.parse(value)
      if (['approve', 'reject', 'create-terminal'].includes(request.command.type) && !request.actionToken) throw new Error('Card action requires a token')
      return JSON.parse(JSON.stringify(await current.gateway.execute(request)))
    }
    if (method === 'remote.sign') {
      const { context, target, expiresAt } = remoteSignatureSchema.parse(value)
      if (!config.allowedOpenIds.includes(context.operatorOpenId)) throw new Error('Operator is not authorized')
      const expiry = Math.min(expiresAt, Date.now() + config.actionTokenTtlMinutes * 60_000)
      return 'terminalId' in target
        ? current.gateway.issueActionToken(context, target.terminalId, target.action, expiry)
        : current.gateway.issueWorkspaceActionToken(context, target.workspaceId, target.engine, expiry)
    }
    throw new Error('Unknown remote session request')
  }
}
