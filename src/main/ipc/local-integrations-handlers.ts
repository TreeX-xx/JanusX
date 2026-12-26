import { app, ipcMain, shell, type BrowserWindow } from 'electron'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import { LOCAL_INTEGRATION_CHANNELS, LOCAL_INTEGRATION_CLIENTS } from '../../shared/local-integrations'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import type { PluginService } from '../plugins/service'
import { LocalIntegrationService } from '../local-integrations/service'
import { installIntegrationPolicies, ruleSchema } from '../local-integrations/project-policy'
import { disconnectBrowserTerminalClient } from '../browser/terminal-service'

const querySchema = z.object({ client: z.enum(LOCAL_INTEGRATION_CLIENTS), scope: z.enum(['user', 'workspace']), workspaceId: z.string().regex(/^[\w-]{1,128}$/).optional() }).strict()
const idSchema = z.string().min(1).max(256)
const revisionSchema = z.string().regex(/^[a-f0-9]{64}$/)
const ruleChangeSchema = z.object({ query: querySchema, kind: z.enum(['skill', 'mcp']), rule: ruleSchema, expectedRevision: revisionSchema }).strict()
const saveSchema = z.object({ query: querySchema, sourceId: idSchema, entryId: idSchema.optional(), name: z.string().min(1).max(128), content: z.string().max(256 * 1024), expectedRevision: revisionSchema }).strict()

// only trusted application windows may manage local native client files — weave:workbench-skills-mcp
export function registerLocalIntegrationHandlers(getAllowedWindows: () => readonly BrowserWindow[], resolveWorkspace: ResolveWorkspaceRoot, getPlugins: () => PluginService | undefined) {
  const policies = installIntegrationPolicies(join(app.getPath('userData'), 'janusx', 'integration-policies'))
  const service = new LocalIntegrationService({ policies, home: homedir(), env: process.env, resolveWorkspace, plugins: () => getPlugins()?.snapshot().plugins ?? [], trashItem: path => shell.trashItem(path), backupDirectory: join(app.getPath('userData'), 'local-integrations-backups'), onMcpChange: disconnectBrowserTerminalClient })
  const handle = (channel: string, operation: (...args: unknown[]) => Promise<unknown>) => ipcMain.handle(channel, (event, ...args) => {
    if (event.senderFrame !== event.sender.mainFrame || !getAllowedWindows().some(window => !window.isDestroyed() && window.webContents === event.sender)) throw new Error('Local integration request is not authorized')
    return operation(...args)
  })
  handle(LOCAL_INTEGRATION_CHANNELS.scan, query => service.scan(querySchema.parse(query)))
  handle(LOCAL_INTEGRATION_CHANNELS.setRule, input => service.setRule(ruleChangeSchema.parse(input)))
  handle(LOCAL_INTEGRATION_CHANNELS.read, (query, id) => service.read(querySchema.parse(query), idSchema.parse(id)))
  handle(LOCAL_INTEGRATION_CHANNELS.save, input => service.save(saveSchema.parse(input)))
  handle(LOCAL_INTEGRATION_CHANNELS.prepareRemoval, (query, id, revision) => service.prepareRemoval(querySchema.parse(query), idSchema.parse(id), revisionSchema.parse(revision)))
  handle(LOCAL_INTEGRATION_CHANNELS.remove, token => service.remove(z.string().uuid().parse(token)))
  handle(LOCAL_INTEGRATION_CHANNELS.revealBackup, async id => { shell.showItemInFolder(await service.revealBackupPath(z.string().uuid().parse(id))) })
  handle(LOCAL_INTEGRATION_CHANNELS.reveal, async (query, id) => { shell.showItemInFolder(await service.revealPath(querySchema.parse(query), idSchema.parse(id))) })
  let probing = false
  handle(LOCAL_INTEGRATION_CHANNELS.probe, async (query, id, revision) => {
    if (probing) throw new Error('probe-busy')
    probing = true
    try {
      const { config, cwd } = await service.probeConfiguration(querySchema.parse(query), idSchema.parse(id), revisionSchema.parse(revision))
      const { probeMcp } = await import('../local-integrations/probe')
      return await probeMcp(config, cwd)
    } finally { probing = false }
  })
  return service
}
