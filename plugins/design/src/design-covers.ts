import type { DesignEntry, DesignScope } from '../../../src/shared/ipc/design'
import { isStandalone } from '../../../src/shared/design/standalone'

// Keep pixels in the panel's local profile, out of project files, library RPCs and CLI results.
let database: Promise<IDBDatabase> | undefined
function open() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('janusx-design', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('covers')
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); database = undefined }
      db.onclose = () => { database = undefined }
      resolve(db)
    }
    request.onerror = () => { database = undefined; reject(request.error) }
  })
}

function key(scope: DesignScope, source: string) {
  return isStandalone(source) ? source : [scope.workspaceId, scope.worktree, source]
}

export async function readCover(scope: DesignScope, entry: DesignEntry): Promise<string | undefined> {
  try {
    const db = await open()
    return await new Promise<string | undefined>((resolve, reject) => {
      const request = db.transaction('covers').objectStore('covers').get(key(scope, entry.source))
      // A file archived and registered again under the same path is a different entry.
      request.onsuccess = () => resolve(request.result?.updated === entry.updated ? request.result.image : undefined)
      request.onerror = () => reject(request.error)
    })
  } catch { return undefined }
}

export async function writeCover(scope: DesignScope, source: string, cover: { updated: string; image: string } | null) {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('covers', 'readwrite')
      const store = tx.objectStore('covers')
      const id = key(scope, source)
      if (cover) store.put(cover, id)
      else store.delete(id)
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
  } catch { /* An unavailable cache must not block saving or opening the actual design. */ }
}
