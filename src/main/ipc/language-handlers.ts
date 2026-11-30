import { app, BrowserWindow, ipcMain } from 'electron'
import { configService } from '../config/service'
import { SYSTEM_CHANNELS } from '../../shared/ipc/system'

export function registerLanguageHandlers(): void {
  const broadcast = (preference: string | null) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send(SYSTEM_CHANNELS.languageChanged, preference)
    }
  }
  let lastLocale = app.getPreferredSystemLanguages()[0] || app.getLocale()
  ipcMain.handle(SYSTEM_CHANNELS.getLanguage, async () => configService.getLanguage())
  ipcMain.handle(SYSTEM_CHANNELS.systemLocale, () => {
    const locale = app.getPreferredSystemLanguages()[0] || app.getLocale()
    if (locale !== lastLocale) {
      lastLocale = locale
      broadcast(null)
    }
    return locale
  })
  ipcMain.handle(SYSTEM_CHANNELS.setLanguage, async (_event, lang: string) => {
    await configService.setLanguage(lang)
    broadcast(lang)
  })
}
