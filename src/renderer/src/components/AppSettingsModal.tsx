import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bell, BookOpen, Brain, ChartNoAxesCombined, Database, Globe, Monitor, Info, ListFilter, Palette, Puzzle, Settings, ShieldCheck, SlidersHorizontal, SquareTerminal, Users, List, type LucideIcon } from 'lucide-react'
import type { SettingsDestination } from '@/stores/workbench-navigation'
import { GeneralSettingsPanel } from './GeneralSettingsPanel'
import { OPEN_STORAGE_SETTINGS, WorkspaceStoragePanel } from './WorkspaceStoragePanel'
import { AboutSettingsPanel } from './AboutSettingsPanel'
import { TerminalManagerPanel } from './TerminalManagerPanel'
import { NotificationSettingsPanel } from './NotificationSettingsPanel'
import { PersonalMemorySettingsPanel } from './PersonalMemorySettingsPanel'
import { LlmConfigModal } from './LlmConfigModal'
import { ModelCatalogPanel } from './ModelCatalogPanel'
import { AgentSettingsPanel } from './AgentSettingsPanel'
import { UsageStatsPanel } from './UsageStatsPanel'
import { TeamSettingsPanel } from './team/TeamSettingsPanel'
import { SUPERAGENT_SETTINGS_EVENT, SUPERAGENT_SETTINGS_TAB } from './worker-settings-navigation'
import { PluginSettingsPanel } from './plugins/PluginSettingsPanel'
import { PluginSettingsView } from './plugins/PluginSettingsView'
import { installedPluginSettings } from '@/extensions/plugin-settings'
import { refreshPlugins, usePluginSnapshot } from '@/extensions/plugin-runtime'
import type { ExtensionViewId } from '@/extensions/types'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import { PLUGIN_SETTINGS_EVENT } from '@/extensions/plugin-configuration-navigation'
import { useExperimentalStore } from '@/stores/experimental'
import { useI18n } from '@/i18n/useI18n'
import styles from './AppSettingsModal.module.css'
import { LearningButton } from './onboarding/LearningButton'
import { Select, SettingsSurface, Button as SettingsButton } from '@janusx/ui'
import { LocalIntegrationsPanel } from './LocalIntegrationsPanel'
import { ControlSettingsPanel } from './ControlSettingsPanel'

type BuiltinSettingsTab = 'general' | 'appearance' | 'storage' | 'terminal' | 'integrations' | 'plugins' | 'notifications' | 'personal' | 'agent' | 'llm' | 'usage' | 'models' | 'team' | 'about' | 'browser-control' | 'computer-control'
export type SettingsTab = BuiltinSettingsTab | ExtensionViewId

interface AppSettingsModalProps {
  navigationRequest?: SettingsDestination
  isOpen: boolean
  onClose: () => void
  initialTab?: SettingsTab
  initialIntegrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget | null
  pluginAuthorization?: PluginAuthorizationTarget | null
}

// Note: grouped navigation preserves independent feature gates — see .agents/notes/knowledge/assistant-persona-layout.md
const TAB_GROUPS: { id: string; tabs: SettingsTab[] }[] = [
  // Experimental opt-in retired: .agents/notes/workbench/experimental-preview-features.md
  { id: 'usage', tabs: ['usage'] },
  { id: 'application', tabs: ['general', 'appearance', 'terminal', 'integrations', 'plugins', 'notifications', 'storage'] },
  { id: 'control', tabs: ['browser-control', 'computer-control'] },
  { id: 'memory', tabs: ['personal'] },
  { id: 'models', tabs: ['llm', 'models'] },
  { id: 'collaboration', tabs: ['agent', 'team'] },
  { id: 'about', tabs: ['about'] },
]
const TAB_ICONS: Record<BuiltinSettingsTab, LucideIcon> = {
  general: Settings, appearance: Palette, storage: Database, terminal: SquareTerminal, notifications: Bell,
  personal: Brain, llm: SlidersHorizontal,
  models: ListFilter, usage: ChartNoAxesCombined, agent: ShieldCheck,
  team: Users, about: Info,
  plugins: Puzzle, integrations: BookOpen,
  'browser-control': Globe, 'computer-control': Monitor,
}

