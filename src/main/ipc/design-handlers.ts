import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent, type Rectangle } from 'electron'
import { constants } from 'node:fs'
import { copyFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { DESIGN_CHANNELS as channels, type DesignScope } from '../../shared/ipc/design'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { listWorktrees } from '../git/worktrees'
import { designSource, requirePreviewDependencies } from '../design/preview'
import { listDesigns, saveDesign, relinkDesign, removeDesign } from '../design/library'
import { reservePreview, connectDocument, connectPreview, closePreview, previewUrl } from '../design/services'
export { stopDesignPreviews } from '../design/services'
import { designFileExtensions, isHtmlDesign, isProjectPage, localPageUrl, readManagedPage } from '../../shared/design/targets'
import { designPageServices, resolveDesignPage } from '../design/pages'
import { designFrame, inspectDocument } from '../design/document-frame'
import { openDesignHtml } from '../design/html'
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

export function registerDesignHandlers(main: () => BrowserWindow | null, workspaceRoot: ResolveWorkspaceRoot) {
  function authorize(event: IpcMainInvokeEvent) {
    const window = main()
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Design requires the main application window.')
    return window
  }
  async function worktree(scope: DesignScope) {
    const base = await workspaceRoot(scope.workspaceId)
    if (!base || parseRuntimeResource(base)) throw new Error('Choose a local workspace.')
    const root = await realpath(scope.worktree)
    if (root === await realpath(base)) return root
    const trees = await listWorktrees(scope.workspaceId, base)
    const paths = await Promise.all(trees.filter(tree => !tree.prunable).map(tree => realpath(tree.path).catch(() => '')))
    if (!paths.includes(root)) throw new Error('Worktree is no longer registered.')
    return root
  }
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
    const component = [
      'export default function Design() {', '  return (',
      '    <main style={{ minHeight: "100vh", padding: 32, background: "var(--shell-canvas, Canvas)", color: "var(--shell-text, CanvasText)" }}>',
      '      <h1>{' + JSON.stringify(name) + '}</h1>', '    </main>', '  )', '}', '',
    ].join('\n')
    await writeFile(path, component, { flag: 'wx' })
    return designSource(root, relative(root, path))
  })
  ipcMain.handle(channels.list, async (event, scope: DesignScope) => {
    authorize(event)
    return listDesigns(await worktree(scope))
  })
  ipcMain.handle(channels.save, async (event, scope: DesignScope, source: string, title: string) => {
    authorize(event)
    const root = await worktree(scope)
    const name = typeof title === 'string' && title.trim().slice(0, 160)
    if (!name) throw new Error('Enter a design name.')
    if (isProjectPage(source)) {
      if (!readManagedPage(source)) source = localPageUrl(source).href
      return saveDesign(root, source, name)
    }
    return saveDesign(root, await designSource(root, source), name)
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
    return removeDesign(await worktree(scope), source)
  })
  ipcMain.handle(channels.reveal, async (event, scope: DesignScope, source: string) => {
    authorize(event)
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
  ipcMain.handle(channels.open, async (event, scope: DesignScope, source: string, lease: string) => {
    authorize(event)
    reservePreview(lease)
    try {
      const root = await worktree(scope)
      if (isProjectPage(source)) {
        const url = await resolveDesignPage(scope.workspaceId, root, source)
        if (new URL(url).origin === new URL(event.sender.getURL()).origin) throw new Error('DESIGN_LOCAL_URL')
        return connectDocument(lease, url, () => {})
      }
      if (isHtmlDesign(source)) {
        const file = await designSource(root, source)
        const resource = await openDesignHtml(event.sender.id, root, file, () => {
          if (!event.sender.isDestroyed()) event.sender.send(channels.changed, lease)
        })
        return connectDocument(lease, resource.url, resource.dispose, resource.prefix)
      }
      return await connectPreview(lease, scope.workspaceId, root, await designSource(root, source), app.getPath('temp'), id => {
        if (!event.sender.isDestroyed()) event.sender.send(channels.stopped, id)
      })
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
    closePreview(lease)
  })
}
