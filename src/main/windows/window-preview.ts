// weave:workbench-browser
import { BrowserWindow, ipcMain, screen, type WebContents } from 'electron'
import { join } from 'node:path'
import { WINDOW_PREVIEW, type PreviewAction, type PreviewAnchor, type PreviewError, type PreviewSource, type PreviewState } from '../../shared/ipc/window-preview'
import { codexLive, registerCodexLive } from '../computer/codex-preview'
import { onComputerPreview } from '../computer/preview'
import { loadRendererWindow } from './renderer-loader'
import { previewBounds, toViewBounds } from './view-bounds'

type Panel = {
  owner: string
  run?: string
  anchor?: PreviewAnchor
  win?: BrowserWindow
  state: PreviewState
}

export function registerPreviewPanels(getHost: () => BrowserWindow | null, release: (id: number) => void, list: () => Promise<PreviewSource[] | PreviewError>) {
  const panels = new Map<string, Panel>()
  let timer: ReturnType<typeof setInterval> | undefined
  const find = (sender: WebContents) => [...panels.values()].find(p => p.win?.webContents === sender)
  const announce = () => {
    const host = getHost()
    if (host && !host.isDestroyed() && !host.webContents.isDestroyed()) host.webContents.send(WINDOW_PREVIEW.owners, [...panels.keys()])
  }
  const update = (panel: Panel) => panel.win?.webContents.send(WINDOW_PREVIEW.changed, panel.state)

  function dismiss(panel: Panel) {
    const win = panel.win
    panel.win = undefined
    win?.destroy()
    if (![...panels.values()].some(item => item.win)) {
      clearInterval(timer)
      timer = undefined
    }
  }
  function close(panel: Panel) {
    panels.delete(panel.owner)
    dismiss(panel)
    announce()
  }
  function reset() {
    codexLive?.reset()
    for (const panel of panels.values()) dismiss(panel)
    panels.clear()
  }
  function checkPointer() {
    const { x, y } = screen.getCursorScreenPoint()
    for (const panel of panels.values()) {
      if (!panel.win || !panel.state.source) continue
      const box = panel.win.getBounds()
      const near = x >= box.x - 14 && x <= box.x + box.width + 14
        && y >= box.y - 14 && y <= box.y + box.height + 14
      if (near !== panel.state.near) {
        panel.state.near = near
        update(panel)
      }
    }
  }
  function place(panel: Panel) {
    const host = getHost()
    if (!host || !panel.anchor || !host.isVisible() || host.isMinimized()) return dismiss(panel)
    const parent = host.getContentBounds()
    const pane = toViewBounds(panel.anchor, host.webContents.getZoomFactor())
    const picker = !panel.state.source && !panel.state.waiting
    const bounds = previewBounds(parent, pane, picker)
    if (!bounds) return dismiss(panel)
    if (panel.win) {
      panel.win.setBounds(bounds)
      panel.win.setFocusable(picker)
      return
    }
    const win = new BrowserWindow({
      ...bounds, parent: host, show: false, frame: false, transparent: true, skipTaskbar: true,
      acceptFirstMouse: true, focusable: picker, resizable: false, minimizable: false,
      maximizable: false, fullscreenable: false,
      webPreferences: { sandbox: true, zoomMode: 'isolated', preload: join(__dirname, '../../preload/index.cjs') },
    })
    panel.win = win
    const id = win.webContents.id
    win.once('closed', () => {
      release(id)
      if (panel.win === win) close(panel)
    })
    win.once('ready-to-show', () => { if (panel.win === win) win.showInactive() })
    void loadRendererWindow(win, url => url.searchParams.set('windowPreview', '1'), { windowPreview: '1' })
      .catch(() => { if (panel.win === win) close(panel) })
    timer ??= setInterval(checkPointer, 100)
  }

  let hostContents: WebContents | undefined
  function open(owner: string, run?: string, source?: PreviewSource, error?: PreviewError) {
    const host = getHost()
    if (!host || host.isDestroyed()) return
    if (hostContents !== host.webContents) {
      hostContents = host.webContents
      hostContents.once('destroyed', reset)
      hostContents.on('did-start-navigation', (_event, _url, inPlace, main) => { if (main && !inPlace) reset() })
      hostContents.on('render-process-gone', reset)
      host.on('hide', () => panels.forEach(dismiss))
      host.on('minimize', () => panels.forEach(dismiss))
      host.on('show', announce)
      host.on('restore', announce)
    }
    const panel = panels.get(owner)
    const waiting = !source && run?.startsWith('codex:') ? error ?? 'target' : undefined
    if (panel) {
      if (!run || (panel.run === run && panel.state.waiting === waiting
        && panel.state.source?.id === source?.id && panel.state.source?.pid === source?.pid)) return
      const paused = panel.run === run && panel.state.paused
      panel.run = run
      panel.state = { source, waiting, paused, near: false }
      place(panel)
      update(panel)
    } else {
      panels.set(owner, { owner, run, state: { source, waiting, paused: false, near: false } })
      announce()
    }
  }
  registerCodexLive({
    list,
    show(owner, run, source, error) {
      const panel = panels.get(owner)
      // Manual previews and the Janus computer controller own their selection.
      if (!panel || panel.run === run) open(owner, run, source, error)
    },
    close(owner, run) {
      const panel = panels.get(owner)
      if (panel?.run === run) close(panel)
    },
  })
  onComputerPreview((owner, run, source) => {
    if (source) return open(owner, run, source)
    const panel = panels.get(owner)
    if (panel && (!run || run === panel.run)) close(panel)
  })
  const fromHost = (e: Electron.IpcMainEvent) => e.sender === getHost()?.webContents && e.senderFrame === e.sender.mainFrame
  ipcMain.on(WINDOW_PREVIEW.open, (event, owner: string) => {
    if (fromHost(event) && typeof owner === 'string' && owner.startsWith('terminal:')) open(owner)
  })
  ipcMain.on(WINDOW_PREVIEW.layout, (event, anchors: PreviewAnchor[]) => {
    if (!fromHost(event) || !Array.isArray(anchors)) return
    for (const panel of panels.values()) {
      panel.anchor = anchors.find(a => a?.owner === panel.owner && [a.x, a.y, a.width, a.height].every(Number.isFinite))
      place(panel)
    }
  })
  ipcMain.on(WINDOW_PREVIEW.action, (event, action: PreviewAction) => {
    const panel = find(event.sender)
    if (!panel || event.senderFrame !== event.sender.mainFrame) return
    if (action === 'close') {
      codexLive?.dismiss(panel.owner)
      return close(panel)
    }
    if (action === 'toggle') panel.state.paused = !panel.state.paused
    if (action === 'switch' || (typeof action === 'object' && action?.select)) {
      if (panel.run?.startsWith('codex:')) codexLive?.dismiss(panel.owner)
      panel.state = { source: action === 'switch' ? undefined : action.select, paused: false, near: false }
      place(panel)
    }
    update(panel)
  })
  return find
}
