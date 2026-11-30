import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import {
  DEFAULT_LANGUAGE,
  NAMESPACE_LIST,
  type LanguagePreference,
  type SupportedLanguage,
} from './config'
import { buildInitOptions, normalizeLanguagePreference, resolveLanguage, useLanguagePreference } from './LanguageDetector'

const localeModules = import.meta.glob<{ default: Record<string, unknown> }>('./locales/*/*.json')

async function loadLanguageResources(lang: SupportedLanguage): Promise<Record<string, Record<string, unknown>>> {
  const resources: Record<string, Record<string, unknown>> = {}
  await Promise.all(
    NAMESPACE_LIST.map(async (ns) => {
      const key = `./locales/${lang}/${ns}.json`
      const loader = localeModules[key]
      if (!loader) return
      const mod = await loader()
      resources[ns] = mod.default
    }),
  )
  return resources
}

async function applyPreference(preference: LanguagePreference): Promise<void> {
  const lang = await resolveLanguage(preference)
  if (!i18n.isInitialized) {
    const resources = await loadLanguageResources(lang)
    await i18n.use(initReactI18next).init({ ...buildInitOptions(lang), resources: { [lang]: resources } })
  } else if (lang !== i18n.language) {
    if (!i18n.hasResourceBundle(lang, 'common')) {
      const resources = await loadLanguageResources(lang)
      for (const [ns, bundle] of Object.entries(resources)) i18n.addResourceBundle(lang, ns, bundle, true, true)
    }
    await i18n.changeLanguage(lang)
  }
  document.documentElement.lang = lang
  useLanguagePreference.setState(preference)
}

let initialized: Promise<void> | undefined
let pending = Promise.resolve()
function enqueue(update: () => Promise<void>): Promise<void> {
  const operation = pending.then(update)
  pending = operation.catch(error => console.warn('[language] Could not apply language preference', error))
  return operation
}

export function initI18n(): Promise<void> {
  if (initialized) return initialized
  const system = window.electron?.system
  initialized = enqueue(async () => applyPreference(normalizeLanguagePreference(await system?.getLanguage?.())))
  const refresh = () => {
    void enqueue(async () => {
      if (useLanguagePreference.getState() === 'system') await applyPreference('system')
    })
  }
  system?.onLanguageChanged?.(value => {
    if (value === null) refresh()
    else void enqueue(() => applyPreference(normalizeLanguagePreference(value)))
  })
  window.addEventListener('languagechange', refresh)
  window.addEventListener('focus', refresh)
  return initialized
}

export async function changeLanguage(preference: LanguagePreference): Promise<void> {
  await initI18n()
  await enqueue(async () => {
    await window.electron?.system?.setLanguage?.(preference)
    await applyPreference(preference)
  })
}

export { DEFAULT_LANGUAGE }
export default i18n
