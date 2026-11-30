import { create } from 'zustand'

const storeName = 'images'
const key = 'conversation'

// Store one local copy separately from the small, frequently written slider preferences.
async function wallpaperRecord(change?: Blob | null): Promise<Blob | null> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('janusx-appearance', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(storeName, change === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore(storeName)
      const request = change === undefined ? store.get(key) : change === null ? store.delete(key) : store.put(change, key)
      tx.oncomplete = () => resolve(change === undefined ? request.result ?? null : change)
      tx.onabort = () => reject(tx.error)
    })
  } finally { db.close() }
}

async function prepareImage(file: File): Promise<File> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Unsupported image')
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 2560 / Math.max(image.width, image.height))
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image conversion unavailable')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const encoded = await canvas.convertToBlob({ type: 'image/webp', quality: 0.88 })
    return new File([encoded], file.name, { type: encoded.type })
  } finally { image.close() }
}

interface WallpaperState {
  url: string | null
  fileName: string | null
  ready: boolean
  saving: boolean
  load(): Promise<void>
  save(file: File | null): Promise<void>
}

let loading: Promise<void> | undefined
export const useConversationWallpaper = create<WallpaperState>((set, get) => ({
  url: null, fileName: null, ready: false, saving: false,
  load() {
    return loading ??= wallpaperRecord()
      .then(blob => {
        // Earlier imports stored the image without its original filename.
        if (blob) set({ url: URL.createObjectURL(blob), fileName: blob instanceof File ? blob.name : null })
      })
      .catch(() => { /* A missing image store must not block the workbench. */ })
      .finally(() => set({ ready: true }))
  },
  async save(file) {
    if (get().saving) return
    set({ saving: true })
    try {
      await get().load()
      const blob = file ? await prepareImage(file) : null
      await wallpaperRecord(blob)
      const oldUrl = get().url
      set({ url: blob ? URL.createObjectURL(blob) : null, fileName: blob?.name ?? null })
      if (oldUrl) URL.revokeObjectURL(oldUrl)
    } finally { set({ saving: false }) }
  },
}))
