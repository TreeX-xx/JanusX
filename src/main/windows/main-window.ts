import { app, BrowserWindow, nativeImage, nativeTheme } from 'electron'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { installProductionCsp } from '../bootstrap/session'
import { loadRendererWindow } from './renderer-loader'
import { syncNativeAppearance, workbenchZoomPreferences } from './appearance'
import { configService } from '../config/service'
import { getThemeDefinition } from '../../shared/theme/registry'
import { THEME_CHANNELS } from '../../shared/ipc/theme'
import icoPath from '../../../resources/icon.ico?asset'
import pngPath from '../../../resources/icon.png?asset'

// Note: build-owned assets — see .agents/notes/desktop/reproducible-verification.md
export function createMainWindow(onClosed: () => void): BrowserWindow {
  // Bootstrap loads the profile before creating any main window.
  // Note: .agents/notes/workbench/standalone-editor-initial-theme.md
  syncNativeAppearance()
  const theme = getThemeDefinition(configService.getCachedTheme())
  const appIcon = nativeImage.createFromPath(process.platform === 'win32' ? icoPath : pngPath)
  const macSidebar = process.platform === 'darwin'
  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 600,
    title: 'JanusX',
    icon: appIcon,
    frame: false,
    show: false,
    transparent: macSidebar,
    // On macOS the content clips its own corners so the clear sidebar has no native bezel.
    roundedCorners: !macSidebar,
    hasShadow: !macSidebar,
    acceptFirstMouse: macSidebar,
    backgroundColor: macSidebar ? '#00000000' : theme.tokens['shell-canvas'],
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../../preload/index.mjs'),
      sandbox: false,
      webSecurity: true,
      ...workbenchZoomPreferences(),
      webviewTag: false,
    },
  })
  let sidebarGlass = false
  if (macSidebar) {
    try {
      const mainDir = basename(__dirname) === 'chunks' ? dirname(__dirname) : __dirname
      const glass = createRequire(import.meta.url)(join(mainDir, 'workbench-glass.node')) as {
        setTransparency(handle: Buffer, percent: number, width: number): boolean
      }
      const handle = window.getNativeWindowHandle()
      sidebarGlass = glass.setTransparency(handle, 100, 0)
      if (sidebarGlass) window.webContents.ipc.on(THEME_CHANNELS.sidebarTransparency, (event, percent: unknown, width?: unknown) => {
        if (event.senderFrame === window.webContents.mainFrame && typeof percent === 'number' &&
            Number.isFinite(percent) && percent >= 0 && percent <= 100) {
          if (width !== undefined && (typeof width !== 'number' || !Number.isFinite(width) || width < 0)) return
          const points = typeof width === 'number' ? width * window.webContents.getZoomFactor() : window.getContentSize()[0]
          glass.setTransparency(handle, percent, points)
        }
      })
    } catch (error) {
      console.warn('[workbench] Using the opaque sidebar surface', error)
    }
    // AppKit draws the glass below Chromium. Match it to the sidebar text, including plugin palettes.
    window.webContents.ipc.on(THEME_CHANNELS.sidebarAppearance, (event, base: unknown) => {
      if (event.senderFrame === window.webContents.mainFrame && !configService.getAppearance().followSystemTheme && (base === 'dark' || base === 'light')) {
        if (nativeTheme.themeSource !== base) nativeTheme.themeSource = base
      }
    })
  }
  if (process.platform === 'win32' && !app.isPackaged) {
    // Windows caches taskbar icons by path separately from the native window icon.
    const icon = readFileSync(icoPath)
    const hash = createHash('sha256').update(icon).digest('hex').slice(0, 16)
    const directory = join(app.getPath('userData'), 'shell-icons')
    mkdirSync(directory, { recursive: true })
    const iconPath = join(directory, `janusx-${hash}.ico`)
    writeFileSync(iconPath, icon)
    window.setAppDetails({
      appId: 'com.janusx.app.dev',
      appIconPath: iconPath,
      appIconIndex: 0,
      relaunchCommand: `"${process.execPath}" "${process.argv[1]}"`,
      relaunchDisplayName: 'JanusX (Dev)',
    })
  }
  installProductionCsp(window.webContents.session)
  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) window.show()
  })
  window.on('closed', onClosed)
  const query: Record<string, string> = {
    initialTheme: theme.id,
    initialBackground: theme.tokens['shell-canvas'],
    initialColorScheme: theme.base,
  }
  if (sidebarGlass) query.sidebarMaterial = 'native'
  void loadRendererWindow(window, (url) => {
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
  }, query)
  return window
}
