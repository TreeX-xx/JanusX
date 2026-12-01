import { app, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { DESIGN_CHANNELS as channels, type DesignEntry, type DesignScope } from '../../shared/ipc/design'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { workspaceStateStore } from '../storage/service'
import { listWorktrees } from '../git/worktrees'
import { designSource, startDesignPreview } from '../design/preview'

const leases = new Map<string, AbortController>()
export function stopDesignPreviews() {
  for (const controller of leases.values()) controller.abort()
  leases.clear()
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
    const result = await dialog.showOpenDialog(window, { defaultPath: root, properties: ['openFile'], filters: [{ name: 'React', extensions: ['tsx', 'jsx'] }] })
    return result.canceled ? null : designSource(root, relative(root, result.filePaths[0]))
  })
  ipcMain.handle(channels.list, async (event, scope: DesignScope) => {
    authorize(event)
    return workspaceStateStore().withDesignDirectory(await worktree(scope), false, async dir => {
      const files = await readdir(dir, { withFileTypes: true }).catch(error => { if (error.code === 'ENOENT') return []; throw error })
      const entries: DesignEntry[] = []
      for (const file of files) {
        if (!file.isFile() || !/^[a-f0-9]{64}\.json$/.test(file.name)) continue
        const raw = await readFile(join(dir, file.name), 'utf8')
        try {
          const item = JSON.parse(raw)
          if (item && typeof item.name === 'string' && typeof item.source === 'string' && typeof item.updated === 'string' && Number.isFinite(Date.parse(item.updated))) {
            entries.push({ name: item.name, source: item.source, updated: item.updated })
          }
        } catch { /* A damaged entry should not hide the other designs. */ }
      }
      return entries.sort((a, b) => b.updated.localeCompare(a.updated))
    })
  })
  ipcMain.handle(channels.save, async (event, scope: DesignScope, source: string, title: string) => {
    authorize(event)
    const root = await worktree(scope)
    const name = typeof title === 'string' && title.trim().slice(0, 160)
    if (!name) throw new Error('Enter a design name.')
    const entry = { name, source: await designSource(root, source), updated: new Date().toISOString() }
    return workspaceStateStore().withDesignDirectory(root, true, async dir => {
      const file = join(dir, createHash('sha256').update(entry.source).digest('hex') + '.json')
      const tmp = file + '.' + randomUUID() + '.tmp'
      try { await writeFile(tmp, JSON.stringify(entry), { flag: 'wx' }); await rename(tmp, file) }
      finally { await rm(tmp, { force: true }) }
      return entry
    })
  })
  ipcMain.handle(channels.reveal, async (event, scope: DesignScope, source: string) => {
    authorize(event)
    const root = await worktree(scope)
    shell.showItemInFolder(join(root, await designSource(root, source)))
  })
  ipcMain.handle(channels.open, async (event, scope: DesignScope, source: string, lease: string) => {
    authorize(event)
    if (!/^[a-f0-9-]{36}$/.test(lease) || leases.has(lease)) throw new Error('Invalid preview request.')
    const controller = new AbortController()
    leases.set(lease, controller)
    try {
      const root = await worktree(scope)
      return await startDesignPreview(root, source, app.getPath('temp'), controller.signal)
    } catch (error) { leases.delete(lease); throw error }
  })
  ipcMain.handle(channels.close, (event, lease: string) => {
    authorize(event)
    leases.get(lease)?.abort()
    leases.delete(lease)
  })
}
