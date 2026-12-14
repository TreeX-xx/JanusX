import { Button as SettingsButton, Input as SettingsInput, InputGroup } from '@janusx/ui'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { BookOpen, Check, ChevronDown, PackageSearch, Plus, RefreshCw, Search } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { pluginRequest, refreshPlugins, usePluginSnapshot } from '@/extensions/plugin-runtime'
import styles from './PluginSettingsPanel.module.css'
import { PluginCatalogFeature, hasPluginFeature } from './PluginCatalogFeature'
import { hasPluginUpdate } from './catalog-update'
import type { InstalledPlugin, PluginCatalogEntry } from '../../../../shared/ipc/plugins'
import { PluginIcon } from './PluginIcon'
import { PluginCatalogDetail } from './PluginCatalogDetail'

export function PluginDistributionError({ code }: { code?: string }) {
  const { t } = useI18n('plugins')
  if (!code) return null
  const message = ['INVALID_SIGNATURE', 'INVALID_PACKAGE'].includes(code) ? t('plugins:downloadInvalid')
    : code === 'INCOMPATIBLE_PLUGIN' ? t('plugins:incompatible')
    : ['CATALOG_EXPIRED', 'CATALOG_ROLLBACK'].includes(code) ? t('plugins:catalogStale')
    : code === 'UPDATE_CHANGED' ? t('plugins:updateChanged')
    : code === 'INSTALLATION_CANCELLED' ? t('plugins:downloadCancelled')
    : code === 'DOWNLOAD_NOT_FOUND' ? t('plugins:downloadNotFound')
    : code === 'DISTRIBUTION_NOT_CONFIGURED' ? t('plugins:catalogNotConfigured') : t('plugins:downloadFailed')
  return <p role="status" className={styles.error}>{message} <small>({code})</small></p>
}

type CatalogProps = Pick<ComponentProps<typeof PluginCatalogDetail>, 'onAuthorize' | 'onUninstall' | 'onManage' | 'onOpened' | 'children'> & {
  onNavigate(): void
  targetId?: string
  onUpdate(record: InstalledPlugin, entry: PluginCatalogEntry): void
  pending: boolean
}

