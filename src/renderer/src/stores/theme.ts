import { create } from 'zustand'
import { DEFAULT_APPEARANCE, DEFAULT_APP_THEME, normalizeAppTheme, type AppearancePreferences, type AppearanceSnapshot, type AppTheme } from '../../../shared/ipc/theme'
import { useSyncExternalStore } from 'react'
import { getThemeDefinition, resolveAppearanceTheme, subscribeThemeRegistry, themeRegistryRevision } from '../../../shared/theme/registry'
import { useBrowserOcclusionStore } from './browser-occlusion'
import { applyThemeToDocument } from '@/services/theme'

interface ThemeStore {
  theme: AppTheme
  preferences: AppearanceSnapshot
  loaded: boolean
  load: () => Promise<void>
  savePreferences: (patch: Partial<AppearancePreferences>) => Promise<void>
  applyExternal: (theme: AppTheme) => void
}

let loadPromise: Promise<void> | null = null
const initialPreferences: AppearanceSnapshot = { ...DEFAULT_APPEARANCE, systemDark: false }
let broadcasts = 0

function applyPreferences(snapshot: AppearanceSnapshot): void {
  const preferences = snapshot.memorySaverFollowsSystem && typeof window !== 'undefined' && window.matchMedia
    ? { ...snapshot, memorySaver: window.matchMedia('(prefers-reduced-motion: reduce)').matches }
    : snapshot
  const theme = resolveAppearanceTheme(preferences)
  const previous = useThemeStore.getState()
  const modeChanged = preferences.followSystemTheme !== previous.preferences.followSystemTheme
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-memory-saver', preferences.memorySaver)
  if (!previous.loaded || theme !== previous.theme || modeChanged) applyThemeToDocument(theme, modeChanged)
  useThemeStore.setState({ preferences, theme, loaded: true })
}

export const useThemeStore = create<ThemeStore>()((_set, get) => ({
  theme: DEFAULT_APP_THEME,
  preferences: initialPreferences,
  loaded: false,
  load: () => {
    if (get().loaded) return Promise.resolve()
    if (loadPromise) return loadPromise
    const api = window.electron?.theme
    const version = broadcasts
    window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
      const { preferences } = get()
      if (preferences.memorySaverFollowsSystem) applyPreferences(preferences)
    })
    api?.onPreferencesChanged?.(snapshot => {
      broadcasts++
      applyPreferences(snapshot)
    })
    loadPromise = (api?.getPreferences?.() ?? Promise.resolve(initialPreferences))
      .catch(() => initialPreferences)
      .then(snapshot => { if (version === broadcasts) applyPreferences(snapshot) })
    return loadPromise
  },
  savePreferences: async patch => {
    const version = broadcasts
    const snapshot = await window.electron.theme.updatePreferences(patch)
    if (version === broadcasts) applyPreferences(snapshot)
  },
  applyExternal: (theme) => {
    applyPreferences({ ...get().preferences, theme: normalizeAppTheme(theme), followSystemTheme: false })
  },
}))

subscribeThemeRegistry(() => {
  const { preferences, theme } = useThemeStore.getState()
  if (preferences.followSystemTheme && resolveAppearanceTheme(preferences) !== theme) applyPreferences(preferences)
})

export function useThemeInit(): void {
  // 供 App 根调用：首屏即加载持久化主题，避免默认闪烁后再切实际主题。
  if (typeof window !== 'undefined') {
    void useThemeStore.getState().load()
  }
}

/** JS 侧令牌读取：返回当前主题的 token→value 表（xterm/Monaco 之外的动态色走这里）。 */
export function useThemeTokens(): Record<string, string> {
  return useThemeDefinition().tokens
}

// Note: .agents/notes/workbench/plugin-contract-v1.md — catalog arrival/revocation can change a theme without changing its saved ID.
export function useThemeDefinition() {
  const theme = useThemeStore(s => s.theme)
  useSyncExternalStore(subscribeThemeRegistry, themeRegistryRevision)
  const definition = getThemeDefinition(theme)
  return useBrowserOcclusionStore(s => s.count > 0 && definition.pluginBase
    ? getThemeDefinition(definition.pluginBase) : definition)
}
