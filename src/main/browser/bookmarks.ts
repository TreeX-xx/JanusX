import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import { bookmarkKey, bookmarkUrl, emptyBookmarks, type BookmarkLibrary, type BookmarkTarget } from '../../shared/browser-bookmarks'

function validText(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 8192
}

// Only keep known fields. Invalid or newer files must never silently become an empty library.
function validated(data: BookmarkLibrary): BookmarkLibrary {
  if (typeof data.revision !== 'string' || !Array.isArray(data.folders) || !Array.isArray(data.items)) throw new Error('Invalid library')
  const ids = new Set<string>()
  const keys = new Set<string>()
  function entry({ id, title, projectId }: BookmarkLibrary['folders'][number]) {
    if (!validText(id) || ids.has(id) || !validText(title) || (projectId !== null && !validText(projectId))) throw new Error('Invalid bookmark')
    ids.add(id)
    return { id, title: title.trim(), projectId }
  }
  const folders = data.folders.map(entry)
  const parents = new Map(folders.map(folder => [folder.id, folder.projectId]))
  const items = data.items.map(item => {
    const { folderId, target } = item
    if (folderId !== null && parents.get(folderId) !== item.projectId) throw new Error('Invalid folder')
    let value: BookmarkTarget
    if ('url' in target) {
      if (!validText(target.url) || bookmarkUrl(target.url) !== target.url) throw new Error('Invalid URL')
      value = { url: target.url }
    } else {
      if (!validText(target.filePath) || !validText(target.workspacePath) || !/\.html?$/i.test(target.filePath)) throw new Error('Invalid document')
      value = { filePath: target.filePath, workspacePath: target.workspacePath }
    }
    const key = JSON.stringify([item.projectId, bookmarkKey(value)])
    if (keys.has(key)) throw new Error('Duplicate bookmark')
    keys.add(key)
    return { ...entry(item), folderId, target: value }
  })
  return { revision: data.revision, folders, items }
}

export class BrowserBookmarks {
  private queue = new SerialQueue()
  private current?: BookmarkLibrary

  constructor(private path: () => string) {}

  private async load(): Promise<BookmarkLibrary> {
    if (this.current) return this.current
    try {
      const data = JSON.parse(await readFile(this.path(), 'utf8'))
      if (data.version !== 1) throw new Error('Unsupported bookmark library')
      this.current = validated(data)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      this.current = emptyBookmarks()
    }
    return this.current
  }

  read() {
    return this.queue.run(() => this.load())
  }

  save(data: BookmarkLibrary, previews: BookmarkTarget[]) {
    return this.queue.run(async () => {
      const current = await this.load()
      if (current.revision !== data.revision) throw new Error('Bookmark library changed')
      const next = validated(data)
      // A renderer may only retain known files or bookmark a host-opened HTML tab.
      const allowed = new Set([...current.items.map(item => item.target), ...previews].map(bookmarkKey))
      if (next.items.some(item => !('url' in item.target) && !allowed.has(bookmarkKey(item.target)))) throw new Error('Unknown document')
      next.revision = randomUUID()
      await writeFileAtomic(this.path(), JSON.stringify({ version: 1, ...next }) + '\n')
      this.current = next
      return next
    })
  }
}
