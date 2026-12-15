/**
 * 应用主题 IPC 契约（注册表制）。
 * 主题 id 为开放字符串，内置 'dark'（经典黑，默认）、'planche'（石板色）、'white'（纯白）；
 * 第三方经 theme registry 注册新 id 后直接可用，无需改动本契约。
 * 解析一律走 registry.getThemeDefinition()（未知 id 回落默认），此处只做形态归一。
 */
export const THEME_CHANNELS = {
  get: 'theme:get',
  update: 'theme:update',
  changed: 'theme:changed',
  preferences: 'appearance:get',
  updatePreferences: 'appearance:update',
  preferencesChanged: 'appearance:changed',
  sidebarAppearance: 'theme:sidebar-appearance',
  sidebarTransparency: 'theme:sidebar-transparency',
} as const

export type ThemeChannel = (typeof THEME_CHANNELS)[keyof typeof THEME_CHANNELS]

/** 开放主题 id；内置值见 BUILT_IN_THEME_IDS（历史 'light' 视为未注册，由读取侧回落默认）。 */
export type AppTheme = string

/** 设置展示顺序：经典黑、石板色、纯白。 */
export const BUILT_IN_THEME_IDS = ['dark', 'planche', 'white'] as const
export type BuiltInThemeId = (typeof BUILT_IN_THEME_IDS)[number]

export const DEFAULT_APP_THEME: AppTheme = 'dark'
export const DEFAULT_SURFACE_TRANSPARENCY = 0

export const UI_ZOOM_LEVELS = [75, 90, 100, 110, 125, 150] as const
export type UiZoom = (typeof UI_ZOOM_LEVELS)[number]
export const JANUS_OUTFITS = ['original', 'tree', 'kid', 'asuka'] as const
export type BuiltinJanusOutfit = (typeof JANUS_OUTFITS)[number]
export type CustomJanusId = `custom:${string}`
export type JanusOutfit = BuiltinJanusOutfit | CustomJanusId
export function isCustomJanusId(value: unknown): value is CustomJanusId {
  return typeof value === 'string' && /^custom:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
}
export const DESKTOP_PET_SIZES = [64, 96, 128] as const
export type DesktopPetSize = (typeof DESKTOP_PET_SIZES)[number]
export const BACKPLATE_HEX = /^#[0-9a-f]{6}$/i
export interface AppearancePreferences {
  theme: AppTheme
  followSystemTheme: boolean
  lightTheme: AppTheme
  darkTheme: AppTheme
  uiZoom: UiZoom
  memorySaver: boolean
  janusDesktop: boolean
  janusDesktopSize: DesktopPetSize
  janusOutfit: JanusOutfit
  janusBackplateColor: string | null
}
export interface AppearanceSnapshot extends AppearancePreferences {
  systemDark: boolean
  /** No explicit application choice yet. Renderers follow their platform's live motion preference. */
  memorySaverFollowsSystem?: boolean
}

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  theme: DEFAULT_APP_THEME, followSystemTheme: false, lightTheme: 'white', darkTheme: 'dark', uiZoom: 100,
  memorySaver: false, janusDesktop: false, janusDesktopSize: 96,
  janusOutfit: 'original', janusBackplateColor: null,
}

export function readAppearance(value: Partial<AppearancePreferences> = {}, systemReducedMotion = false): AppearancePreferences {
  return {
    theme: normalizeAppTheme(value.theme),
    followSystemTheme: value.followSystemTheme === true,
    lightTheme: typeof value.lightTheme === 'string' && value.lightTheme ? value.lightTheme : DEFAULT_APPEARANCE.lightTheme,
    darkTheme: normalizeAppTheme(value.darkTheme),
    uiZoom: UI_ZOOM_LEVELS.find(level => level === value.uiZoom) ?? DEFAULT_APPEARANCE.uiZoom,
    memorySaver: typeof value.memorySaver === 'boolean' ? value.memorySaver : systemReducedMotion,
    janusDesktop: value.janusDesktop === true,
    janusDesktopSize: DESKTOP_PET_SIZES.find(size => size === value.janusDesktopSize) ?? 96,
    janusOutfit: isCustomJanusId(value.janusOutfit) ? value.janusOutfit : JANUS_OUTFITS.find(outfit => outfit === value.janusOutfit) ?? DEFAULT_APPEARANCE.janusOutfit,
    janusBackplateColor: typeof value.janusBackplateColor === 'string' && BACKPLATE_HEX.test(value.janusBackplateColor)
      ? value.janusBackplateColor.toLowerCase() : null,
  }
}

export function normalizeAppTheme(value: unknown): AppTheme {
  if (typeof value === 'string' && value.length > 0) return value
  return DEFAULT_APP_THEME
}

export interface ThemeAPI {
  getPreferences(): Promise<AppearanceSnapshot>
  updatePreferences(patch: Partial<AppearancePreferences>): Promise<AppearanceSnapshot>
  onPreferencesChanged(callback: (snapshot: AppearanceSnapshot) => void): () => void
  get(): Promise<AppTheme>
  setSidebarAppearance(base: 'light' | 'dark'): void
  setSidebarTransparency(percent: number, width?: number): void
  update(theme: AppTheme): Promise<AppTheme>
  onChanged(callback: (theme: AppTheme) => void): () => void
}