export function AppSettingsModal({ isOpen, navigationRequest, onClose, initialTab = 'general', initialIntegrationWorkspaceId, pluginConfiguration, pluginAuthorization }: AppSettingsModalProps) {
  const { t } = useI18n('settings')
  const { t: tTeam } = useI18n('team')
  const { t: tKnowledge } = useI18n('knowledge')
  const { t: tCommon } = useI18n('common')
  const { t: tPlugins } = useI18n('plugins')
  const { t: tIntegrations } = useI18n('integrations')
  const { t: tControl } = useI18n('control')
  const { t: tStorage } = useI18n('storage')
  // 「终端管理」文案走 terminal 命名空间：settings.json 有历史编码损坏，不再追加 key。
  const { t: tTerminal } = useI18n('terminal')
  const [selectedTab, setActiveTab] = useState<SettingsTab>(initialTab)
  // 创新开关门控团队页：关闭时 tab 隐藏；正停在 team 页则退回 general，避免悬空态。
  const teamCollabEnabled = useExperimentalStore((s) => s.teamCollab)
  const personaEnabled = useExperimentalStore((s) => s.persona)
  const pluginSnapshot = usePluginSnapshot()
  const pluginPages = useMemo(() => installedPluginSettings(pluginSnapshot), [pluginSnapshot])
  const previousPluginPages = useRef(pluginPages)
  const loadExperimental = useExperimentalStore((s) => s.load)
  const groups = [...TAB_GROUPS, { id: 'extensions', tabs: pluginPages.map(page => page.id) }].map((group) => ({
    ...group,
    tabs: group.tabs.filter((tab) =>
      (tab !== 'team' || teamCollabEnabled) &&
      (tab !== 'personal' || personaEnabled)),
  })).filter((group) => group.tabs.length > 0)
  const tabOrder = groups.flatMap((group) => group.tabs)
  // Note: installation owns plugin settings navigation; see .agents/notes/planning/blueprint-official-plugin.md
  const activeTab = tabOrder.includes(selectedTab) ? selectedTab : selectedTab.startsWith('extension:') ? 'plugins' : 'general'
  const pluginPage = pluginPages.find(page => page.id === activeTab)

  useEffect(() => {
    void loadExperimental()
  }, [loadExperimental])

  useEffect(() => {
    if (isOpen && window.electron?.plugins) void refreshPlugins().catch(() => {})
  }, [isOpen])

  useEffect(() => {
    setActiveTab((prev) => (prev === 'team' && !teamCollabEnabled || prev === 'personal' && !personaEnabled) ? 'general' : prev)
  }, [teamCollabEnabled, personaEnabled])

  useEffect(() => {
    if (previousPluginPages.current.some(page => page.id === selectedTab) && !pluginPages.some(page => page.id === selectedTab)) setActiveTab('plugins')
    previousPluginPages.current = pluginPages
  }, [selectedTab, pluginPages])

  useEffect(() => {
    if (isOpen) setActiveTab(initialTab)
  }, [isOpen, initialTab, navigationRequest, pluginConfiguration, pluginAuthorization])

  useEffect(() => {
    const open = (event: Event) => {
      const id: unknown = (event as CustomEvent).detail
      if (isOpen && pluginPages.some(page => page.id === id && page.enabled)) setActiveTab(id as ExtensionViewId)
    }
    const openWorkerSettings = () => { if (isOpen) setActiveTab(SUPERAGENT_SETTINGS_TAB) }
    window.addEventListener(PLUGIN_SETTINGS_EVENT, open)
    window.addEventListener(SUPERAGENT_SETTINGS_EVENT, openWorkerSettings)
    return () => {
      window.removeEventListener(PLUGIN_SETTINGS_EVENT, open)
      window.removeEventListener(SUPERAGENT_SETTINGS_EVENT, openWorkerSettings)
    }
  }, [isOpen, pluginPages])

  useEffect(() => {
    const open = () => { if (isOpen) setActiveTab('storage') }
    window.addEventListener(OPEN_STORAGE_SETTINGS, open)
    return () => window.removeEventListener(OPEN_STORAGE_SETTINGS, open)
  }, [isOpen])

  const panelRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (!isOpen) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const panel = panelRef.current
    panel?.focus({ preventScroll: true })
    return () => {
      if (!panel?.contains(document.activeElement) && document.activeElement !== document.body) return
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return
        const trigger = document.querySelector<HTMLElement>('[data-settings-trigger]')
        const target = previous?.isConnected && !previous.closest('[inert]') ? previous : trigger
        target?.focus({ preventScroll: true })
      })
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    // A nested picker or dialog receives the first Escape, including portalled controls.
    let nested = false
    const capture = (event: KeyboardEvent) => {
      if (event.key === 'Escape') nested = Array.from(document.querySelectorAll<HTMLElement>(
        'dialog[open], [role="dialog"], [role="listbox"], [role="menu"], [aria-haspopup][aria-expanded="true"]',
      )).some(el => el.checkVisibility({ visibilityProperty: true }) && !el.closest('[inert]'))
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing && !nested) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', capture, true)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('keydown', capture, true); window.removeEventListener('keydown', escape) }
  }, [isOpen, onClose])
  if (!isOpen) return null

  // team 页文案走 team 命名空间（settings.json 存在历史编码损坏，不再追加 key）。
  const builtinTabNav = (tab: BuiltinSettingsTab) => tab === 'appearance' || tab === 'storage' ? tStorage(`navigation.${tab}.title`) :
    tab === 'browser-control' ? tControl('browser.nav') : tab === 'computer-control' ? tControl('computer.nav') : tab === 'integrations' ? tIntegrations('title') : tab === 'plugins' ? tPlugins('plugins:nav') : tab === 'personal' ? tKnowledge('knowledge:memorySettings.title') : tab === 'team'
      ? tTeam('team:settingsTab.nav')
      : tab === 'terminal'
        ? tTerminal('terminal:shellSettings.nav')
        : t(`settings:tab.${tab}.nav`)
  const tabNav = (tab: SettingsTab) => pluginPages.find(page => page.id === tab)?.title ?? builtinTabNav(tab as BuiltinSettingsTab)
  const getTabTitle = (tab: SettingsTab) => {
    switch (tab) {
      case 'appearance':
      case 'storage': return tStorage(`navigation.${tab}.title`)
      case 'browser-control': return tControl('browser.title')
      case 'computer-control': return tControl('computer.title')
      case 'integrations': return tIntegrations('title')
      case 'plugins': return tPlugins('plugins:title')
      case 'personal': return tKnowledge('knowledge:memorySettings.title')
      case 'team': return tTeam('team:settingsTab.title')
      case 'terminal': return tTerminal('terminal:shellSettings.title')
      default: return t(`settings:tab.${tab}.title`)
    }
  }
  const title = pluginPage?.title ?? getTabTitle(activeTab)

  const groupLabel = (id: string) => {
    if (id === 'usage' || id === 'about') return tabNav(id)
    if (id === 'control') return tControl('group')
    if (id === 'extensions') return tPlugins('plugins:settingsPages')
    return t(`settings:groups.${id}`)
  }

  return (
    <section id="workbench-settings" data-workbench-settings ref={panelRef} tabIndex={-1}
      aria-label={tCommon('common:titlebar.settings')} className={styles.panel}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <span className={styles.brandTitle}>{tCommon('common:titlebar.settings')}</span>
        </div>
        <div className={styles.mobileCategories}>
          <Select role="combobox" prefix={<List size={14} />} ariaLabel={tCommon('common:navigation.categories')}
            value={activeTab} options={tabOrder.map(tab => ({ value: tab, label: tabNav(tab) }))}
            onChange={tab => setActiveTab(tab as SettingsTab)} />
        </div>
        <nav className={styles.navigation} aria-label={t('settings:brand')}>
          {groups.map((group) => (
            <section key={group.id} className={`${styles.navGroup} ${group.id === 'about' ? styles.aboutGroup : ''}`} aria-label={groupLabel(group.id)}>
              {group.id !== 'about' && group.id !== 'usage' && <h3 className={styles.groupTitle}>{groupLabel(group.id)}</h3>}
              <div className={styles.groupItems}>
                {group.tabs.map((tab) => {
                  const Icon = TAB_ICONS[tab as BuiltinSettingsTab] ?? Puzzle
                  return (
                    <SettingsButton variant="plain"
                      key={tab}
                      type="button"
                      data-tab={tab}
                      className={`${styles.tabButton} ${activeTab === tab ? styles.tabButtonActive : ''}`}
                      aria-current={activeTab === tab ? 'page' : undefined}
                      onClick={() => setActiveTab(tab)}
                    >
                      <Icon size={16} strokeWidth={1.7} aria-hidden="true" className={styles.tabIcon} />
                      <span className={styles.tabLabel}>{tabNav(tab)}</span>
                    </SettingsButton>
                  )
                })}
              </div>
            </section>
          ))}
        </nav>
        {/* Note: .agents/notes/workbench/first-run-learning.md — keep learning outside scrolling navigation. */}
        <div className={styles.sidebarFooter}>
          <LearningButton variant="settings" onOpen={onClose} />
        </div>
      </aside>

      <section className={styles.content}>
        <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
        </header>

        <SettingsSurface as="main" className={`${styles.body} ${pluginPage ? styles.pluginBody : ''}`}>
          {pluginPage && <PluginSettingsView page={pluginPage} active={isOpen} onManage={() => setActiveTab('plugins')} />}
          {activeTab === 'general' && <GeneralSettingsPanel />}
          {activeTab === 'appearance' && <GeneralSettingsPanel view="appearance" />}
          {activeTab === 'storage' && <WorkspaceStoragePanel />}
          {activeTab === 'browser-control' && <ControlSettingsPanel key="browser" kind="browser" onManageIntegrations={() => setActiveTab('integrations')} />}
          {activeTab === 'computer-control' && <ControlSettingsPanel key="computer" kind="computer" />}
          {activeTab === 'integrations' && <LocalIntegrationsPanel key={initialIntegrationWorkspaceId ?? 'user'} initialWorkspaceId={initialIntegrationWorkspaceId} onManagePlugins={() => setActiveTab('plugins')} />}
          {activeTab === 'about' && <AboutSettingsPanel />}
          {activeTab === 'terminal' && <TerminalManagerPanel />}
          {activeTab === 'plugins' && <PluginSettingsPanel configurationTarget={pluginConfiguration} authorizationTarget={pluginAuthorization} onOpened={onClose} />}
          {activeTab === 'notifications' && <NotificationSettingsPanel />}
          {activeTab === 'personal' && <PersonalMemorySettingsPanel />}
          {activeTab === 'agent' && <AgentSettingsPanel />}
          {activeTab === 'llm' && <LlmConfigModal embedded />}
          {activeTab === 'usage' && <UsageStatsPanel embedded />}
          {activeTab === 'models' && <ModelCatalogPanel />}
          {activeTab === 'team' && <TeamSettingsPanel />}
        </SettingsSurface>
      </section>
    </section>
  )
}
