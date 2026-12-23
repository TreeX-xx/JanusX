import { app, ipcMain, net, systemPreferences, type BrowserWindow, type WebContents } from 'electron'
import { readFile } from 'node:fs/promises'
import { runChecked, spawnProcess } from '../platform/process-host'
import { WindowsDictation } from '../dictation/windows'
import { localSystem } from '../platform/runtime-context'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DICTATION, type DictationCommand, type DictationComponentAction, type DictationUpdate } from '../../shared/ipc/dictation'

async function windowsAdapter() {
  const name = 'janus-dictation.exe'
  const appRoot = app.getAppPath()
  if (app.isPackaged) return readFile(join(appRoot, 'out/main', name))
  for (const folder of ['.cache/main', 'out/main', '']) {
    try { return await readFile(join(appRoot, folder, name)) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }
  throw Error('Missing Windows dictation adapter')
}

// weave:workbench-conversation-dictation
export function registerDictation(getMainWindow: () => BrowserWindow | null) {
  const { platform, architecture } = localSystem()
  const windows = platform === 'win32' && architecture === 'x64' ? new WindowsDictation({
    directory: join(app.getPath('userData'), 'janusx/components/windows-dictation'),
    adapter: windowsAdapter,
    fetch: (url, signal) => net.fetch(url, { signal, credentials: 'omit', cache: 'no-store' }),
    unpack: (args, signal) => runChecked(join(process.env.SystemRoot!, 'System32/tar.exe'), args, { signal, timeoutMs: 180_000 }),
  }) : undefined
  if (!windows && platform !== 'darwin') return
  let current: { id: string; sender: WebContents; stop: () => void; cancel: () => void } | undefined
  app.on('before-quit', () => { current?.cancel(); windows?.cancel() })
  if (windows) ipcMain.handle(DICTATION.component, async (event, action: DictationComponentAction) => {
    const { sender } = event
    if (sender !== getMainWindow()?.webContents || event.senderFrame !== sender.mainFrame) return 'failed'
    if (action !== 'status' && action !== 'cancel' && (!getMainWindow()?.isFocused() || current)) return 'busy'
    const cancel = () => windows.cancel()
    if (action === 'install' && !windows.busy) {
      sender.once('destroyed', cancel)
      sender.once('render-process-gone', cancel)
    }
    try {
      return await windows.manage(action, percent => {
        if (!sender.isDestroyed()) sender.send(DICTATION.progress, percent)
      })
    } finally {
      sender.off('destroyed', cancel)
      sender.off('render-process-gone', cancel)
    }
  })
  ipcMain.on(DICTATION.command, (event, command: DictationCommand) => {
    const { sender } = event
    if (sender !== getMainWindow()?.webContents || event.senderFrame !== sender.mainFrame ||
        typeof command?.id !== 'string' || !command.id || command.id.length > 80) return
    const { id, action } = command
    if (action !== 'start') {
      if (current?.sender === sender && current.id === id) {
        if (action === 'stop') current.stop()
        if (action === 'cancel') current.cancel()
      }
      return
    }
    const send = (state: DictationUpdate['state'], text: string) => {
      if (!sender.isDestroyed()) sender.send(DICTATION.update, { id, state, text })
    }
    if (current || windows?.busy) return send('error', 'busy')
    if (!getMainWindow()?.isFocused() || !['zh-CN', 'en-US'].includes(command.locale)) return send('error', 'unavailable')
    let child: ReturnType<typeof spawnProcess> | undefined
    let stopping = false
    const preparing = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      if (current !== session) return
      current = undefined
      preparing.abort()
      clearTimeout(timer)
      sender.off('destroyed', cancel)
      sender.off('render-process-gone', cancel)
      sender.off('did-start-navigation', navigation)
      child?.kill()
    }
    const navigation = (_event: Electron.Event, _url: string, inPlace: boolean, mainFrame: boolean) => {
      if (mainFrame && !inPlace) cancel()
    }
    const error = (reason: string) => {
      if (current !== session) return
      cancel()
      send('error', reason)
    }
    const stop = () => {
      if (!child || stopping) return
      stopping = true
      clearTimeout(timer)
      timer = setTimeout(() => error('recognition'), 15_000)
      child.stdin!.end()
    }
    const session = { id, sender, stop, cancel }
    current = session
    sender.once('destroyed', cancel)
    sender.once('render-process-gone', cancel)
    sender.on('did-start-navigation', navigation)
    const start = async () => {
      let executable: string
      if (windows) {
        const result = await windows.prepare(preparing.signal)
        if ('error' in result) return error(result.error)
        executable = result.executable
        if (systemPreferences.getMediaAccessStatus('microphone') === 'denied') return error('windowsMicrophone')
      } else {
        if (!await systemPreferences.askForMediaAccess('microphone')) return error('microphone')
        executable = app.isPackaged ? join(process.resourcesPath, 'janus-dictation')
          : join(app.getAppPath(), '.cache', 'native', architecture, 'janus-dictation')
      }
      if (current !== session) return
      if (!getMainWindow()?.isFocused()) return error('unavailable')
      child = spawnProcess(executable, [command.locale], { detached: false, stdio: 'pipe' })
      child.on('error', () => error('unavailable'))
      child.stdin!.on('error', () => error('recognition'))
      child.stderr!.resume()
      child.on('close', () => error('recognition'))
      timer = setTimeout(() => error('unavailable'), 20_000)
      createInterface({ input: child.stdout! }).on('line', line => {
        if (current !== session) return
        try {
          const { state, text } = JSON.parse(line)
          if (typeof text !== 'string') return error('recognition')
          if (state === 'recording') {
            clearTimeout(timer)
            timer = setTimeout(stop, 180_000)
          } else if (state === 'final' || state === 'error') cancel()
          else if (state !== 'preview') return error('recognition')
          send(state, text)
        } catch { error('recognition') }
      })
    }
    void start().catch(() => error(windows ? 'unavailable' : 'microphone'))
  })
}
