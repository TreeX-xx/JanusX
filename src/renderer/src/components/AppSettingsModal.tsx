import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, BookOpen, ChartNoAxesCombined, Database, Globe, Monitor, Info, ListFilter, Palette, Puzzle, Settings, ShieldCheck, SlidersHorizontal, SquareTerminal, Users, List, type LucideIcon } from 'lucide-react'
import { useWorkbenchPageFocus } from '@/hooks/useWorkbenchPageFocus'
import type { SettingsDestination } from '@/stores/workbench-navigation'
import { OPEN_STORAGE_SETTINGS, WorkspaceStoragePanel } from './WorkspaceStoragePanel'
import { SUPERAGENT_SETTINGS_EVENT, SUPERAGENT_SETTINGS_TAB } from './worker-settings-navigation'
import { installedPluginSettings } from '@/extensions/plugin-settings'
import { ensurePluginSnapshot, usePluginSnapshot } from '@/extensions/plugin-runtime'
import { PluginSettingsView, RetainedPluginSettings } from './plugins/PluginSettingsView'
import type { ExtensionViewId } from '@/extensions/types'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import { PLUGIN_SETTINGS_EVENT } from '@/extensions/plugin-configuration-navigation'
import { useExperimentalStore } from '@/stores/experimental'
import { useI18n } from '@/i18n/useI18n'
import '@janusx/ui/settings-page.css'
import styles from './AppSettingsModal.module.css'
import { LearningButton } from './onboarding/LearningButton'
import { ScrollArea, Select, SettingsLoading, Button as SettingsButton } from '@janusx/ui'

const TerminalManagerPanel = lazy(() => import('./TerminalManagerPanel').then(m => ({ default: m.TerminalManagerPanel })))
const LlmConfigModal = lazy(() => import('./LlmConfigModal').then(m => ({ default: m.LlmConfigModal })))
const SuperAgentEngineSettings = lazy(() => import('./SuperAgentEngineSettings').then(m => ({ default: m.SuperAgentEngineSettings })))
const ModelCatalogPanel = lazy(() => import('./ModelCatalogPanel').then(m => ({ default: m.ModelCatalogPanel })))
const UsageStatsPanel = lazy(() => import('./UsageStatsPanel').then(m => ({ default: m.UsageStatsPanel })))
const PluginSettingsPanel = lazy(() => import('./plugins/PluginSettingsPanel').then(m => ({ default: m.PluginSettingsPanel })))
const LocalIntegrationsPanel = lazy(() => import('./LocalIntegrationsPanel').then(m => ({ default: m.LocalIntegrationsPanel })))
const TeamSettingsPanel = lazy(() => import('./team/TeamSettingsPanel').then(m => ({ default: m.TeamSettingsPanel })))
const ControlSettingsPanel = lazy(() => import('./ControlSettingsPanel').then(m => ({ default: m.ControlSettingsPanel })))
const NotificationSettingsPanel = lazy(() => import('./NotificationSettingsPanel').then(m => ({ default: m.NotificationSettingsPanel })))
const AgentSettingsPanel = lazy(() => import('./AgentSettingsPanel').then(m => ({ default: m.AgentSettingsPanel })))
const AboutSettingsPanel = lazy(() => import('./AboutSettingsPanel').then(m => ({ default: m.AboutSettingsPanel })))
const GeneralSettingsPanel = lazy(() => import('./GeneralSettingsPanel').then(m => ({ default: m.GeneralSettingsPanel })))

type BuiltinSettingsTab = 'general' | 'appearance' | 'storage' | 'terminal' | 'integrations' | 'plugins' | 'notifications' | 'agent' | 'llm' | 'usage' | 'models' | 'team' | 'about' | 'browser-control' | 'computer-control'
export type SettingsTab = BuiltinSettingsTab | ExtensionViewId | 'personal'

interface AppSettingsModalProps {
  navigationRequest?: SettingsDestination
  isOpen: boolean
  onClose: () => void
  initialTab?: SettingsTab
  initialIntegrationWorkspaceId?: string
  pluginConfiguration?: PluginConfigurationTarget | null
  pluginAuthorization?: PluginAuthorizationTarget | null
}

