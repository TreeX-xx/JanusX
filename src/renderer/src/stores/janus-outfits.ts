import { create } from 'zustand'
import { useEffect } from 'react'
import { isCustomJanusId, type CustomJanusId, type JanusOutfit } from '../../../shared/ipc/theme'
import type { OutfitImage } from '@/lib/janus-outfit-image'

export const OUTFIT_ACTIONS = ['hover', 'play', 'request', 'land'] as const
export type OutfitAction = typeof OUTFIT_ACTIONS[number]
export interface CustomOutfit {
  id: CustomJanusId
  name: string
  base: OutfitImage
  actions: Partial<Record<OutfitAction, OutfitImage>>
}

export function gestureDuration(outfit: CustomOutfit | undefined, action: 'play' | 'land') {
  return outfit?.actions[action]?.duration || (action === 'play' ? 1260 : 720)
}

interface Library {
  outfits: Record<string, CustomOutfit>
  ready: boolean
  error: boolean
}
export const useOutfitLibrary = create<Library>(() => ({ outfits: {}, ready: false, error: false }))
const dbName = 'janusx-character-library'
let database: Promise<IDBDatabase> | undefined
let channel: BroadcastChannel | undefined
let loading: Promise<void> | undefined
let revision = 0
function openLibrary() {
  if (!database) {
    channel ??= new BroadcastChannel(dbName)
    channel.onmessage = () => { void refreshLibrary() }
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(dbName, 1)
      request.onupgradeneeded = () => request.result.createObjectStore('outfits', { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => { database = undefined; reject(request.error) }
    })
  }
  return database
}

async function refreshLibrary() {
  const version = ++revision
  try {
    const db = await openLibrary()
    const list = await new Promise<CustomOutfit[]>((resolve, reject) => {
      const request = db.transaction('outfits').objectStore('outfits').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    if (version === revision) useOutfitLibrary.setState({ outfits: Object.fromEntries(list.map(item => [item.id, item])), ready: true, error: false })
  } catch {
    if (version === revision) useOutfitLibrary.setState({ ready: true, error: true })
  }
}
export function loadOutfitLibrary() {
  if (!loading || useOutfitLibrary.getState().error) loading = refreshLibrary()
  return loading
}

// The library holds local image copies; appearance preferences carry only the selected ID.
export async function writeOutfit(change: CustomOutfit | CustomJanusId) {
  const db = await openLibrary()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('outfits', 'readwrite')
    const store = tx.objectStore('outfits')
    if (typeof change === 'string') store.delete(change)
    else store.put(change)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
  await refreshLibrary()
  channel?.postMessage('changed')
}

export function useCustomOutfit(id: JanusOutfit) {
  const custom = isCustomJanusId(id)
  useEffect(() => { if (custom) void loadOutfitLibrary() }, [custom])
  return useOutfitLibrary(state => custom ? state.outfits[id] ?? (state.ready ? null : undefined) : null)
}
