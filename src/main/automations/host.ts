import { app, ipcMain, Notification, type BrowserWindow } from 'electron'
import { join } from 'node:path'
import { AUTOMATIONS_CHANNELS as channels } from '../../shared/automations'
import type { AutomationService } from './service'
import { hasSavedAutomationTasks } from './storage'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { appShutdown } from '../shutdown/AppShutdown'

let instance: AutomationService | undefined
let requested = false
let activation = 0
let create: ((backgroundOnly: boolean) => Promise<AutomationService | undefined>) | undefined
let transition = Promise.resolve()
let clearNotices = () => {}
export const hasAutomationAccess = () => requested

function loadService(backgroundOnly: boolean): Promise<void> {
  const active = activation
  transition = transition.catch(() => {}).then(async () => {
    if (!requested || activation !== active || instance || !create) return
    const next = await create(backgroundOnly)
    if (requested && activation === active) instance = next
    else await next?.stop()
  })
  return transition
}
export function setAutomationAccess(enabled: boolean): Promise<void> {
  if (requested === enabled) return transition
  requested = enabled
  activation++
  if (enabled) return loadService(true)
  transition = transition.catch(() => {}).then(async () => {
    const previous = instance
    instance = undefined
    clearNotices()
    await previous?.stop()
  })
  return transition
}
export async function automationService(): Promise<AutomationService> {
  const active = activation
  await transition.catch(() => {})
  if (requested && active === activation && !instance) await loadService(false)
  if (!requested || active !== activation || !instance) throw new Error('Enable the Automations plugin to use this service.')
  return instance
}
export function registerAutomationHandlers(getWindow: () => BrowserWindow | null, resolveWorkspace: ResolveWorkspaceRoot): void {
  const notifications = new Map<string, Set<Notification>>()
  const publish = (channel: string, value?: unknown) => {
    const window = getWindow()
    if (window && !window.webContents.isDestroyed()) window.webContents.send(channel, value)
  }
  clearNotices = () => { for (const group of notifications.values()) for (const notice of group) notice.close(); notifications.clear() }
  const directory = join(app.getPath('userData'), 'janusx', 'automations')
  create = async backgroundOnly => {
    if (backgroundOnly && !await hasSavedAutomationTasks(directory)) return
    const { AutomationService } = await import('./service')
    const next = new AutomationService(directory, {
      resolveWorkspace, review: async (...args) => (await import('./executors')).executeAutomationReview(...args), changed: () => publish(channels.changed),
      removed: id => {
        for (const notice of notifications.get(id) ?? []) notice.close()
        notifications.delete(id); publish(channels.removed, id)
      },
      completed: run => {
        // These private executors do not use agent-notifier. One owner chooses one surface.
        const window = getWindow()
        if (window?.isVisible() && !window.isMinimized() && !window.webContents.isLoading()) publish(channels.completed, run)
        else if (Notification.isSupported()) {
          const notice = new Notification({ title: run.snapshot.name, body: run.message ?? `${run.state}: ${run.report?.summary.slice(0, 160) ?? run.reason ?? ''}` })
          const group = notifications.get(run.definitionId) ?? new Set<Notification>()
          notifications.set(run.definitionId, group); group.add(notice)
          notice.on('close', () => { group.delete(notice); if (!group.size) notifications.delete(run.definitionId) })
          notice.on('click', () => {
            if (!instance?.list().some(card => card.id === run.definitionId)) return
            const current = getWindow(); current?.show(); current?.focus(); publish(channels.focus, run)
          })
          notice.show()
        }
      },
    })
    try { await next.initialize(); return next } catch (error) { await next.stop(); throw error }
  }
  if (requested) void loadService(true).catch(error => console.error('[automations]', error))
  appShutdown.configure({ stopAutomations: () => setAutomationAccess(false) })
  const handle = (channel: string, action: (...args: any[]) => unknown) => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      if (event.sender !== getWindow()?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted automation caller')
      await automationService(); return action(...args)
    })
  }
  handle(channels.list, () => instance!.list())
  handle(channels.listCards, () => instance!.listCards())
  handle(channels.saveCard, (...args: Parameters<AutomationService['saveCard']>) => instance!.saveCard(...args))
  handle(channels.removeCard, (...args: Parameters<AutomationService['removeCard']>) => instance!.removeCard(...args))
  handle(channels.save, (...args: Parameters<AutomationService['save']>) => instance!.save(...args))
  handle(channels.preview, (...args: Parameters<AutomationService['preview']>) => instance!.preview(...args))
  handle(channels.run, (id: string, requestKey: string) => instance!.run(id, requestKey))
  handle(channels.history, (id: string) => instance!.history(id))
  handle(channels.cancel, (id: string) => instance!.cancel(id))
  handle(channels.remove, (id: string, revision: number) => instance!.remove(id, revision))
}
