import { normalizeBrowserUrl } from './browser-url'

export interface BookmarkProject { id: string; name: string }
export interface BookmarkFolder { id: string; title: string; projectId: string | null }
export type BookmarkTarget = { url: string } | { filePath: string; workspacePath: string }
export interface BrowserBookmark extends BookmarkFolder {
  folderId: string | null
  target: BookmarkTarget
}
export interface BookmarkLibrary {
  revision: string
  folders: BookmarkFolder[]
  items: BrowserBookmark[]
}

export function emptyBookmarks(): BookmarkLibrary {
  return { revision: '', folders: [], items: [] }
}

export function bookmarkUrl(input: string): string | undefined {
  try {
    const url = new URL(normalizeBrowserUrl(input))
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return
    // A preview lease is temporary and contains the capability to read a workspace.
    if (url.hostname === '127.0.0.1' && /^\/[\da-f]{48}\//i.test(url.pathname)) return
    return url.href
  } catch { return }
}

export function bookmarkKey(target: BookmarkTarget): string {
  return 'url' in target ? target.url : JSON.stringify([target.workspacePath, target.filePath])
}

export function bookmarkAddress(target: BookmarkTarget): string {
  return 'url' in target ? target.url : target.filePath
}

/** Dropping on a folder appends. Dropping on a row inserts at the indicated edge. */
export function moveBookmark(library: BookmarkLibrary, id: string, folderId: string | null,
  siblingId?: string, after = false): BookmarkLibrary {
  const source = library.items.find(item => item.id === id)
  if (!source || id === siblingId) return library
  if (folderId !== null && !library.folders.some(folder => folder.id === folderId && folder.projectId === source.projectId)) return library
  const items = library.items.filter(item => item.id !== id)
  const index = items.findIndex(item => item.id === siblingId && item.projectId === source.projectId && item.folderId === folderId)
  if (siblingId && index < 0) return library
  items.splice(index < 0 ? items.length : index + Number(after), 0, { ...source, folderId })
  return { ...library, items }
}

export function removeBookmarkFolder(library: BookmarkLibrary, id: string): BookmarkLibrary {
  return {
    ...library,
    folders: library.folders.filter(folder => folder.id !== id),
    items: library.items.map(item => item.folderId === id ? { ...item, folderId: null } : item),
  }
}
