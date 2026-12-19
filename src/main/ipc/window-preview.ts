// weave:workbench-browser-control
import { app, ipcMain, type BrowserWindow, type WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { spawnProcess } from '../platform/process-host'
import { registerPreviewPanels } from '../windows/window-preview'
import { localSystem } from '../platform/runtime-context'
import { WINDOW_PREVIEW, type WindowPreviewAPI, type PreviewError, type PreviewSource } from '../../shared/ipc/window-preview'

type Reply = Awaited<ReturnType<WindowPreviewAPI['frame']>> | PreviewSource[]

export function registerWindowPreview(getWindow: () => BrowserWindow | null) {
  const { platform, architecture } = localSystem()
  if (platform !== 'darwin' || Number(process.getSystemVersion().split('.')[0]) < 14) return
  const executable = app.isPackaged ? join(process.resourcesPath, 'janus-window-preview')
    : join(app.getAppPath(), '.cache', 'native', architecture, 'janus-window-preview')
  let reader: ReturnType<typeof start> | undefined
  const find = registerPreviewPanels(getWindow, id => reader?.release(id), async () => {
    const host = getWindow()
    if (!host || host.isDestroyed()) return 'unavailable'
    const key = 'codex-' + randomUUID()
    const connection = getReader(host.webContents)
    const result = await connection.next(key, 'list')
    connection.stop(key)
    return typeof result === 'string' || Array.isArray(result) ? result : 'unavailable'
  })
  function trusted(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
    return event.senderFrame === event.sender.mainFrame && find(event.sender)
  }

  ipcMain.handle(WINDOW_PREVIEW.list, async (event, request: boolean) => {
    const panel = trusted(event)
    if (!panel || panel.state.source) return 'unavailable'
    const key = event.sender.id + '-' + randomUUID()
    const result = await getReader(getWindow()!.webContents).next(key, request === true ? 'request' : 'list')
    reader?.stop(key)
    return result
  })

  function getReader(sender: WebContents) {
    if (reader && reader.sender !== sender) reader.abort()
    return reader ??= start(sender)
  }

  // A single native reader serializes capture across all displays. Late replies belong
  // only to their original session, including during tab moves and React remounts.
  function start(sender: WebContents) {
    const child = spawnProcess(executable, [], { stdio: ['pipe', 'pipe', 'ignore'] })
    const sessions = new Map<string, {
      command: string; timeout: ReturnType<typeof setTimeout>; pending?: (frame: Reply) => void
    }>()
    let idle: ReturnType<typeof setTimeout> | undefined
    function navigation(_event: Electron.Event, _url: string, inPlace: boolean, main: boolean) {
      if (main && !inPlace) abort()
    }
    function abort() {
      if (reader?.abort !== abort) return
      clearTimeout(idle)
      reader = undefined
      sender.off('destroyed', abort)
      sender.off('render-process-gone', abort)
      sender.off('did-start-navigation', navigation)
      for (const entry of sessions.values()) {
        clearTimeout(entry.timeout)
        entry.pending?.('unavailable')
      }
      sessions.clear()
      child.stdin!.destroy()
      child.kill('SIGKILL')
    }
    function stop(session: string, reason: PreviewError = 'unavailable') {
      const entry = sessions.get(session)
      if (!entry) return
      clearTimeout(entry.timeout)
      sessions.delete(session)
      entry.pending?.(reason)
      if (!sessions.size) idle = setTimeout(abort, 1000)
    }
    sender.once('destroyed', abort)
    sender.once('render-process-gone', abort)
    sender.on('did-start-navigation', navigation)
    child.once('error', abort)
    child.once('close', abort)
    child.stdin!.on('error', abort)
    createInterface({ input: child.stdout! }).on('line', line => {
      const index = line.indexOf(' ')
      const key = line.slice(0, index)
      const entry = sessions.get(key)
      if (!entry?.pending) return
      const data = line.slice(index + 1)
      if (data === 'permission' || data === 'gone') return stop(key, data)
      if (entry.command === 'list' || entry.command === 'request') {
        try {
          const items = JSON.parse(data)
          if (!Array.isArray(items)) return stop(key)
          entry.pending(items)
        } catch { return stop(key) }
      } else {
        if (!data.startsWith('/9j/')) return stop(key)
        entry.pending({ jpeg: data })
      }
      entry.pending = undefined
    })

    function next(session: string, command: string): Promise<Reply> {
      const previous = sessions.get(session)
      if (previous && previous.command !== command) return Promise.resolve('unavailable')
      const capturing = (value: string) => value !== 'list' && value !== 'request'
      if (previous?.pending || (!previous && capturing(command)
        && [...sessions.values()].filter(entry => capturing(entry.command)).length >= 4)) return Promise.resolve('busy')
      clearTimeout(idle)
      clearTimeout(previous?.timeout)
      return new Promise(resolve => {
        const timeout = setTimeout(() => {
          if (sessions.get(session)?.pending) abort()
          else stop(session)
        }, command === 'request' ? 60000 : 10000)
        sessions.set(session, { command, timeout, pending: resolve })
        child.stdin!.write(session + ' ' + command + '\n')
      })
    }
    function release(id: number) {
      for (const key of sessions.keys()) if (key.startsWith(id + '-')) stop(key)
    }
    return { sender, next, stop, abort, release }
  }

  ipcMain.handle(WINDOW_PREVIEW.frame, (event, session: string, id: number, pid: number) => {
    const panel = trusted(event)
    if (!panel || panel.state.paused || panel.state.source?.id !== id || panel.state.source?.pid !== pid
      || typeof session !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(session)
      || !Number.isSafeInteger(id) || id <= 0 || !Number.isSafeInteger(pid) || pid <= 0) return 'unavailable'
    return getReader(getWindow()!.webContents).next(event.sender.id + '-' + session, id + ' ' + pid)
  })
  ipcMain.on(WINDOW_PREVIEW.stop, (event, session: string) => {
    if (trusted(event)) reader?.stop(event.sender.id + '-' + session)
  })
  app.on('before-quit', () => reader?.abort())
}
