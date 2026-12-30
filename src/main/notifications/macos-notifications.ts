import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import type { MacNotificationPermission } from '../../shared/ipc/settings'

// weave:workbench-island-notifications
export async function getMacNotificationPermission(): Promise<MacNotificationPermission> {
  const mainDir = basename(__dirname) === 'chunks' ? dirname(__dirname) : __dirname
  try {
    const addon = createRequire(import.meta.url)(join(mainDir, 'macos-notifications.node')) as {
      readPermission(callback: (status: MacNotificationPermission) => void): void
    }
    return await new Promise<MacNotificationPermission>(resolve => {
      const timeout = setTimeout(() => resolve('unknown'), 2000)
      addon.readPermission(status => {
        clearTimeout(timeout)
        resolve(status)
      })
    })
  } catch (error) {
    console.warn('[notifications] Cannot read macOS permission', error)
    return 'unknown'
  }
}
