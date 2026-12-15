import { localPlatform } from '../platform/local-platform'
import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { SYSTEM_CHANNELS } from '../../shared/ipc/system'
import { type EditorWindowManager, type EditorWindowPayload } from './editor-window'
import type { BrowserSurfaceManager } from '../browser/surface-manager'
import { EditorRouting } from './editor-routing'
import { registerMainWindowResize } from './main-window-resize'

export function registerWindowIpc(editorWindows: EditorWindowManager, getMainWindow: () => BrowserWindow | null, browser: BrowserSurfaceManager): void {
  const mac = localPlatform() === 'darwin'
  if (mac) registerMainWindowResize(getMainWindow)
  const routing = new EditorRouting(editorWindows, getMainWindow)
  ipcMain.on(SYSTEM_CHANNELS.minimizedEditors, event => {
    if (event.sender === getMainWindow()?.webContents) editorWindows.publishMinimized()
  })
  ipcMain.on(SYSTEM_CHANNELS.restoreEditor, (event, id: number) => {
    if (event.sender === getMainWindow()?.webContents) editorWindows.restoreMinimized(id)
  })
  ipcMain.on(SYSTEM_CHANNELS.editorHostReady, event => routing.embeddedReady(event.sender))
  ipcMain.on(SYSTEM_CHANNELS.editorReceived, (event, payload: { requestId: string; success: boolean }) => routing.received(event.sender, payload.requestId, payload.success))
  // Note: .agents/notes/desktop/window-controls.md
  const observed = new WeakSet<BrowserWindow>()
  ipcMain.handle(SYSTEM_CHANNELS.getMaximized, event => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.isDestroyed()) return false
    if (!observed.has(window)) {
      observed.add(window)
      const publish = () => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) {
          window.webContents.send(SYSTEM_CHANNELS.maximizedChanged, window.isMaximized())
        }
      }
      window.on('maximize', publish)
      window.on('unmaximize', publish)
      if (mac && window === getMainWindow()) {
        window.on('enter-full-screen', publish)
        window.on('leave-full-screen', publish)
      }
    }
    return window.isMaximized()
  })
  const fullScreenWindow = (event: IpcMainInvokeEvent) => {
    const window = mac ? getMainWindow() : null
    if (!window || window.isDestroyed() || event.sender !== window.webContents ||
        event.senderFrame !== window.webContents.mainFrame) return null
    return window
  }
  ipcMain.handle(SYSTEM_CHANNELS.getFullScreen, event => fullScreenWindow(event)?.isFullScreen() ?? false)
  ipcMain.handle(SYSTEM_CHANNELS.setFullScreen, (event, fullScreen: unknown) => {
    if (typeof fullScreen === 'boolean') fullScreenWindow(event)?.setFullScreen(fullScreen)
  })
  const focusObserved = new WeakSet<BrowserWindow>()
  ipcMain.handle(SYSTEM_CHANNELS.getFocused, event => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.isDestroyed()) return false
    if (!focusObserved.has(window)) {
      focusObserved.add(window)
      const publishFocus = () => {
        if (!window.webContents.isDestroyed()) window.webContents.send(SYSTEM_CHANNELS.focusChanged, window.isFocused())
      }
      window.on('focus', publishFocus)
      window.on('blur', publishFocus)
    }
    return window.isFocused()
  })
  ipcMain.handle(SYSTEM_CHANNELS.minimize, event => BrowserWindow.fromWebContents(event.sender)?.minimize())
  ipcMain.handle(SYSTEM_CHANNELS.maximize, event => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (window) window.isMaximized() ? window.unmaximize() : window.maximize()
  })
  ipcMain.handle(SYSTEM_CHANNELS.close, event => BrowserWindow.fromWebContents(event.sender)?.close())
  ipcMain.handle(SYSTEM_CHANNELS.openEditor, async (event, payload: EditorWindowPayload) => {
    if (payload.intent === 'read' && payload.filePath && /\.html?$/i.test(payload.filePath) && !payload.session && !payload.floating) {
      if (event.senderFrame !== event.sender.mainFrame || event.sender !== getMainWindow()?.webContents) return { success: false, error: 'Invalid file opener' }
      try {
        await browser.openHtmlFile(payload.filePath, payload.workspacePath)
        return { success: true }
      } catch {
        // Keep the normal file viewer and its errors/retry available when the runtime is offline.
      }
    }
    const result = await routing.open(payload)
    if (result.success && payload.intent === 'edit-preview' && payload.workspacePath) {
      const host = editorWindows.get(payload.workspacePath) ?? getMainWindow()
      if (host?.isMinimized()) host.restore()
      host?.focus()
    }
    return result
  })
  ipcMain.on(SYSTEM_CHANNELS.editorReady, (event) => editorWindows.ready(event.sender))
  ipcMain.handle(SYSTEM_CHANNELS.confirmEditorClose, event => editorWindows.confirmClose(event.sender))
  // Note: learning verifies a loaded file, not merely creation of an editor window — see .agents/notes/workbench/appearance/first-run-learning.md
  ipcMain.on(SYSTEM_CHANNELS.editorViewed, (event, payload: { filePath?: unknown; workspacePath?: unknown }) => {
    if (getMainWindow()?.webContents !== event.sender && !editorWindows.list().some(window => window.webContents === event.sender)) return
    if (typeof payload?.filePath !== 'string' || typeof payload?.workspacePath !== 'string') return
    const main = getMainWindow()
    if (main && !main.isDestroyed()) main.webContents.send(SYSTEM_CHANNELS.editorViewed, { filePath: payload.filePath, workspacePath: payload.workspacePath })
  })
  ipcMain.handle(SYSTEM_CHANNELS.setAlwaysOnTop, (event, value: boolean) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || window.isDestroyed()) return { value: false }
    const enabled = Boolean(value)
    window.setAlwaysOnTop(enabled)
    if (window.isMinimized()) window.restore()
    if (!window.isVisible()) window.show()
    if (enabled) window.moveTop()
    window.focus()
    return { value: window?.isAlwaysOnTop() ?? false }
  })
  ipcMain.handle(SYSTEM_CHANNELS.embedEditor, (event, payload: EditorWindowPayload) => routing.embed(event.sender, payload))
}
