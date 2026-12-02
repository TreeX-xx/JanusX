import { watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { htmlPreviewServer, type LocalModuleReader } from '../preview/html-preview-server'

export async function openDesignHtml(owner: number, root: string, source: string, changed: () => void, modules?: LocalModuleReader) {
  const directories = new Map<string, { names: Set<string>; watcher: FSWatcher }>()
  let timer: ReturnType<typeof setTimeout> | undefined
  function observe(file: string) {
    const dir = dirname(file), name = basename(file)
    const existing = directories.get(dir)
    if (existing) { existing.names.add(name); return }
    const names = new Set([name])
    let watcher: FSWatcher
    try {
      watcher = watch(dir, { persistent: false }, (_event, filename) => {
        if (filename && !names.has(filename)) return
        clearTimeout(timer)
        timer = setTimeout(changed, 100)
      })
    } catch { return } // Reading the file can still succeed when watch handles are exhausted.
    watcher.on('error', () => { watcher.close(); directories.delete(dir) })
    directories.set(dir, { watcher, names })
  }
  const resource = await htmlPreviewServer.openFile(owner, { workspacePath: root, documentPath: join(root, source) }, observe, modules)
  return { url: resource.url, prefix: '/' + resource.id + '/', dispose() {
    htmlPreviewServer.release(owner, resource.id)
    clearTimeout(timer)
    for (const { watcher } of directories.values()) watcher.close()
    directories.clear()
  } }
}