export function PluginCatalog({ onNavigate, pending, onUpdate, onAuthorize, targetId, ...detailActions }: CatalogProps) {
  const { t } = useI18n('plugins')
  const snapshot = usePluginSnapshot()
  const distribution = snapshot.distribution
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [featuredId, setFeaturedId] = useState<string>()
  const [guideOpen, setGuideOpen] = useState(false)
  const [closedGroups, setClosedGroups] = useState<string[]>([])
  const [reviewAfterInstall, setReviewAfterInstall] = useState<string>()
  const returnFocusId = useRef<string>()
  const searchField = useRef<HTMLInputElement>(null)
  const search = query.trim().toLocaleLowerCase()
  const summary = (id: string, fallback: string) => id.startsWith('official.')
    ? t('plugins:catalogSummary.' + id.slice('official.'.length), { defaultValue: fallback }) : fallback
  const entries = distribution?.entries.filter(entry => [entry.name, entry.description, entry.publisher, entry.id, summary(entry.id, entry.description)]
    .some(value => value.toLocaleLowerCase().includes(search))) ?? []
  const selected = distribution?.entries.find(entry => entry.id === selectedId)
  const located = useRef<string>()
  useEffect(() => {
    if (!targetId || located.current === targetId) return
    setQuery(targetId)
    if (distribution?.entries.some(entry => entry.id === targetId)) {
      located.current = targetId
      returnFocusId.current = 'plugin-catalog-' + targetId
      setSelectedId(targetId)
    }
  }, [targetId, distribution?.entries])
  const operation = distribution?.operation
  const locked = pending || busy || Boolean(operation)
  const openDetail = (id: string, trigger: HTMLButtonElement) => {
    onNavigate()
    setReviewAfterInstall(undefined)
    returnFocusId.current = trigger.id
    setSelectedId(id)
  }
  useLayoutEffect(() => {
    if (selected || !returnFocusId.current) return
    const trigger = document.getElementById(returnFocusId.current) ?? searchField.current
    trigger?.focus()
    returnFocusId.current = undefined
    // A catalog refresh can withdraw the open release.
    if (selectedId) setSelectedId(undefined)
  }, [selected, selectedId])
  const closeDetail = () => {
    setReviewAfterInstall(undefined)
    onNavigate()
    setSelectedId(undefined)
  }
  const loaded = useRef(false)
  const refresh = async () => {
    setBusy(true); setFailure('')
    try { await pluginRequest({ type: 'catalogRefresh' }) }
    catch (cause) { setFailure(cause instanceof Error ? cause.message : 'CATALOG_UNAVAILABLE') }
    finally { await refreshPlugins().catch(() => {}); setBusy(false) }
  }
  useEffect(() => {
    if (loaded.current || !distribution?.configured) return
    loaded.current = true
    void refresh()
  }, [distribution?.configured])
  const install = async (id: string) => {
    setBusy(true); setFailure('')
    setReviewAfterInstall(id)
    try { await pluginRequest({ type: 'installOfficial', id }) }
    catch (cause) {
      setReviewAfterInstall(undefined)
      setFailure(cause instanceof Error ? cause.message : 'INSTALLATION_FAILED')
    }
    finally { await refreshPlugins().catch(() => {}); setBusy(false) }
  }
  const installed = snapshot.plugins.find(plugin => plugin.manifest.id === selected?.id)
  useEffect(() => {
    if (busy || !reviewAfterInstall || reviewAfterInstall !== selected?.id || !installed || installed.enabled) return
    setReviewAfterInstall(undefined)
    onAuthorize(installed)
  }, [busy, reviewAfterInstall, selected?.id, installed, onAuthorize])

  // Catalog categories: .agents/notes/plugins/plugin-contract-v1.md
  const groupOf = (id: string) => {
    if ([
      'official.blueprint', 'official.superagent', 'official.personal-profile',
      'official.roundtable', 'official.workflowx', 'official.automations',
    ].includes(id)) return 'collaborationPlugins'
    if ([
      'official.cpa', 'official.docker', 'official.figma', 'official.mermaid', 'official.notion', 'official.feishu', 'official.repository',
    ].includes(id)) return 'integrationPlugins'
    return 'otherPlugins'
  }
  const groups = search ? ['searchResults'] : ['collaborationPlugins', 'integrationPlugins', 'otherPlugins']
  return <>
    {!selected && <div className={styles.hubTools}>
      <InputGroup as="label" className={styles.search}><Search size={15} aria-hidden="true" />
        <SettingsInput ref={searchField} type="search" aria-label={t('plugins:searchCatalog')} placeholder={t('plugins:searchShort')}
          value={query} onChange={event => setQuery(event.target.value)} />
      </InputGroup>
      <SettingsButton variant="ghost" size="icon" title={t('plugins:refreshCatalog')} aria-label={t('plugins:refreshCatalog')} disabled={locked || !distribution?.configured} onClick={() => { void refresh() }}><RefreshCw size={15} aria-hidden="true" /></SettingsButton>
    </div>}
    <div className={styles.catalogBrowse} data-plugin-catalog role="tabpanel" id="plugin-panel-discover" aria-labelledby="plugin-tab-discover" onKeyDown={event => {
      if (selected && event.key === 'Escape' && !event.defaultPrevented) { event.stopPropagation(); closeDetail() }
    }}>
    {distribution?.expired && <p role="status">{t('plugins:catalogStale')}</p>}
    <PluginDistributionError code={failure || distribution?.error} />
    {selected ? <PluginCatalogDetail {...detailActions} onAuthorize={onAuthorize} entry={selected} description={summary(selected.id, selected.description)}
      installed={installed}
      busy={locked} canInstall={Boolean(distribution?.configured && !distribution.expired)} developmentMode={snapshot.developmentMode}
      operation={operation?.id === selected.id ? operation : undefined}
      onBack={closeDetail} onInstall={() => { if (installed) onUpdate(installed, selected); else void install(selected.id) }}
      onCancel={() => { void pluginRequest({ type: 'installCancel' }).catch(() => setFailure('INSTALLATION_FAILED')) }} />
    : <>
      {!distribution?.configured && <div className={styles.emptyState} role="status"><PackageSearch size={28} aria-hidden="true" /><p>{t('plugins:catalogNotConfigured')}</p></div>}
      {distribution?.configured && !entries.length && <div className={styles.emptyState} role="status"><PackageSearch size={28} aria-hidden="true" /><p>{distribution.entries.length ? t('plugins:noSearchResults') : busy ? t('plugins:catalogLoading') : t('plugins:catalogEmpty')}</p></div>}
      {groups.map(group => {
        const items = search ? entries : entries.filter(entry => groupOf(entry.id) === group)
        if (!distribution?.configured || !items.length) return null
        const open = !closedGroups.includes(group)
        return <section key={group} className={styles.catalogList}>
          <h3 className={styles.collectionHeading}><button type="button" aria-expanded={open} aria-controls={`plugin-group-${group}`}
            onClick={() => setClosedGroups(current => open ? [...current, group] : current.filter(id => id !== group))}>
            {t('plugins:' + group)}<span className={styles.count}>{items.length}</span><ChevronDown size={14} aria-hidden="true" />
          </button></h3>
          <div className={styles.catalogGrid} id={`plugin-group-${group}`} hidden={!open}>{items.map(entry => {
            const exists = snapshot.plugins.find(plugin => plugin.manifest.id === entry.id)
            const update = hasPluginUpdate(exists, entry)
            const downloading = operation?.id === entry.id
            const description = summary(entry.id, entry.description)
            return <div key={entry.id} className={styles.catalogRow}>
              <button type="button" id={`plugin-catalog-${entry.id}`} className={styles.catalogItem}
                data-catalog-id={entry.id} onClick={event => openDetail(entry.id, event.currentTarget)}>
                <PluginIcon id={entry.id} name={entry.name} />
                <span className={styles.catalogCopy}><strong>{entry.name}</strong>
                  <span className={styles.catalogSummary} title={description}>{description}</span>
                </span>
              </button>
              {exists || downloading ? <button type="button" className={styles.rowAction} title={update ? t('plugins:updateTo', { version: entry.version }) : t(downloading ? 'plugins:installing' : 'plugins:installed')}
                aria-label={t('plugins:featureDetailsFor', { name: entry.name })} id={`plugin-state-${entry.id}`} onClick={event => openDetail(entry.id, event.currentTarget)}>
                {downloading ? `${operation.percent}%` : update ? t('plugins:update') : <Check size={16} aria-hidden="true" />}
              </button> : <button type="button" className={styles.rowAction}
                title={entry.compatible ? t('plugins:installNamed', { name: entry.name }) : t('plugins:incompatible')}
                aria-label={t('plugins:installNamed', { name: entry.name })} disabled={locked || !entry.compatible || distribution.expired}
                onClick={() => {
                  onNavigate()
                  returnFocusId.current = `plugin-catalog-${entry.id}`
                  setSelectedId(entry.id)
                  void install(entry.id)
                }}><Plus size={18} strokeWidth={1.6} aria-hidden="true" /></button>}
            </div>
          })}</div>
        </section>
      })}
      {!search && distribution?.configured && distribution.entries.some(entry => hasPluginFeature(entry.id)) && <details className={styles.guide} open={guideOpen} onToggle={event => setGuideOpen(event.currentTarget.open)}>
        <summary><BookOpen size={16} aria-hidden="true" />{t('plugins:pluginGuide')}</summary>
        {guideOpen && <PluginCatalogFeature entries={distribution.entries} activeId={featuredId} onSwitch={setFeaturedId} onOpen={openDetail} />}
      </details>}
    </>}
  </div></>
}
