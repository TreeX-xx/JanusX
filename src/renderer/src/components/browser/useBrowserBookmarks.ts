import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getBookmarks, openBookmark, saveBookmarks } from '@/services/browser'
import { useI18n } from '@/i18n/useI18n'
import type { BrowserTabState } from '../../../../shared/ipc/browser'
import {
  bookmarkAddress, bookmarkKey, bookmarkUrl, emptyBookmarks,
  type BookmarkLibrary, type BookmarkProject, type BookmarkTarget, type BrowserBookmark,
} from '../../../../shared/browser-bookmarks'

function tabTarget(tab: BrowserTabState | null): BookmarkTarget | undefined {
  if (!tab) return
  if (tab.htmlFile) {
    const { filePath, workspacePath } = tab.htmlFile
    return { filePath, workspacePath }
  }
  const url = bookmarkUrl(tab.url)
  if (url) return { url }
}

export function useBrowserBookmarks(surfaceId: string, enabled: boolean, visible: boolean, tab: BrowserTabState | null, project?: BookmarkProject) {
  const { t } = useI18n('common')
  const [library, setLibrary] = useState(emptyBookmarks)
  const [panel, setPanel] = useState<{ draft?: BrowserBookmark } | null>(null)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const load = useCallback(async () => {
    try {
      setLibrary(await getBookmarks(surfaceId))
      setReady(true)
    } catch {
      setReady(false)
      setError(t('browser.bookmarkLoadError'))
    }
  }, [surfaceId, t])

  useEffect(() => { if (enabled) void load() }, [enabled, load])
  useEffect(() => { setPanel(null) }, [visible, project?.id, surfaceId])

  const links = useMemo(() => {
    const global = library.items.filter(item => item.projectId === null)
    return project ? [...library.items.filter(item => item.projectId === project.id), ...global] : global
  }, [library, project])
  const target = useMemo(() => tabTarget(tab), [tab])
  const saved = useMemo(() => target && links.find(item => bookmarkKey(item.target) === bookmarkKey(target)), [links, target])
  const show = useCallback((draft?: BrowserBookmark) => {
    trigger.current = document.activeElement as HTMLElement | null
    setError('')
    if (!ready) void load()
    setPanel({ draft })
  }, [ready, load])
  const close = (restoreFocus = true) => {
    setError('')
    setPanel(null)
    const element = trigger.current
    if (restoreFocus) requestAnimationFrame(() => element?.focus({ preventScroll: true }))
  }
  const star = useCallback(() => {
    if (!ready || !target || panel) return
    const title = tab?.title.trim()
    const fallback = 'filePath' in target ? target.filePath.split(/[\\/]/).pop() : target.url
    show(saved ?? {
      id: crypto.randomUUID(), title: (title && title !== tab?.url ? title : fallback || bookmarkAddress(target)).slice(0, 512),
      folderId: null, projectId: 'filePath' in target && project ? project.id : null, target,
    })
  }, [ready, target, panel, tab, saved, project, show])

  const save = async (next: BookmarkLibrary) => {
    if (busy || !ready) return false
    setBusy(true)
    setError('')
    try {
      setLibrary(await saveBookmarks(surfaceId, next))
      return true
    } catch {
      setError(t('browser.bookmarkSaveError'))
      await load()
      return false
    } finally { setBusy(false) }
  }
  const open = async (item: BrowserBookmark, newTab = false) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await openBookmark(surfaceId, item.id, newTab ? undefined : tab?.tabId)
      if (panel) close()
    } catch {
      setError(t('browser.bookmarkOpenError'))
    } finally { setBusy(false) }
  }

  return { library, links, panel, ready, error, busy, saved, project, canStar: !!target && ready, show, close, star, save, open }
}

export type BookmarkControls = ReturnType<typeof useBrowserBookmarks>
