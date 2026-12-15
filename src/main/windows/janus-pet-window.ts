import { localPlatform } from '../platform/local-platform'
// Note: .agents/notes/workbench/island/ideas/janus-functional-character.md
import { BrowserWindow, ipcMain, Menu, screen, type Point } from 'electron'
import { join } from 'node:path'
import { PET, type PetAction, type PetCommand, type PetLayout, type PetPanel, type PetState } from '../../shared/ipc/janus-pet'
import { configService } from '../config/service'
import { pendingPetRequests, subscribePetRequests } from '../terminal/pet-requests'
import { onAppearanceChange } from './appearance'
import { loadRendererWindow } from './renderer-loader'

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(Math.round(n), high))

export function registerJanusPet(getHost: () => BrowserWindow | null, showHost: () => void, saved?: Point) {
  let win: BrowserWindow | null = null
  let anchor = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : null
  let panel: PetPanel = 'closed'
  let layout: PetLayout = { left: 0, top: 0, above: false, size: 96 }
  let sequence = 0
  const deferred = new Set<string>()
  const replies = new Map<number, (ok: boolean) => void>()
  const state = (): PetState => ({ layout, requests: pendingPetRequests(), deferred: [...deferred] })
  const sendState = (target: BrowserWindow | null) => {
    if (target && !target.isDestroyed() && !target.webContents.isDestroyed()) target.webContents.send(PET.changed, state())
  }
  const notify = () => { sendState(getHost()); sendState(win) }

  const place = () => {
    if (!win) return
    const size = configService.getAppearance().janusDesktopSize
    const display = anchor ? screen.getDisplayNearestPoint({ x: anchor.x + size / 2, y: anchor.y + size / 2 })
      : screen.getDisplayMatching(getHost()?.getBounds() ?? screen.getPrimaryDisplay().workArea)
    const area = display.workArea
    const right = area.x + area.width, bottom = area.y + area.height
    anchor = { x: clamp(anchor?.x ?? right - size - 30, area.x, right - size),
      y: clamp(anchor?.y ?? bottom - size - 30, area.y, bottom - size) }
    const panelHeight = panel === 'input' ? 46 : panel === 'request' ? 140 : 0
    const width = Math.min(area.width, panelHeight ? 294 : size)
    const height = Math.min(area.height, size + panelHeight)
    const above = panelHeight > 0 && bottom - anchor.y - size < panelHeight
    const x = clamp(anchor.x + (size - width) / 2, area.x, right - width)
    const y = clamp(anchor.y - (above ? panelHeight : 0), area.y, bottom - height)
    layout = { left: anchor.x - x, top: anchor.y - y, size, above }
    win.setBounds({ x, y, width, height })
    if (localPlatform() !== 'darwin') {
      // Linux does not forward mouse moves from an ignored window. Use a native
      // region so clicks in the empty corners always reach the application below.
      const regions: Electron.Rectangle[] = [{ x: layout.left, y: layout.top, width: size, height: size }]
      if (panelHeight) regions.push({ x: 0, y: above ? 0 : size, width, height: panelHeight })
      win.setShape(regions)
    }
    sendState(win)
  }
  const destroy = () => {
    for (const reply of replies.values()) reply(false)
    win?.destroy()
  }
  const sync = () => {
    if (!getHost()) { destroy(); return }
    if (!configService.getAppearance().janusDesktop) {
      if (win) { destroy(); showHost() }
      return
    }
    if (win) { place(); return }
    panel = 'closed'
    const surface = new BrowserWindow({
      title: 'Janus', width: 96, height: 96, transparent: true, frame: false,
      hasShadow: false, thickFrame: false, roundedCorners: false, backgroundMaterial: 'none',
      backgroundColor: '#00000000', show: false, skipTaskbar: true, alwaysOnTop: true,
      resizable: false, maximizable: false, minimizable: false, fullscreenable: false, acceptFirstMouse: true,
      webPreferences: { sandbox: true, zoomMode: 'isolated', preload: join(__dirname, '../../preload/index.cjs') },
    })
    win = surface
    surface.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    surface.once('closed', () => { if (win === surface) win = null })
    surface.once('ready-to-show', () => { if (win === surface) surface.showInactive() })
    place()
    void loadRendererWindow(surface, url => url.searchParams.set('janusPet', '1'), { janusPet: '1' })
      .catch(error => { if (!surface.isDestroyed()) surface.destroy(); console.error('[janus-pet] renderer load failed', error) })
  }

  onAppearanceChange(sync)
  subscribePetRequests(() => {
    const keys = new Set(pendingPetRequests().map(item => item.key))
    for (const key of deferred) if (!keys.has(key)) deferred.delete(key)
    notify()
  })
  screen.on('display-metrics-changed', place)
  screen.on('display-removed', place)
  const owned = (sender: Electron.WebContents) => sender === win?.webContents || sender === getHost()?.webContents
  ipcMain.handle(PET.state, event => owned(event.sender) ? state() : { layout, requests: [], deferred: [] })
  ipcMain.on(PET.defer, (event, key) => {
    if (owned(event.sender) && pendingPetRequests().some(request => request.key === key)) { deferred.add(key); notify() }
  })
  ipcMain.on(PET.panel, (event, value: PetPanel) => {
    if (event.sender !== win?.webContents || !['input', 'request', 'closed'].includes(value) || value === panel) return
    panel = value
    win.setIgnoreMouseEvents(false)
    place()
  })
  ipcMain.on(PET.hit, (event, interactive) => {
    if (localPlatform() === 'darwin' && win && event.sender === win.webContents) win.setIgnoreMouseEvents(!interactive, { forward: true })
  })
  ipcMain.on(PET.move, (event, x, y, save) => {
    if (!win || event.sender !== win.webContents || !Number.isFinite(x) || !Number.isFinite(y)) return
    anchor = { x: Math.round(x), y: Math.round(y) }
    place()
    if (save) void configService.update({ janusDesktopPosition: anchor }).catch(error => console.warn('[janus-pet] position', error))
  })
  ipcMain.handle(PET.menu, (event, labels) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || !owned(event.sender) || typeof labels?.place !== 'string' || typeof labels.pending !== 'string') return null
    return new Promise(resolve => {
      const items: Electron.MenuItemConstructorOptions[] = []
      if (pendingPetRequests().length) items.push({ label: labels.pending, click: () => resolve('pending') })
      items.push({ label: labels.place, click: () => resolve('place') })
      Menu.buildFromTemplate(items).popup({ window: owner, callback: () => setImmediate(() => resolve(null)) })
    })
  })
  ipcMain.on(PET.ack, (event, id, ok) => {
    if (event.sender === getHost()?.webContents) replies.get(id)?.(ok === true)
  })
  ipcMain.handle(PET.act, async (event, action: PetAction) => {
    const host = getHost()
    if (!host || !owned(event.sender) || !action) return false
    let command: PetCommand
    if (action.type === 'ask' && typeof action.text === 'string' && action.text.trim()) command = { type: 'ask', text: action.text.trim() }
    else if (action.type === 'reveal') {
      const request = pendingPetRequests().find(item => item.key === action.key)
      if (!request) return false
      command = { type: 'reveal', request }
    } else return false
    showHost()
    const id = ++sequence
    return new Promise<boolean>(resolve => {
      const done = (ok: boolean) => { clearTimeout(timer); replies.delete(id); resolve(ok) }
      const timer = setTimeout(() => done(false), 4000)
      replies.set(id, done)
      host.webContents.send(PET.command, id, command)
    })
  })
  return { sync, destroy }
}
