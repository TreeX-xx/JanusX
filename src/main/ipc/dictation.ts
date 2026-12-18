import { app, ipcMain, systemPreferences, type BrowserWindow, type WebContents } from 'electron'
import { spawnProcess } from '../platform/process-host'
import { localSystem } from '../platform/runtime-context'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DICTATION, type DictationCommand, type DictationUpdate } from '../../shared/ipc/dictation'

// weave:workbench-conversation-dictation
export function registerDictation(getMainWindow: () => BrowserWindow | null) {
  const { platform, architecture } = localSystem()
  if (platform !== 'darwin') return
  let current: { id: string; sender: WebContents; stop: () => void; cancel: () => void } | undefined
  app.on('before-quit', () => current?.cancel())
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
    if (current) return send('error', 'busy')
    if (!getMainWindow()?.isFocused() || !['zh-CN', 'en-US'].includes(command.locale)) return send('error', 'unavailable')
    let child: ReturnType<typeof spawnProcess> | undefined
    let stopping = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      if (current !== session) return
      current = undefined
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
    void systemPreferences.askForMediaAccess('microphone').then(allowed => {
      if (current !== session) return
      if (!allowed) return error('microphone')
      const executable = app.isPackaged ? join(process.resourcesPath, 'janus-dictation')
        : join(app.getAppPath(), '.cache', 'native', architecture, 'janus-dictation')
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
    }).catch(() => error('microphone'))
  })
}
