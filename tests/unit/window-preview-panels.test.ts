// weave:workbench-browser
import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { BrowserWindow, ipcMain } from 'electron'
import { WINDOW_PREVIEW } from '../../src/shared/ipc/window-preview'
import { codexLive } from '../../src/main/computer/codex-preview'
import { registerPreviewPanels } from '../../src/main/windows/window-preview'

vi.mock('../../src/main/windows/renderer-loader', () => ({ loadRendererWindow: async () => {} }))
vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    ipcMain: new EventEmitter(),
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }) },
    BrowserWindow: class extends EventEmitter {
      webContents = { mainFrame: {}, id: 123, send: vi.fn() }
      constructor(public options: object) { super(); children.push(this) }
      destroy() { this.emit('closed') }
      getBounds() { return this.options }
      setBounds = vi.fn()
      setFocusable = vi.fn()
    },
  }
})
const children: EventEmitter[] = []

it('opens a small inactive native panel from tool results and preserves a manual choice', async () => {
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: {}, isDestroyed: () => false, send: vi.fn(), getZoomFactor: () => 1,
  })
  const host = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, isVisible: () => true, isMinimized: () => false,
    getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 800 }),
  })
  const owner = 'terminal:split'
  const source = { id: 321, pid: 42, display: 1, title: 'Wikipedia', app: 'Microsoft Edge' }
  const list = vi.fn(async () => [source])
  const release = vi.fn()
  const find = registerPreviewPanels(() => host as unknown as BrowserWindow, release, list)
  const event = { sender: contents, senderFrame: contents.mainFrame }
  const layout = () => ipcMain.emit(WINDOW_PREVIEW.layout, event, [{ owner, x: 400, y: 0, width: 600, height: 800 }])
  const observe = (text: string) => codexLive!.observe('split', 'work', {
    type: 'mcpToolCall', server: 'cua_repl', tool: 'js', status: 'completed', result: { content: [{ type: 'text', text }] },
  })
  try {
    observe('Inventory')
    expect(contents.send).toHaveBeenCalledWith(WINDOW_PREVIEW.owners, [owner])
    layout()
    const child = children[0] as BrowserWindow
    expect(child).toMatchObject({ options: { focusable: false, x: 736, y: 12, width: 252 } })
    const sender = child.webContents
    const action = (value: unknown) => ipcMain.emit(WINDOW_PREVIEW.action, { sender, senderFrame: sender.mainFrame }, value)
    expect(find(sender)?.state.waiting).toBe('target')
    observe('Window: "Wikipedia", App: Microsoft Edge.')
    await vi.waitFor(() => expect(find(sender)?.state.source).toEqual(source))
    action('close')
    observe('Window: "Wikipedia", App: Microsoft Edge.')
    expect(list).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledWith(123)
    ipcMain.emit(WINDOW_PREVIEW.open, event, owner)
    layout()
    const manual = (children[1] as BrowserWindow).webContents
    codexLive!.end('split')
    observe('Inventory')
    expect(find(manual)?.state.waiting).toBeUndefined()
    codexLive!.end('split')
    expect(find(manual)?.owner).toBe(owner)
  } finally {
    contents.emit('destroyed')
    ipcMain.removeAllListeners()
  }
})
