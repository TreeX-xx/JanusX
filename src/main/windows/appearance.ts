import { localPlatform } from '../platform/local-platform'
import { BrowserWindow, ipcMain, nativeTheme, type WebContents } from 'electron'
import { z } from 'zod'
import { BACKPLATE_HEX, DESKTOP_PET_SIZES, JANUS_OUTFITS, THEME_CHANNELS, UI_ZOOM_LEVELS, isCustomJanusId, normalizeAppTheme, type CustomJanusId, type AppearancePreferences, type AppearanceSnapshot } from '../../shared/ipc/theme'
import { getThemeBase, resolveAppearanceTheme } from '../../shared/theme/registry'
import { configService } from '../config/service'
import { SerialQueue } from '../lib/atomic-file'

const zoomTargets = new Set<WebContents>()
const listeners = new Set<(snapshot: AppearanceSnapshot) => void>()
export function onAppearanceChange(listener: (snapshot: AppearanceSnapshot) => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const changes = new SerialQueue()
const themeId = z.string().min(1)
const appearancePatch = z.object({
  theme: themeId, followSystemTheme: z.boolean(), lightTheme: themeId, darkTheme: themeId,
  uiZoom: z.custom<AppearancePreferences['uiZoom']>(value => UI_ZOOM_LEVELS.some(level => level === value)),
  memorySaver: z.boolean(),
  janusDesktop: z.boolean(),
  janusDesktopSize: z.custom<AppearancePreferences['janusDesktopSize']>(value => DESKTOP_PET_SIZES.some(size => size === value)),
  janusOutfit: z.union([z.enum(JANUS_OUTFITS), z.custom<CustomJanusId>(isCustomJanusId)]), janusBackplateColor: z.string().regex(BACKPLATE_HEX).nullable(),
}).partial().strict()

export function workbenchZoomPreferences(): Pick<Electron.WebPreferences, 'zoomMode' | 'zoomFactor'> {
  return { zoomMode: 'isolated', zoomFactor: configService.getAppearance().uiZoom / 100 }
}

export function syncNativeAppearance(): void {
  const settings = configService.getAppearance()
  if (settings.followSystemTheme) nativeTheme.themeSource = 'system'
  else if (localPlatform() === 'darwin') nativeTheme.themeSource = getThemeBase(settings.theme)
}

function broadcastAppearance(snapshot: AppearanceSnapshot): void {
  listeners.forEach(listener => listener(snapshot))
  for (const window of BrowserWindow.getAllWindows()) {
    if (window.webContents.isDestroyed()) continue
    window.webContents.send(THEME_CHANNELS.preferencesChanged, snapshot)
    window.webContents.send(THEME_CHANNELS.changed, resolveAppearanceTheme(snapshot))
  }
}

function applyZoom(contents: WebContents, percent: number): void {
  if (Math.abs(contents.getZoomFactor() - percent / 100) > 0.001) contents.setZoomFactor(percent / 100)
}

function changeAppearance(change: Partial<AppearancePreferences> | 'larger' | 'smaller'): Promise<AppearanceSnapshot> {
  return changes.run(async () => {
    const previous = configService.getAppearance()
    let patch: Partial<AppearancePreferences>
    if (typeof change === 'string') {
      const next = UI_ZOOM_LEVELS.indexOf(previous.uiZoom) + (change === 'larger' ? 1 : -1)
      const uiZoom = UI_ZOOM_LEVELS[next]
      if (uiZoom === undefined) return previous
      patch = { uiZoom }
    } else {
      patch = change
    }
    await configService.update(patch)
    if (patch.followSystemTheme !== undefined || patch.theme !== undefined) syncNativeAppearance()
    const snapshot = configService.getAppearance()
    if (snapshot.uiZoom !== previous.uiZoom) {
      for (const contents of zoomTargets) if (!contents.isDestroyed()) applyZoom(contents, snapshot.uiZoom)
    }
    broadcastAppearance(snapshot)
    return snapshot
  })
}

// Host pages and plugin UI use isolated zoom so external browser tabs keep their own scale.
export function registerWorkbenchZoom(contents: WebContents): void {
  zoomTargets.add(contents)
  contents.once('destroyed', () => zoomTargets.delete(contents))
  contents.on('dom-ready', () => applyZoom(contents, configService.getAppearance().uiZoom))
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt || !(localPlatform() === 'darwin' ? input.meta : input.control)) return
    let change: 'larger' | 'smaller' | Partial<AppearancePreferences>
    if (input.key === '+' || input.key === '=') change = 'larger'
    else if (input.key === '-') change = 'smaller'
    else if (input.key === '0') change = { uiZoom: 100 }
    else return
    event.preventDefault()
    void changeAppearance(change).catch(error => console.warn('[appearance] Could not save interface size', error))
  })
}

export function registerAppearanceHandlers(): void {
  ipcMain.handle(THEME_CHANNELS.preferences, () => configService.getAppearance())
  ipcMain.handle(THEME_CHANNELS.updatePreferences, (_event, patch: unknown) => changeAppearance(appearancePatch.parse(patch)))
  ipcMain.handle(THEME_CHANNELS.get, () => configService.getCachedTheme())
  ipcMain.handle(THEME_CHANNELS.update, async (_event, theme: unknown) => {
    const snapshot = await changeAppearance({ theme: normalizeAppTheme(theme), followSystemTheme: false })
    return snapshot.theme
  })
  nativeTheme.on('updated', () => {
    const snapshot = configService.getAppearance()
    if (snapshot.followSystemTheme) broadcastAppearance(snapshot)
  })
}
