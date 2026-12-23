import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ComposerChoice } from './ComposerOptions'

interface Preferences { favorites: string[]; recent: string[] }
const empty: Preferences = { favorites: [], recent: [] }
const usePreferences = create<Record<string, Preferences>>()(persist(() => ({}), {
  name: 'janusx-model-picker',
  merge: saved => {
    const clean: Record<string, Preferences> = {}
    for (const [engine, value] of Object.entries(saved ?? {})) {
      if (Array.isArray(value?.favorites) && Array.isArray(value?.recent)) {
        clean[engine] = { favorites: value.favorites.filter((id: unknown) => typeof id === 'string'),
          recent: value.recent.filter((id: unknown) => typeof id === 'string').slice(0, 8) }
      }
    }
    return clean
  },
}))

// Native model IDs already include the channel. Janus uses the provider/model pair.
export function rememberModel(engine: string, id: string) {
  usePreferences.setState(state => {
    const prefs = state[engine] ?? empty
    return { [engine]: { ...prefs, recent: [id, ...prefs.recent.filter(key => key !== id)].slice(0, 8) } }
  })
}

export function matchesModel(option: ComposerChoice, query: string) {
  const text = [option.id, option.label, option.title, option.description, option.provider?.name,
    option.provider?.id, option.provider?.id === 'opencode' ? 'zen' : ''].join(' ').toLowerCase()
  return query.toLowerCase().trim().split(/\s+/).every(word => text.includes(word))
}

// Only classify recognizable model names. A gateway's name says nothing about its models.
function familyOf(option: ComposerChoice) {
  const model = (option.title ?? option.label).split('\n')[0].split('/').pop() ?? ''
  if (/^(gpt|chatgpt|codex|o[134])([-.\s]|$)/i.test(model)) return 'OpenAI'
  if (/^claude([-\s]|$)/i.test(model)) return 'Anthropic'
  if (/^gemini([-\s]|$)/i.test(model)) return 'Google'
  if (/^deepseek([-\s]|$)/i.test(model)) return 'DeepSeek'
  if (/^qwen(\d|[-\s]|$)/i.test(model)) return 'Qwen'
  return ''
}

// Keep native filter values intact even when a custom gateway uses a reserved name.
function filterKey(name: string, providers: Map<string, unknown>) {
  while (providers.has(name)) name = ':' + name
  return name
}

export function useModelPicker(engine: string, models: ComposerChoice[], query: string, open: boolean, session?: string) {
  const { t } = useTranslation('terminal')
  const prefs = usePreferences(state => open ? state[engine] ?? empty : empty)
  const [filter, setFilter] = useState('')
  const [collapsed, setCollapsed] = useState<string[]>([])
  // Starring a row should not move the target under the pointer.
  const [initialFavorites, setInitialFavorites] = useState<string[] | null>(null)
  useEffect(() => {
    setFilter('')
    setCollapsed(old => old.length ? [] : old)
    setInitialFavorites(null)
  }, [open, engine, session])
  const byId = new Map(models.map(model => [model.id, model]))
  const available = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? [])
  const recent = available(prefs.recent)
  const favorites = available(prefs.favorites)
  const providers = new Map<string, { id: string; name: string; count: number }>()
  for (const { provider } of models) {
    if (!provider) continue
    const entry = providers.get(provider.id)
    if (entry) entry.count++
    else providers.set(provider.id, { ...provider, count: 1 })
  }
  const favoritesKey = filterKey(':favorites', providers)
  const recentKey = filterKey(':recent', providers)
  const filters = [
    { id: '', name: t('conversation.allModels'), count: models.length },
    { id: favoritesKey, name: t('conversation.favoriteModels'), count: favorites.length },
    { id: recentKey, name: t('conversation.recentModels'), count: recent.length },
    ...providers.size > 1 ? providers.values() : [],
  ]
  const value = filters.some(item => item.id === filter) ? filter : ''
  const source = value === favoritesKey ? favorites : value === recentKey ? recent
    : value ? models.filter(option => option.provider?.id === value) : models
  const searching = Boolean(query.trim())
  let options = searching ? source.filter(option => matchesModel(option, query)) : source
  const groups: { name: string; count: number; folded: boolean; start: number; rows: ComposerChoice[] }[] = []
  if (!searching && (providers.has(value) || (!value && providers.size <= 1)) && source.length >= 6) {
    const families = new Map<string, ComposerChoice[]>()
    for (const row of source) {
      const family = familyOf(row) || t('conversation.otherModels')
      if (!families.has(family)) families.set(family, [])
      families.get(family)!.push(row)
    }
    if (families.size > 1) {
      options = []
      for (const [name, rows] of families) {
        const folded = collapsed.includes(name)
        groups.push({ name, folded, count: rows.length, start: options.length, rows: folded ? [] : rows })
        if (!folded) options.push(...rows)
      }
    }
  }
  if (!searching && !value && !groups.length) {
    const pinned = initialFavorites ? available(initialFavorites) : favorites
    if (pinned.length || recent.length) {
      const first = new Set([...models.filter(row => row.selected), ...pinned, ...recent])
      options = [...first, ...models.filter(row => !first.has(row))]
    }
  }
  return {
    options, filters, value, groups, multiple: providers.size > 1,
    singleProvider: providers.has(value) || providers.size === 1, favorites: new Set(favorites.map(row => row.id)),
    providerLabel: t('conversation.modelProvider'), wide: providers.size > 1 || models.length >= 8,
    changeFilter(id: string) { setFilter(id); setCollapsed([]) },
    toggleGroup(name: string) { setCollapsed(old => old.includes(name) ? old.filter(key => key !== name) : [...old, name]) },
    toggleFavorite(id: string) {
      setInitialFavorites(old => old ?? prefs.favorites)
      const next = prefs.favorites.includes(id) ? prefs.favorites.filter(key => key !== id) : [...prefs.favorites, id]
      usePreferences.setState({ [engine]: { ...prefs, favorites: next } })
    },
  }
}

export type ModelPicker = ReturnType<typeof useModelPicker>
