import React from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserSurface } from '../../../src/renderer/src/components/browser/BrowserSurface'
import { ConversationImages } from '../../../src/renderer/src/components/ConversationImages'
import { installElectronApiFallback } from '../../../src/renderer/src/lib/electron-api-fallback'
import { useBrowserStore } from '../../../src/renderer/src/stores/browser'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'
import { emptyBookmarks, type BookmarkLibrary } from '../../../src/shared/browser-bookmarks'
import { useThemeStore } from '../../../src/renderer/src/stores/theme'
import { changeLanguage, initI18n } from '../../../src/renderer/src/i18n'
import type { BrowserBounds, BrowserSurfaceState } from '../../../src/shared/ipc/browser'
import { PNG_PIXEL } from '../../helpers/image-fixture'
import '../../../src/renderer/src/styles/globals.css'
import '../../../src/renderer/src/styles/themes.generated.css'

installElectronApiFallback()
const params = new URLSearchParams(location.search)
if (params.has('project')) {
  const workspaces = ['Alpha', 'Beta'].map(name => ({ id: name, name, path: '/' + name, clis: [],
    layout: { mode: 'grid' as const, positions: [] }, createdAt: '', updatedAt: '' }))
  useWorkspaceStore.setState({ workspaces, activeWorkspaceId: 'Alpha' })
}
useThemeStore.getState().applyExternal(params.get('theme') ?? 'dark')
Object.assign(window.electron.system, { getLanguage: async () => 'en', setLanguage: async () => undefined })
let sequence = 1
let bounds: BrowserBounds | null = null
let state: BrowserSurfaceState = {
  surfaceId: 'fixture', carrier: params.get('carrier') === 'window' ? 'window' : 'pane',
  activeTabId: 'one', agentControlled: false,
  tabs: [{ tabId: 'one', url: 'about:blank', title: '', isLoading: false, canGoBack: false, canGoForward: false }],
}
const publish = () => useBrowserStore.getState().applySurfaceState({ ...state, tabs: [...state.tabs] })
let library = emptyBookmarks()
Object.assign(window.electron.browser, {
  getBookmarks: async () => library,
  saveBookmarks: async (_id: string, next: BookmarkLibrary) => { library = next; return next },
  openBookmark: async (id: string, bookmarkId: string, tabId?: string) => {
    const target = library.items.find(item => item.id === bookmarkId)?.target
    if (!target || !('url' in target)) throw new Error('Unknown bookmark')
    if (!tabId) await window.electron.browser.openTab(id, target.url)
    else await window.electron.browser.navigate(id, tabId, target.url)
  },
  getState: async () => state,
  setBounds: async (_id: string, value: BrowserBounds) => { bounds = value },
  openTab: async (_id: string, url = '') => {
    const tabId = `tab-${++sequence}`
    state = { ...state, activeTabId: tabId, tabs: [...state.tabs,
      { tabId, url, title: url ? 'Local preview' : '', isLoading: false, canGoBack: false, canGoForward: false }] }
    publish()
    return { success: true, data: { tabId } }
  },
  activateTab: async (_id: string, tabId: string) => { state = { ...state, activeTabId: tabId }; publish() },
  closeTab: async (_id: string, tabId: string) => {
    const tabs = state.tabs.filter((tab) => tab.tabId !== tabId)
    state = { ...state, tabs, activeTabId: state.activeTabId === tabId ? tabs.at(-1)?.tabId ?? null : state.activeTabId }
    publish()
  },
  navigate: async (_id: string, tabId: string, url: string) => {
    state = { ...state, tabs: state.tabs.map((tab) => tab.tabId === tabId ? { ...tab, url, title: 'Local preview', canGoBack: true } : tab) }
    publish()
  },
})
publish()
export const browserWindow = Object.assign(window, { browserFixture: {
  switchProject: (activeWorkspaceId: string) => useWorkspaceStore.setState({ activeWorkspaceId }),
  state: () => ({ ...state, bounds }),
  fail: () => {
    state = { ...state, tabs: state.tabs.map((tab) => tab.tabId === state.activeTabId ? { ...tab, loadError: 'ERR_CONNECTION_REFUSED' } : tab) }
    publish()
  },
} })
await initI18n()
await changeLanguage(params.has('zh') ? 'zh-CN' : 'en')
const withOutput = params.has('outputImage')
if (withOutput) window.electron.file.readBinary = async () => ({ base64: PNG_PIXEL, mimeType: 'image/png', size: 68 })
createRoot(document.getElementById('root')!).render(<div style={{ height: '100vh', ...(withOutput && { display: 'grid', gridTemplateColumns: '320px 1fr' }) }}>
  {withOutput && <ConversationImages terminalId="session" itemId="result" canReference={false} onReference={() => {}}
    images={[{ id: 'image', path: 'C:/fixture/generated.png', mimeType: 'image/png', status: 'ready' }]} />}
  <BrowserSurface surfaceId="fixture" carrier={state.carrier} visible onRequestPopOut={() => {}} onRequestEmbed={() => {}} />
</div>)
