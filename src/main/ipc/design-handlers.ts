import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent, type Rectangle } from 'electron'
import { constants } from 'node:fs'
import { copyFile, mkdir, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { DESIGN_CHANNELS as channels, type DesignScope } from '../../shared/ipc/design'
import { findFigmaDesignLink, type FigmaCapabilityContext } from '../../shared/codex-figma'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { designWorktree } from '../design/project'
import { designSource, requirePreviewDependencies } from '../design/preview'
import { previewSources } from '../design/preview-sources'
import { pageChange } from '../../shared/design/panel'
import { editDesignPages, listDesigns, saveDesign, relinkDesign, removeDesign } from '../design/library'
import { reservePreview, connectDocument, connectPreview, closePreview, previewUrl } from '../design/services'
export { stopDesignPreviews } from '../design/services'
import { designFileExtensions, isHtmlDesign, isProjectPage } from '../../shared/design/targets'
import { designPageServices, resolveDesignPage } from '../design/pages'
import { designFrame, inspectDocument } from '../design/document-frame'
import { openDesignHtml } from '../design/html'
import { configureDesignPackage, designAvailable, designCall } from '../design/plugin'
import type { PluginService } from '../plugins/service'
import type { DesignEntry, RevisionAction } from '../../shared/ipc/design'
import { standaloneModule } from '../design/standalone-modules'
import { isStandalone } from '../../shared/design/standalone'
import { blankComponent, designFiles, digest } from '../design/files'
import { studioAction } from '../../shared/design/studio'
import { DesignMedia, canvasFile, createCanvas, suggestedName } from '../design/studio'
import { history, watchDesign } from '../design/history'
import { z } from 'zod'
import { boardSettings } from '../design/commands'
import { renderRevisions } from '../design/render'
import { operate } from '../design/operations'
import { toViewBounds } from '../windows/view-bounds'

function inWorktree(root: string, path: string) {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

async function chooseDestination(window: BrowserWindow, root: string, filename: string, extension: string) {
  const result = await dialog.showSaveDialog(window, {
    defaultPath: join(root, filename), filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
  })
  if (result.canceled || !result.filePath) return null
  const path = join(await realpath(dirname(result.filePath)), basename(result.filePath))
  if (!inWorktree(root, path) || extname(path).toLowerCase() !== '.' + extension) {
    throw new Error('Choose a .' + extension + ' file in this worktree.')
  }
  return path
}

export function registerDesignHandlers(main: () => BrowserWindow | null, workspaceRoot: ResolveWorkspaceRoot, service: PluginService) {
  configureDesignPackage(service)
  ipcMain.handle(channels.figmaContext, async (event, workspaceId: unknown, scopePath: unknown, text: unknown, read: unknown): Promise<FigmaCapabilityContext> => {
    const window = main()
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Figma requires the main application window.')
    if (typeof workspaceId !== 'string' || typeof text !== 'string' || text.length > 100_000
      || (scopePath !== undefined && typeof scopePath !== 'string') || typeof read !== 'boolean') throw new Error('Invalid Figma context request.')
    const url = findFigmaDesignLink(text) ?? findFigmaDesignLink(await service.figmaProjectLink(workspaceId, scopePath).catch(() => undefined) ?? '')
    if (!url) return { issue: 'missing-link' }
    if (!read) return { url }
    if (!service.officialNative('official.figma', workspaceId)) return { url, issue: 'unavailable' }
    try {
      const result = await service.nativeCall('official.figma', 'design.read', { url }, workspaceId)
      if (result && typeof result === 'object' && !Array.isArray(result)) {
        if (typeof result.outline === 'string' && result.outline) return { url, outline: result.outline.slice(0, 8000) }
        if (typeof result.error === 'string') return { url, issue: result.error }
      }
    } catch { /* The caller may still have its own authorized Figma tool. */ }
    return { url, issue: 'unavailable' }
  })
  function authorize(event: IpcMainInvokeEvent) {
    const window = main()
    if (!designAvailable() || !window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Design requires the main application window.')
    return window
  }
  const defaultParent = () => join(app.getPath('documents'), 'JanusX', 'Designs')
  const chosenParents = new Set<string>()
  ipcMain.handle(channels.independentList, event => { authorize(event); return designCall('library.list', {}) })
  ipcMain.handle(channels.independentParent, async (event, choose: boolean) => {
    const window = authorize(event)
    if (!choose) return defaultParent()
    const selection = await dialog.showOpenDialog(window, { properties: ['openDirectory','createDirectory'] })
    if (selection.canceled || !selection.filePaths[0]) return null
    const folder = await realpath(selection.filePaths[0])
    chosenParents.add(folder)
    return folder
  })
  ipcMain.handle(channels.independentCreate, async (event, name: string, parent: string) => {
    authorize(event)
    if (parent === defaultParent()) await mkdir(parent, { recursive: true })
    else if (!chosenParents.has(parent)) throw new Error('Choose a destination folder')
    return designCall('library.create', { parent, name })
  })
  ipcMain.handle(channels.independentFolder, async (event, original?: string) => {
    const window = authorize(event)
    const chosen = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
    return chosen.canceled || !chosen.filePaths[0] ? null : designCall('library.register', { folder: chosen.filePaths[0], original: original ?? null })
  })
  ipcMain.handle(channels.independentFile, (event, source: string) => { authorize(event); return designCall('library.file', { source }) })
  const worktree = (scope: DesignScope) => designWorktree(workspaceRoot, scope)
  ipcMain.handle(channels.pick, async (event, scope: DesignScope) => {
    const window = authorize(event)
    const root = await worktree(scope)
    const result = await dialog.showOpenDialog(window, { defaultPath: root, properties: ['openFile'], filters: [{ name: 'Design', extensions: designFileExtensions }] })
    if (result.canceled || !result.filePaths[0]) return null
    const original = await realpath(result.filePaths[0])
    if (!isHtmlDesign(original)) requirePreviewDependencies(root, original)
    if (inWorktree(root, original)) return designSource(root, relative(root, original))
    const extension = extname(original).slice(1).toLowerCase()
    if (!designFileExtensions.includes(extension) || !(await stat(original)).isFile()) throw new Error('Choose a React, Vue or HTML file.')
    const target = await chooseDestination(window, root, basename(original), extension)
    if (!target) return null
    await copyFile(original, target, constants.COPYFILE_EXCL)
    return designSource(root, relative(root, target))
  })
  ipcMain.handle(channels.create, async (event, scope: DesignScope, title: string) => {
    const window = authorize(event)
    const root = await worktree(scope)
    const name = typeof title === 'string' && title.trim()
    if (!name || name.length > 100) throw new Error('Enter a design name of up to 100 characters.')
    requirePreviewDependencies(root)
    // The filename is only a suggestion. The chosen destination is validated separately.
    const stem = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').replace(/[. ]+$/, '') || 'Design'
    const path = await chooseDestination(window, root, stem + '.tsx', 'tsx')
    if (!path) return null
    const component = blankComponent(name)
    await writeFile(path, component, { flag: 'wx' })
    return designSource(root, relative(root, path))
  })
  ipcMain.handle(channels.sources, async (event, scope: DesignScope) => {
    authorize(event)
    return previewSources(await worktree(scope))
  })
  ipcMain.handle(channels.list, async (event, scope: DesignScope) => {
    authorize(event)
    return listDesigns(await worktree(scope))
  })
  ipcMain.handle(channels.save, async (event, scope: DesignScope, source: string, title: string) => {
    authorize(event)
    return saveDesign(await worktree(scope), source, title)
  })
  ipcMain.handle(channels.pages, async (event, scope: DesignScope, source: string, input: unknown) => {
    authorize(event)
    const change = pageChange.parse(input)
    if (isStandalone(source)) return designCall('library.pages', { source, ...change })
    return editDesignPages(await worktree(scope), source, change, () => designAvailable() && !event.sender.isDestroyed())
  })
  ipcMain.handle(channels.relink, async (event, scope: DesignScope, source: string) => {
    const window = authorize(event)
    const root = await worktree(scope)
    const result = await dialog.showOpenDialog(window, { defaultPath: root, properties: ['openFile'], filters: [{ name: 'Design', extensions: designFileExtensions }] })
    if (result.canceled || !result.filePaths[0]) return null
    const replacement = await designSource(root, relative(root, result.filePaths[0]))
    return relinkDesign(root, source, replacement)
  })
  ipcMain.handle(channels.remove, async (event, scope: DesignScope, source: string) => {
    authorize(event)
    if (isStandalone(source)) return designCall('library.remove', { source })
    return removeDesign(await worktree(scope), source)
  })
  ipcMain.handle(channels.reveal, async (event, scope: DesignScope, source: string) => {
    authorize(event)
    if (isStandalone(source)) { shell.showItemInFolder((await designCall<DesignEntry & { folder: string }>('library.resolve', { source })).folder); return }
    const root = await worktree(scope)
    shell.showItemInFolder(join(root, await designSource(root, source)))
  })
  ipcMain.handle(channels.services, async (event, scope: DesignScope) => {
    authorize(event)
    return designPageServices(scope.workspaceId, await worktree(scope))
  })
  ipcMain.handle(channels.location, (event, lease: string) => {
    authorize(event)
    return designFrame(event.sender, lease)?.url ?? null
  })
  ipcMain.handle(channels.inspect, (event, lease: string) => {
    authorize(event)
    return inspectDocument(event.sender, lease)
  })
  const localFiles = new Map<string,{root:string;source:string}>()
  ipcMain.handle(channels.studio, async (event, scope:DesignScope, input:unknown) => {
    const window = authorize(event)
    const action = studioAction.parse(input)
    const base = scope.worktree ? await worktree(scope) : ''
    const media = new DesignMedia(join(app.getPath('userData'),'design-media',digest(JSON.stringify([scope.workspaceId,base]))))
    switch (action.type) {
      case 'list': return media.list()
      case 'import': return media.store(action)
      case 'favorite': return media.change(action)
      case 'link': {
        const entries = isStandalone(action.source) ? await designCall<DesignEntry[]>('library.list',{}) : base && await listDesigns(base)
        if (!entries || !entries.some(item=>item.source===action.source)) throw new Error('Design unavailable.')
        return media.change(action)
      }
      case 'photo': return media.full(action.id)
      case 'reference': return media.reference(action.id)
      case 'create': {
        if (action.parent) {
          if (action.parent===defaultParent()) await mkdir(action.parent,{recursive:true})
          else if (!chosenParents.has(action.parent)) throw new Error('Choose a destination folder')
          return createCanvas(base,undefined,action,media)
        }
        if (!base) throw new Error('Choose a worktree.')
        requirePreviewDependencies(base)
        const folder = action.folder ?? ''
        if (!inWorktree(base,join(base,folder))) throw new Error('Choose a folder in the worktree.')
        const file = await chooseDestination(window,base,join(folder,suggestedName(action.name)),'tsx')
        return file ? createCanvas(base,file,action,media) : null
      }
      case 'read': case 'edit': {
        const doc = localFiles.get(action.lease)
        if (!doc || (!isStandalone(doc.source) && doc.root!==base)) throw new Error('Design changed.')
        return canvasFile(doc.root,doc.source,action,media,()=>localFiles.get(action.lease)===doc &&
          designAvailable() && !event.sender.isDestroyed() && !!previewUrl(action.lease))
      }
    }
  })
  ipcMain.handle(channels.revisions, async (event, scope: DesignScope, source:string, lease:string, change?:RevisionAction) => {
    authorize(event)
    const doc = localFiles.get(lease)
    const frame = designFrame(event.sender,lease)
    if (!doc || doc.source !== source || !frame) throw new Error('Design changed.')
    const root = isStandalone(source) ? doc.root : await worktree(scope)
    if (doc.root !== root) throw new Error('Design changed.')
    const design = await designFiles(root,source)
    const active = () => localFiles.get(lease) === doc && designAvailable() && !event.sender.isDestroyed() && designFrame(event.sender,lease) === frame
    if (change && 'save' in change) await history(root,design,{action:'checkpoint',source,name:change.save.trim() || 'Auto'},active,{thumbnail:change.save.trim() ? change.thumbnail : undefined})
    if (change && 'restore' in change) {
      await history(root,design,{action:'restore',source,revision:change.restore,expected:change.expected},active)
    }
    let visual
    if (change && 'preview' in change) {
      const { preview, ...options } = change
      const ids = z.array(z.string().uuid()).min(1).max(2).parse(preview)
      const settings = boardSettings.parse(options)
      const result = await renderRevisions(root, scope.workspaceId, design, ids, settings, active)
      visual = { images: result.images.map(bytes => 'data:image/png;base64,' + bytes.toString('base64')), changedRatio: result.changedRatio }
    }
    const saved = await history(root,design,{action:'history',source},active,{includeThumbnails:true})
    if (!('boards' in saved) || !saved.boards) throw new Error('Boards unavailable.')
    let viewport
    if (change && 'board' in change) {
      const board = saved.boards.find(item => item.name === change.board)
      if (!board || !active()) throw new Error('Board unavailable.')
      await operate(frame,{action:'apply',settings:board.settings,source},root)
      viewport = board.settings.viewport
    }
    return { ...saved, visual, boards:saved.boards.map(item => item.name), viewport }
  })
  ipcMain.handle(channels.open, async (event, scope: DesignScope, source: string, lease: string, terminalId?: string) => {
    authorize(event)
    reservePreview(lease)
    try {
      const changed = () => { if (!event.sender.isDestroyed()) event.sender.send(channels.changed, lease) }
      if (isStandalone(source)) {
        const entry = await designCall<DesignEntry & { folder: string }>('library.resolve', { source })
        const resource = await openDesignHtml(event.sender.id, entry.folder, 'index.html', changed, standaloneModule)
        const url = connectDocument(lease, resource.url, resource.dispose, resource.prefix)
        const base = scope.worktree ? await worktree(scope).catch(() => '') : ''
        const root = base && inWorktree(base,entry.folder) ? base : entry.folder
        if (previewUrl(lease)) localFiles.set(lease,{root,source})
        void watchDesign(root,source,lease,() => !!previewUrl(lease), terminalId).catch(() => {})
        return url
      }
      const root = await worktree(scope)
      const observe = (url: string) => {
        localFiles.set(lease,{root,source})
        void watchDesign(root,source,lease,() => !!previewUrl(lease), terminalId).catch(() => {})
        return url
      }
      if (isProjectPage(source)) {
        const url = await resolveDesignPage(scope.workspaceId, root, source)
        if (new URL(url).origin === new URL(event.sender.getURL()).origin) throw new Error('DESIGN_LOCAL_URL')
        return connectDocument(lease, url, () => {})
      }
      if (isHtmlDesign(source)) {
        const file = await designSource(root, source)
        const resource = await openDesignHtml(event.sender.id, root, file, changed)
        return observe(connectDocument(lease, resource.url, resource.dispose, resource.prefix))
      }
      return observe(await connectPreview(lease, scope.workspaceId, root, await designSource(root, source), app.getPath('temp'), id => {
        localFiles.delete(id)
        if (!event.sender.isDestroyed()) event.sender.send(channels.stopped, id)
      }))
    } catch (error) { closePreview(lease); throw error }
  })
  ipcMain.handle(channels.thumbnail, async (event, lease: string, region: Rectangle) => {
    const window = authorize(event)
    const url = previewUrl(lease)
    if (!url || !region || ![region.x, region.y, region.width, region.height].every(Number.isFinite)) return null
    const frame = designFrame(event.sender, lease)
    if (!frame) return null
    const clip = toViewBounds(region, event.sender.getZoomFactor())
    const { width, height } = window.getContentBounds()
    if (clip.x < 0 || clip.y < 0 || clip.width < 1 || clip.height < 1 || clip.x + clip.width > width || clip.y + clip.height > height) return null
    const image = await event.sender.capturePage(clip, { stayHidden: true, stayAwake: false })
    if (image.isEmpty() || previewUrl(lease) !== url || frame !== designFrame(event.sender, lease)) return null
    const small = image.resize({ width: Math.min(320, image.getSize().width), quality: 'good' })
    return 'data:image/jpeg;base64,' + small.toJPEG(82).toString('base64')
  })
  ipcMain.handle(channels.close, (event, lease: string) => {
    authorize(event)
    localFiles.delete(lease)
    closePreview(lease)
  })
}
