import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import i18n from 'i18next'
import { initReactI18next, useTranslation } from 'react-i18next'
import { connectPlugin, type JsonValue } from '@janusx/plugin-sdk'
import { profileViewMethods, type ProfileViewAPI } from '../../../src/shared/personal-profile-plugin'
import { bindProfileView } from '@/services/personal-profile-api'
import { UserPersonaTool } from '@/components/knowledge/UserPersonaTool'
import { MemoryReviewTool } from '@/components/knowledge/MemoryReviewTool'
import { PersonalMemorySettingsPanel } from '@/components/PersonalMemorySettingsPanel'
import en from '../locales/en.json'
import zh from '../locales/zh-CN.json'
import '@janusx/plugin-sdk/theme.css'
import './view.css'

type Page = 'profile' | 'review' | 'settings'
function ProfileView({ location }: { location: string }) {
  const { t } = useTranslation('knowledge')
  const [page, setPage] = useState<Page>(location === 'settings' ? 'settings' : 'profile')
  const expanded = location === 'profile'
  return <main className="profile-view" data-location={location}>
    {location !== 'settings' && <nav aria-label={t('domains.personal')}>
      {(['profile', 'review', ...(expanded ? ['settings' as const] : [])] as const).map(item =>
        <button key={item} type="button" aria-pressed={page === item} onClick={() => setPage(item)}>{t('domains.' + item)}</button>)}
    </nav>}
    <section className="profile-content" key={page} data-jx-settings-scroll={location === 'settings' ? '' : undefined}>
      {page === 'profile' && <UserPersonaTool active expanded={expanded} onOpenReview={() => setPage('review')} />}
      {page === 'review' && <MemoryReviewTool active expanded={expanded} />}
      {page === 'settings' && <PersonalMemorySettingsPanel />}
    </section>
  </main>
}

async function start() {
  const api = await connectPlugin()
  const info = await api.app.getInfo()
  const normalize = (locale: string) => locale.startsWith('zh') ? 'zh-CN' : 'en'
  await i18n.use(initReactI18next).init({ lng: normalize(info.locale), fallbackLng: 'en', defaultNS: 'knowledge',
    resources: { en: { knowledge: en, common: { select: { empty: 'No options' } } }, 'zh-CN': { knowledge: zh, common: { select: { empty: '无选项' } } } },
    interpolation: { escapeValue: false } })
  const methods = Object.entries(profileViewMethods).map(([key, method]) => [key, async (input?: unknown) => {
    const result = await api.native.call({ method, input: JSON.parse(JSON.stringify(input ?? null)) as JsonValue }) as { ok: boolean; value?: JsonValue; error?: string }
    if (!result.ok) throw new Error(result.error)
    return result.value
  }])
  bindProfileView(Object.fromEntries(methods) as ProfileViewAPI)
  const applyTheme = (theme: typeof info.theme) => {
    document.documentElement.dataset.theme = theme.id
    for (const [key, token] of Object.entries(theme.tokens)) if (/^--[a-z0-9-]+$/i.test(key)) document.documentElement.style.setProperty(key, token)
  }
  applyTheme(info.theme)
  document.documentElement.lang = normalize(info.locale)
  await api.context.subscribe(event => {
    if (event.theme) applyTheme(event.theme)
    if (event.locale) { document.documentElement.lang = normalize(event.locale); void i18n.changeLanguage(normalize(event.locale)) }
  })
  createRoot(document.getElementById('root')!).render(<ProfileView location={document.body.dataset.view ?? 'profile'} />)
}
void start().catch(() => { document.getElementById('root')!.textContent = navigator.language.startsWith('zh') ? '个人画像连接失败，请重新打开。' : 'Could not connect to Personal Profile. Reopen the view to retry.' })