// grouped navigation preserves independent feature gates — see weave:knowledge-assistant
const TAB_GROUPS: { id: string; tabs: SettingsTab[] }[] = [
  // Experimental opt-in retired: weave:workbench-appearance-experiments
  { id: 'models', tabs: ['usage', 'llm', 'models'] },
  { id: 'application', tabs: ['general', 'appearance', 'terminal', 'integrations', 'plugins', 'notifications', 'storage'] },
  { id: 'control', tabs: ['browser-control', 'computer-control'] },
  { id: 'collaboration', tabs: ['agent', 'team'] },
  { id: 'about', tabs: ['about'] },
]
const TAB_ICONS: Record<BuiltinSettingsTab, LucideIcon> = {
  general: Settings, appearance: Palette, storage: Database, terminal: SquareTerminal, notifications: Bell,
  llm: SlidersHorizontal,
  models: ListFilter, usage: ChartNoAxesCombined, agent: ShieldCheck,
  team: Users, about: Info,
  plugins: Puzzle, integrations: BookOpen,
  'browser-control': Globe, 'computer-control': Monitor,
}

export function AppSettingsModal({ isOpen, navigationRequest, onClose, initialTab = 'general', initialIntegrationWorkspaceId, pluginConfiguration, pluginAuthorization }: AppSettingsModalProps) {
  const { t } = useI18n('settings')
  const { t: tLlm } = useI18n('llm')
  const { t: tTeam } = useI18n('team')
  const { t: tCommon } = useI18n('common')
  const { t: tPlugins } = useI18n('plugins')
  const { t: tIntegrations } = useI18n('integrations')
  const { t: tControl } = useI18n('control')
  const { t: tStorage } = useI18n('storage')
  // 「终端管理」文案走 terminal 命名空间：settings.json 有历史编码损坏，不再追加 key。
  const { t: tTerminal } = useI18n('terminal')
  const [selectedTab, setActiveTab] = useState<SettingsTab>(initialTab)
  const [superAgentSection, setSuperAgentSection] = useState(navigationRequest?.superAgentSection ?? 'engine')
  // 创新开关门控团队页：关闭时 tab 隐藏；正停在 team 页则退回 general，避免悬空态。
  const teamCollabEnabled = useExperimentalStore((s) => s.teamCollab)
  const pluginSnapshot = usePluginSnapshot()
  const pluginPages = useMemo(() => installedPluginSettings(pluginSnapshot), [pluginSnapshot])
  const previousPluginPages = useRef(pluginPages)
  const loadExperimental = useExperimentalStore((s) => s.load)
  const groups = [...TAB_GROUPS, { id: 'extensions', tabs: pluginPages.map(page => page.id) }].map((group) => ({
    ...group,
    tabs: group.tabs.filter((tab) =>
      (tab !== 'team' || teamCollabEnabled)),
  })).filter((group) => group.tabs.length > 0)
  const tabOrder = groups.flatMap((group) => group.tabs)
  // installation owns plugin settings navigation; see weave:blueprint-install
  const activeTab = selectedTab === 'personal' ? (pluginPages.find(page => page.id === 'extension:official.personal-profile/settings')?.id ?? 'plugins') : tabOrder.includes(selectedTab) ? selectedTab : selectedTab.startsWith('extension:') ? 'plugins' : 'general'
  const pluginPage = pluginPages.find(page => page.id === activeTab)
  const superAgentSettings = activeTab === SUPERAGENT_SETTINGS_TAB && pluginPage?.enabled
  const showEngine = superAgentSettings && superAgentSection === 'engine'
  const activePluginView = pluginPage?.enabled && !showEngine ? pluginPage : undefined

  useEffect(() => {
    if (isOpen && window.electron?.plugins) void ensurePluginSnapshot().catch(() => {})
  }, [isOpen])

  useEffect(() => {
    void loadExperimental()
  }, [loadExperimental])

  useEffect(() => {
    setActiveTab((prev) => (prev === 'team' && !teamCollabEnabled) ? 'general' : prev)
  }, [teamCollabEnabled])

  useEffect(() => {
    if (previousPluginPages.current.some(page => page.id === selectedTab) && !pluginPages.some(page => page.id === selectedTab)) setActiveTab('plugins')
    previousPluginPages.current = pluginPages
  }, [selectedTab, pluginPages])

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab)
      setSuperAgentSection(navigationRequest?.superAgentSection ?? 'engine')
    }
  }, [isOpen, initialTab, navigationRequest, pluginConfiguration, pluginAuthorization])

  useEffect(() => {
    if (selectedTab !== SUPERAGENT_SETTINGS_TAB) setSuperAgentSection('engine')
  }, [selectedTab])

  useEffect(() => {
    const open = (event: Event) => {
      const id: unknown = (event as CustomEvent).detail
      if (isOpen && pluginPages.some(page => page.id === id && page.enabled)) setActiveTab(id as ExtensionViewId)
    }
    const openWorkerSettings = () => {
      if (isOpen) {
        setSuperAgentSection('workers')
        setActiveTab(SUPERAGENT_SETTINGS_TAB)
      }
    }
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

  const panelRef = useWorkbenchPageFocus(isOpen, onClose, '[data-settings-trigger]')
  if (!isOpen) return null

  // team 页文案走 team 命名空间（settings.json 存在历史编码损坏，不再追加 key）。
  const builtinTabNav = (tab: BuiltinSettingsTab) => tab === 'appearance' || tab === 'storage' ? tStorage(`navigation.${tab}.title`) :
    tab === 'browser-control' ? tControl('browser.nav') : tab === 'computer-control' ? tControl('computer.nav') : tab === 'integrations' ? tIntegrations('title') : tab === 'plugins' ? tPlugins('plugins:nav') : tab === 'team'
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
      case 'team': return tTeam('team:settingsTab.title')
      case 'terminal': return tTerminal('terminal:shellSettings.title')
      default: return t(`settings:tab.${tab}.title`)
    }
  }
  const title = pluginPage?.title ?? getTabTitle(activeTab)

  const groupLabel = (id: string) => {
    if (id === 'about') return tabNav(id)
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
        <ScrollArea as="nav" className={styles.navigation} aria-label={t('settings:brand')}>
          {groups.map((group) => (
            <section key={group.id} className={`${styles.navGroup} ${group.id === 'about' ? styles.aboutGroup : ''}`} aria-label={groupLabel(group.id)}>
              {group.id !== 'about' && <h3 className={styles.groupTitle}>{groupLabel(group.id)}</h3>}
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
        </ScrollArea>
        {/* weave:workbench-appearance-onboarding — keep learning outside scrolling navigation. */}
        <div className={styles.sidebarFooter}>
          <LearningButton variant="settings" onOpen={onClose} />
        </div>
      </aside>

      <section className={styles.content}>
        {activeTab !== 'plugins' && <header className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          {superAgentSettings && (
            <div role="group" aria-label={title} className={styles.superAgentSections}>
              {(['engine', 'workers'] as const).map(section =>
                <SettingsButton key={section} type="button" variant="tab" aria-pressed={superAgentSection === section}
                  onClick={() => setSuperAgentSection(section)}>
                  {section === 'engine' ? tLlm('llm:configuration.coordinator') : tLlm('llm:configuration.workers')}
                </SettingsButton>)}
            </div>
          )}
        </header>}

        <ScrollArea as="main" axis={activePluginView ? 'layout' : 'both'} data-jx-surface="settings" data-jx-settings-scroll={activePluginView ? undefined : ''}
          className={`${styles.body} ${activeTab === 'plugins' ? styles.pluginManagerBody : ''} ${activePluginView ? styles.pluginBody : ''}`}>
          <Suspense fallback={<SettingsLoading label={tCommon('common:status.loading')} />}>
            {pluginPage && !pluginPage.enabled && <PluginSettingsView page={pluginPage} active onManage={() => setActiveTab('plugins')} />}
            {activeTab === 'general' && <GeneralSettingsPanel />}
            {activeTab === 'appearance' && <GeneralSettingsPanel view="appearance" />}
            {activeTab === 'storage' && <WorkspaceStoragePanel />}
            {activeTab === 'browser-control' && <ControlSettingsPanel key="browser" kind="browser" onManageIntegrations={() => setActiveTab('integrations')} />}
            {activeTab === 'computer-control' && <ControlSettingsPanel key="computer" kind="computer" />}
            {activeTab === 'integrations' && <LocalIntegrationsPanel key={initialIntegrationWorkspaceId ?? 'user'} initialWorkspaceId={initialIntegrationWorkspaceId} onManagePlugins={() => setActiveTab('plugins')} />}
            {activeTab === 'about' && <AboutSettingsPanel />}
            {activeTab === 'terminal' && <TerminalManagerPanel />}
            {activeTab === 'plugins' && <PluginSettingsPanel configurationTarget={pluginConfiguration} authorizationTarget={pluginAuthorization} onOpened={onClose} />}
            {activeTab === 'notifications' && <NotificationSettingsPanel openRemotePlugin={() =>
              setActiveTab(pluginPages.find(page => page.id === 'extension:official.feishu/settings')?.id ?? 'plugins')} />}
            {activeTab === 'agent' && <AgentSettingsPanel />}
            {activeTab === 'llm' && <LlmConfigModal embedded />}
            {showEngine && <SuperAgentEngineSettings />}
            {activeTab === 'usage' && <UsageStatsPanel embedded />}
            {activeTab === 'models' && <ModelCatalogPanel />}
            {activeTab === 'team' && <TeamSettingsPanel />}
          </Suspense>
          <RetainedPluginSettings pages={pluginPages} current={activePluginView} />
        </ScrollArea>
      </section>
    </section>
  )
}
