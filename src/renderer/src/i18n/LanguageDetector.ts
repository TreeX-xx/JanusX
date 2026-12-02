import type { InitOptions } from 'i18next'
import { create } from 'zustand'
import {
  FALLBACK_LANGUAGE,
  DEFAULT_NAMESPACE,
  NAMESPACE_LIST,
  type LanguagePreference,
  type SupportedLanguage,
} from './config'

export const useLanguagePreference = create<LanguagePreference>(() => 'system')

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  return value === 'zh-CN' || value === 'en' ? value : 'system'
}

export async function resolveLanguage(preference: LanguagePreference): Promise<SupportedLanguage> {
  if (preference !== 'system') return preference
  const system = await window.electron?.system?.getSystemLocale?.() || navigator.language || 'zh'
  return system.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

export function buildInitOptions(initialLanguage: SupportedLanguage): InitOptions {
  return {
    lng: initialLanguage,
    supportedLngs: ['zh-CN', 'en'],
    fallbackLng: FALLBACK_LANGUAGE,
    defaultNS: DEFAULT_NAMESPACE,
    ns: [...NAMESPACE_LIST],
    partialBundledLanguages: true,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
      bindI18n: 'languageChanged loaded',
    },
  }
}
