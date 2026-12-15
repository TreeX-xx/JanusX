// Note: .agents/notes/workbench/browser/requirements/element-picker-ai-edit.md
import {
  app,
  ipcMain,
  type BrowserWindow,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { BrowserSurfaceManager } from '../browser/surface-manager'
import { pickPageElement, validPickerId } from '../browser/element-picker'
import type { ConversationReference } from '../../shared/conversation-context'
import {
  EMPTY_PICKER_TARGETS,
  PICKER_CHANNELS,
  type ElementPickerAPI,
  type PickerTargets,
  type PickResult,
} from '../../shared/element-picker'

type SenderEvent = IpcMainEvent | IpcMainInvokeEvent

function pageAddress(raw: string) {
  try {
    const url = new URL(raw)
    if (url.protocol === 'data:') return 'data: document'
    url.username = ''
    url.password = ''
    return url.href.slice(0, 2000)
  } catch {
    return raw.slice(0, 2000)
  }
}

export function registerElementPickerHandlers(
  main: () => BrowserWindow | null,
  editors: () => BrowserWindow[],
  surfaces: BrowserSurfaceManager,
) {
  let targets = EMPTY_PICKER_TARGETS
  let publisher: WebContents | undefined
  const subscribers = new Set<WebContents>()
  const requests = new Map<WebContents, { id: string; controller: AbortController }>()
  const acknowledgements = new Map<string, (accepted: boolean) => void>()
  const knownWindow = (event: SenderEvent) =>
    event.senderFrame === event.sender.mainFrame &&
    (editors().some((win) => !win.isDestroyed() && win.webContents === event.sender) ||
      surfaces.isBrowserShell(event.sender))
  const fromMain = (event: SenderEvent) =>
    main()?.webContents === event.sender && event.senderFrame === event.sender.mainFrame
  const state = () => (publisher && publisher === main()?.webContents ? targets : EMPTY_PICKER_TARGETS)
  ipcMain.handle(PICKER_CHANNELS.targets, (event) => {
    if (!knownWindow(event)) throw new Error('Unknown picker window')
    if (!subscribers.has(event.sender)) {
      const owner = event.sender
      subscribers.add(owner)
      owner.once('destroyed', () => {
        subscribers.delete(owner)
        requests.get(owner)?.controller.abort()
      })
    }
    return state()
  })
  ipcMain.on(PICKER_CHANNELS.publish, (event, next: PickerTargets) => {
    if (!fromMain(event)) return
    publisher = event.sender
    targets = next
    for (const owner of subscribers) if (!owner.isDestroyed()) owner.send(PICKER_CHANNELS.changed, next)
  })
  ipcMain.on(PICKER_CHANNELS.cancel, (event, id: string) => {
    const active = requests.get(event.sender)
    if (knownWindow(event) && active?.id === id) active.controller.abort()
  })
  ipcMain.on(PICKER_CHANNELS.acknowledge, (event, id: string, accepted: boolean) => {
    if (fromMain(event)) acknowledgements.get(id)?.(accepted === true)
  })
  ipcMain.handle(
    PICKER_CHANNELS.pick,
    async (event, request: Parameters<ElementPickerAPI['pick']>[0]): Promise<PickResult> => {
      if (!knownWindow(event) || !validPickerId(request?.id)) throw new Error('Invalid picker request')
      const { id, source, target } = request
      const targetAvailable = () => state().items.some((item) => item.id === target)
      if (!targetAvailable()) throw new Error('Target conversation closed')
      const owner = event.sender
      let contents = owner
      let path: string
      let available = () => !owner.isDestroyed()
      if (source.kind === 'browser') {
        const tab = surfaces
          .automationTabs()
          .find((item) => item.surfaceId === source.surfaceId && item.tabId === source.tabId && item.visible)
        const surface = surfaces.getState(source.surfaceId)
        const host =
          surface?.carrier === 'window' ? surfaces.getStandaloneWebContents(source.surfaceId) : main()?.webContents
        if (!tab || host !== owner || surface?.agentControlled) throw new Error('Browser tab unavailable')
        contents = tab.contents
        path = pageAddress(contents.getURL())
        available = () =>
          surfaces.automationTabs().some((item) => item.contents === contents && item.visible) &&
          !surfaces.getState(source.surfaceId)?.agentControlled
      } else if (source.kind === 'preview' && editors().some((win) => win.webContents === owner)) {
        path = source.documentPath?.slice(0, 4096) || 'HTML preview'
      } else throw new Error('Unknown preview')
      if (requests.has(owner)) throw new Error('A selection is already active')
      const controller = new AbortController()
      requests.set(owner, { id, controller })
      const cancel = () => controller.abort()
      owner.once('destroyed', cancel)
      const offState =
        source.kind === 'browser'
          ? surfaces.onStateChanged((surfaceId, surface) => {
              if (
                surfaceId === source.surfaceId &&
                (surface.destroyed || surface.activeTabId !== source.tabId || surface.agentControlled || !available())
              )
                cancel()
            })
          : undefined
      let directory: string | undefined
      let sentToDraft = false
      try {
        const result = await pickPageElement(contents, source, controller.signal)
        if (!result || controller.signal.aborted || !available()) return { status: 'cancelled' }
        if (!targetAvailable()) throw new Error('Target conversation closed')
        const { element, image } = result
        directory = join(app.getPath('userData'), 'conversation-attachments', randomUUID())
        await mkdir(directory, { recursive: true, mode: 0o700 })
        let screenshotPath: string | undefined
        if (image && !image.isEmpty()) {
          const bytes = (image.getSize().width > 1000 ? image.resize({ width: 1000 }) : image).toJPEG(84)
          if (bytes.length && bytes.length <= 2 * 1024 * 1024) {
            screenshotPath = join(directory, 'element.jpg')
            await writeFile(screenshotPath, bytes, { flag: 'wx', mode: 0o600 })
          }
        }
        if (controller.signal.aborted || !available()) return { status: 'cancelled' }
        const quote = JSON.stringify(
          {
            source: source.kind,
            page: path,
            selector: element.selector,
            text: element.text,
            ancestors: element.ancestors,
            html: element.html,
            computedStyle: element.styles,
            bounds: element.box,
            screenshot: screenshotPath ?? 'unavailable',
          },
          null,
          1,
        )
        // Size-limited transports can omit the inline excerpt and still read the entire selection.
        const metadataPath = join(directory, 'element.json')
        await writeFile(metadataPath, quote, { flag: 'wx', mode: 0o600 })
        const reference: ConversationReference = {
          id: randomUUID(),
          kind: 'element',
          path: metadataPath,
          screenshotPath,
          name: (element.tag + (element.text ? ' · ' + element.text : '')).slice(0, 64),
          quote,
        }
        if (controller.signal.aborted || !available()) return { status: 'cancelled' }
        const receiver = main()?.webContents
        if (!receiver || receiver.isDestroyed() || !targetAvailable()) throw new Error('Target conversation closed')
        const delivered = await new Promise<boolean | undefined>((resolve) => {
          // A missing acknowledgement can still mean the draft received the reference.
          const timer = setTimeout(() => resolve(undefined), 5000)
          acknowledgements.set(id, (accepted) => {
            clearTimeout(timer)
            resolve(accepted)
          })
          receiver.send(PICKER_CHANNELS.delivery, { id, target, reference })
          sentToDraft = true
        })
        if (delivered === false) sentToDraft = false
        if (!delivered) throw new Error('The target draft could not accept the element')
        return { status: 'picked', element }
      } finally {
        requests.delete(owner)
        acknowledgements.delete(id)
        owner.removeListener('destroyed', cancel)
        offState?.()
        if (directory && !sentToDraft) await rm(directory, { recursive: true, force: true }).catch(() => {})
      }
    },
  )
}
