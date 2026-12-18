import { localExecutionPlatform } from '@/lib/execution-capabilities'
import { BUILT_IN_THEME_IDS, DEFAULT_APP_THEME, normalizeAppTheme, type AppTheme } from '../../../shared/ipc/theme'
import { getThemeDefinition, subscribeThemeRegistry } from '../../../shared/theme/registry'
import { useBrowserOcclusionStore } from '@/stores/browser-occlusion'
import { useConversationPreferences } from '@/stores/conversation-preferences'

export type { AppTheme }
export { normalizeAppTheme }
const ownedTokens = new Set<string>()
let selectedTheme: AppTheme = DEFAULT_APP_THEME
// Note: .agents/notes/workbench/requirements/auxiliary-panels-preview-controls.md
useBrowserOcclusionStore.subscribe((state, previous) => {
  if ((state.count > 0) !== (previous.count > 0) && getThemeDefinition(selectedTheme).pluginBase) {
    applyThemeToDocument(selectedTheme)
  }
})
subscribeThemeRegistry(() => applyThemeToDocument(selectedTheme))
useConversationPreferences.subscribe((state, previous) => {
  if (state.emphasisColors !== previous.emphasisColors || state.fontSize !== previous.fontSize) applyConversationAppearance()
})

function applyConversationAppearance(): void {
  if (typeof document === 'undefined') return
  const { fontSize, emphasisColors } = useConversationPreferences.getState()
  document.documentElement.style.setProperty('--conversation-font-size', fontSize + 'px')
  const color = emphasisColors[getThemeDefinition(selectedTheme).id]
  if (color) document.documentElement.style.setProperty('--conversation-emphasis', color)
  else document.documentElement.style.removeProperty('--conversation-emphasis')
}

export function applyThemeToDocument(theme: AppTheme, syncNative = false): void {
  const changed = selectedTheme !== theme
  selectedTheme = theme
  if (typeof document === 'undefined') return
  const root = document.documentElement
  // 显式声明活动主题以命中生成的 palette 和结构皮肤；未知 id 回落默认。
  const resolved = getThemeDefinition(theme)
  const protectedSurface = useBrowserOcclusionStore.getState().count > 0
  root.dataset.theme = resolved.pluginBase ?? resolved.id
  root.dataset.pluginTheme = resolved.pluginBase ? resolved.id : ''
  for (const key of ownedTokens) root.style.removeProperty(`--${key}`)
  ownedTokens.clear()
  // Runtime registrations have no generated CSS block. Apply their complete token set;
  // authorized plugin palettes still expose only their bounded overrides.
  const runtime = !BUILT_IN_THEME_IDS.some(id => id === resolved.id)
  const tokens: Record<string, string> = resolved.overrides ? { ...resolved.overrides }
    : runtime ? { ...resolved.tokens, 'selection-background': resolved.selection } : {}
  if (runtime) {
    tokens['theme-color-scheme'] = resolved.base
    for (const [key, value] of Object.entries(resolved.xterm)) tokens[`terminal-${key}`] = value
  }
  if (!protectedSurface || !resolved.pluginBase) for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(`--${key}`, value); ownedTokens.add(key)
  }
  if (root.dataset.sidebarMaterial === 'native' && localExecutionPlatform() === 'darwin' &&
      (changed || syncNative || root.style.colorScheme !== resolved.base)) {
    window.electron.theme.setSidebarAppearance(resolved.base)
  }
  root.style.colorScheme = resolved.base
  applyConversationAppearance()
}

export async function getAppTheme(): Promise<AppTheme> {
  const api = window.electron?.theme
  if (!api) return DEFAULT_APP_THEME
  try {
    return normalizeAppTheme(await api.get())
  } catch {
    return DEFAULT_APP_THEME
  }
}
