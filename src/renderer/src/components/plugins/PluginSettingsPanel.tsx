import { useExperimentalStore } from '@/stores/experimental'
import { ScrollArea, InputGroup } from '@janusx/ui'
import { Button as SettingsButton, Input as SettingsInput } from '@janusx/ui'
import { SettingsCheckbox } from '../ui/SettingsCheckbox'
// Note: .agents/notes/workbench/plugin-contract-v1.md - all-workspace access and entry preferences.
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Box, Code2, Copy, FileText, FolderSymlink, Package, Search, Upload } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { pluginRequest, refreshPlugins, usePluginSnapshot } from '@/extensions/plugin-runtime'
import { useExtensionCommands } from '@/extensions/react'
import { extensionCommands } from '@/extensions/commands'
import { extensionRegistry } from '@/extensions/registry'
import { useWorkspaceStore } from '@/stores/workspace'
import type { InstalledPlugin, PluginCatalogEntry, PluginManageRequest } from '../../../../shared/ipc/plugins'
import styles from './PluginSettingsPanel.module.css'
import pageStyles from '../AppSettingsModal.module.css'
import { PluginConfigurationForm } from './PluginConfigurationForm'
import { PluginBackgroundPanel } from './PluginBackgroundPanel'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import { openExtensionView } from '@/extensions/workbench'
import { pluginConfigurationDrafts } from '@/extensions/plugin-configuration-drafts'
import { hasPluginUpdate } from './catalog-update'
import { PluginCatalog, PluginDistributionError } from './PluginCatalog'
import { PermissionDetails, PluginPermissionReview, PluginContexts, PluginSkills, PluginThemes, PluginWindows, PluginWorkflows } from './PluginPermissions'
import { PluginIcon } from './PluginIcon'
import { builtinPluginCards } from './builtin-plugin-cards'

export function PluginSettingsPanel({ configurationTarget, authorizationTarget, onOpened }: { configurationTarget?: PluginConfigurationTarget | null; authorizationTarget?: PluginAuthorizationTarget | null; onOpened?: () => void }) {
  const { t } = useI18n('plugins')
  const snapshot = usePluginSnapshot()
  const previouslyEnabled = useExperimentalStore(state => state.persona)
  const [selectedTab, setTab] = useState<'installed' | 'discover' | 'developer' | null>(null)
  const tab = selectedTab ?? (snapshot.plugins.length > 0 || !snapshot.distribution?.configured ? 'installed' : 'discover')
  useEffect(() => {
    if (selectedTab === null && snapshot.distribution) setTab(tab)
  }, [selectedTab, snapshot.distribution, tab])
  const manageAfterNavigation = useRef<string>()
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!configurationTarget) return
    const id = configurationTarget.pluginId
    if (configurationTarget.listing && !usePluginSnapshot.getState().plugins.some(plugin => plugin.manifest.id === id)) {
      setTab('discover')
    } else {
      if (configurationTarget.listing) manageAfterNavigation.current = id
      setQuery(configurationTarget.listing ? id : '')
      setTab('installed')
    }
  }, [configurationTarget])
  const configurationSection = useRef<HTMLDetailsElement>(null)
  const locatedConfiguration = useRef<PluginConfigurationTarget | null>(null)
  useEffect(() => {
    const section = configurationSection.current
    if (!configurationTarget || configurationTarget.listing || !section || locatedConfiguration.current === configurationTarget) return
    locatedConfiguration.current = configurationTarget
    const management = section.closest<HTMLDetailsElement>('[data-plugin-management]')
    if (management) management.open = true
    section.open = true
    section.scrollIntoView({ block: 'nearest' })
    section.querySelector('summary')?.focus({ preventScroll: true })
  }, [configurationTarget, snapshot.plugins, tab, query])
  useEffect(() => {
    if (tab !== 'installed' || !manageAfterNavigation.current) return
    const details = document.getElementById(`plugin-manage-${manageAfterNavigation.current}`)
    if (!(details instanceof HTMLDetailsElement)) return
    details.open = true
    details.querySelector('summary')?.focus()
    manageAfterNavigation.current = undefined
  }, [tab, query, configurationTarget])
  const commands = useExtensionCommands()
  const workspaces = useWorkspaceStore(state => state.workspaces)
  const activeWorkspaceId = useWorkspaceStore(state => state.activeWorkspaceId)
  const projectOpen = Boolean(activeWorkspaceId)

  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [imported, setImported] = useState(false)
  const [authorize, setAuthorize] = useState<InstalledPlugin | null>(null)
  useEffect(() => {
    if (authorize && !snapshot.plugins.some(item => item.manifest.id === authorize.manifest.id && item.digest === authorize.digest)) setAuthorize(null)
  }, [authorize, snapshot.plugins])
  const locatedAuthorization = useRef<PluginAuthorizationTarget | null>(null)
  useEffect(() => {
    if (!authorizationTarget || locatedAuthorization.current === authorizationTarget) return
    const record = snapshot.plugins.find(record => record.manifest.id === authorizationTarget.pluginId)
    if (!record || !workspaces.some(workspace => workspace.id === authorizationTarget.projectId)) return
    locatedAuthorization.current = authorizationTarget
    setTab('installed'); setQuery(''); setAuthorize(record)
  }, [authorizationTarget, snapshot.plugins, workspaces])
  const [confirmation, setConfirmation] = useState<{ id: string; type: 'uninstall' | 'deleteData' | 'rollback' } | Extract<PluginManageRequest, { type: 'updateOfficial' }> | null>(null)
  const [shortcuts, setShortcuts] = useState<Record<string, string>>({})
  const actionSection = useRef<HTMLElement>(null)
  useEffect(() => {
    const section = actionSection.current
    if (!section) return
    section.scrollIntoView({ block: 'nearest' })
    section.focus({ preventScroll: true })
  }, [authorize, confirmation])
  const run = async (request: PluginManageRequest) => {
    setBusy(true); setFailure(''); setImported(false)
    try {
      const result = await pluginRequest<{ imported?: boolean; id?: string }>(request)
      if (request.type === 'deleteData' || request.type === 'uninstall') pluginConfigurationDrafts.clearPlugin(request.id)
      await refreshPlugins(); setAuthorize(null); setConfirmation(null)
      if (request.type === 'updateOfficial') {
        const updated = usePluginSnapshot.getState().plugins.find(plugin => plugin.manifest.id === request.id)
        if (updated && updated.manifest.version === request.version && !updated.enabled) setAuthorize(updated)
      }
      if (request.type === 'enable' && request.id === authorizationTarget?.pluginId) onOpened?.()
      if ((request.type === 'import' || request.type === 'importPackage') && result?.imported) {
        setTab('installed')
        setQuery('')
        if (request.type === 'importPackage') {
          setImported(true)
          const installed = usePluginSnapshot.getState().plugins.find(plugin => plugin.manifest.id === result.id)
          if (installed && !installed.enabled) setAuthorize(installed)
        }
      }
    }
    catch (cause) {
      const code = cause instanceof Error ? cause.message : 'INTERNAL_ERROR'
      setFailure(request.type !== 'importPackage' ? code : t(
        code === 'INVALID_SIGNATURE' || code === 'PERMISSION_DENIED' ? 'plugins:importUntrusted'
          : code === 'INVALID_PACKAGE' ? 'plugins:importInvalid'
          : code === 'INCOMPATIBLE_PLUGIN' ? 'plugins:incompatible'
          : code === 'INVALID_REQUEST' || code === 'DUPLICATE_PLUGIN' ? 'plugins:importBlocked'
          : code === 'PACKAGE_READ_FAILED' ? 'plugins:importReadFailed' : 'plugins:importFailed',
      ))
    }
    finally { setBusy(false) }
  }
  useEffect(() => { void refreshPlugins().catch(cause => setFailure(cause.message)) }, [])
  const checkedInstalled = useRef(false)
  const [checking, setChecking] = useState(false)
  const checkUpdates = async () => {
    setChecking(true)
    try { await pluginRequest({ type: 'catalogRefresh' }) }
    catch { /* The distribution snapshot owns the localized error. */ }
    finally { await refreshPlugins().catch(() => {}); setChecking(false) }
  }
  useEffect(() => {
    if (tab !== 'installed' || !snapshot.distribution?.configured || checkedInstalled.current) return
    checkedInstalled.current = true
    void checkUpdates()
  }, [tab, snapshot.distribution?.configured])
  const updatePlugin = (record: InstalledPlugin, entry: PluginCatalogEntry) => {
    const request = { type: 'updateOfficial', id: record.manifest.id, digest: record.digest, version: entry.version } as const
    setAuthorize(null)
    if (record.enabled) setConfirmation(request)
    else void run(request)
  }
  const preference = (update: () => void) => { try { update(); setFailure('') } catch (cause) { setFailure(cause instanceof Error ? cause.message : 'STORAGE_UNAVAILABLE') } }
  const conflicts = extensionCommands.resolveKeybindings(/Mac/.test(navigator.platform), projectOpen).diagnostics
  const preferences = extensionCommands.getPreferences()
  const search = query.trim().toLocaleLowerCase()
  const descriptionOf = ({ source, manifest }: InstalledPlugin) => source.kind === 'official' && manifest.id.startsWith('official.')
    ? t('plugins:catalogSummary.' + manifest.id.slice('official.'.length), { defaultValue: manifest.description ?? '' })
    : manifest.description ?? ''
  const matchesSearch = (...values: string[]) => values.some(value => value.toLocaleLowerCase().includes(search))
  const visiblePlugins = snapshot.plugins.filter(record => matchesSearch(record.manifest.name, record.manifest.description ?? '', record.manifest.id, descriptionOf(record)))
  const visibleBuiltins = builtinPluginCards.map(card => ({ id: card.id, name: t(card.nameKey), location: t(card.locationKey) }))
    .filter(card => matchesSearch(card.id, card.name, card.location))
  const actions = (authorize || confirmation) && <>
    {authorize && <PluginPermissionReview sectionRef={actionSection} record={authorize} busy={busy}
      canEnable={authorize.source.kind === 'official' || snapshot.developmentMode}
      onEnable={() => { void run({ type: 'enable', id: authorize.manifest.id }) }} onCancel={() => setAuthorize(null)} />}
    {confirmation && <section ref={actionSection} tabIndex={-1}
      onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); if (!busy) setConfirmation(null) } }} className={`${styles.card} ${styles.review}`} role="alertdialog" aria-label={t(confirmation.type === 'updateOfficial' ? 'plugins:update' : `plugins:${confirmation.type}`)}>
      <strong className={styles.label}>{t(confirmation.type === 'updateOfficial' ? 'plugins:update' : `plugins:${confirmation.type}`)} · {snapshot.plugins.find(record => record.manifest.id === confirmation.id)?.manifest.name ?? confirmation.id}</strong>
      <p className={styles.description}>{confirmation.type === 'updateOfficial' ? t('plugins:updateRestart', { version: confirmation.version }) : confirmation.type === 'uninstall' ? t('plugins:uninstallHint') : confirmation.type === 'rollback' ? t('plugins:rollbackHint') : t('plugins:deleteHint')}</p>
      <div className={styles.actions}><SettingsButton variant="primary" disabled={busy || (confirmation.type === 'updateOfficial' && Boolean(snapshot.distribution?.operation))} onClick={() => { void run({ ...confirmation }) }}>{t('plugins:confirm')}</SettingsButton>
        <SettingsButton onClick={() => setConfirmation(null)}>{t('plugins:cancel')}</SettingsButton></div>
    </section>}
  </>
  const clearActions = () => { setAuthorize(null); setConfirmation(null) }
  const importButton = <SettingsButton className={styles.solid} variant="primary" title={t('plugins:importPackageHint')}
    disabled={busy || !snapshot.developmentMode || Boolean(snapshot.distribution?.operation)} onClick={() => { void run({ type: 'importPackage' }) }}>
    <Upload size={14} aria-hidden="true" />{t('plugins:importPackage')}</SettingsButton>
  return <div className={styles.root} data-plugin-settings data-jx-settings-layout="wide"><div className={styles.hub}>
    <header className={styles.intro}><h2 className={pageStyles.title}>{t('plugins:title')}</h2><p>{t('plugins:subtitle')}</p></header>
    <div className={styles.tabs} role="tablist" aria-label={t('plugins:title')}>
      {(['discover', 'installed', 'developer'] as const).map((id, index, tabs) => <SettingsButton variant="tab" key={id} role="tab" id={`plugin-tab-${id}`} aria-controls={`plugin-panel-${id}`}
        aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => { setTab(id); clearActions() }}
        onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length] : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length] : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : null
          if (next) { event.preventDefault(); clearActions(); setTab(next); document.getElementById(`plugin-tab-${next}`)?.focus() }
        }}>{id === 'developer' && <Code2 size={14} aria-hidden="true" />}{t(`plugins:${id}`)}{id === 'installed' && <span className={styles.count}>{snapshot.plugins.length + builtinPluginCards.length}</span>}</SettingsButton>)}
    </div>
    {failure && <p role="alert" className={styles.error}>{failure}</p>}
    {tab === 'installed' && previouslyEnabled && !snapshot.plugins.some(record => record.manifest.id === 'official.personal-profile')
      && <p className={styles.hint}>{t('plugins:personalProfileMigration')} <button type="button" onClick={() => setTab('discover')}>{t('plugins:discover')}</button></p>}
    {tab === 'discover' && <PluginCatalog targetId={configurationTarget?.listing ? configurationTarget.pluginId : undefined} onUpdate={updatePlugin}
      pending={busy} onNavigate={clearActions} onAuthorize={record => { clearActions(); setAuthorize(record) }}
      onUninstall={id => { clearActions(); setConfirmation({ type: 'uninstall', id }) }}
      onManage={id => { clearActions(); manageAfterNavigation.current = id; setQuery(id); setTab('installed') }} onOpened={onOpened}
    >{actions}</PluginCatalog>}
    {tab === 'developer' && <div className={styles.devPanel} role="tabpanel" id="plugin-panel-developer" aria-labelledby="plugin-tab-developer">
      <label className={styles.devMode}>
        <span className={styles.toolMark}><Code2 size={20} aria-hidden="true" /></span>
        <span className={styles.settingText}><strong>{t('plugins:developmentTitle')}</strong>
          <span className={styles.hint}>{t('plugins:developmentHint')}</span></span>
        <SettingsCheckbox aria-label={t('plugins:development')} checked={snapshot.developmentMode} disabled={busy}
          onChange={event => { void run({ type: 'development', enabled: event.target.checked }) }} />
      </label>
      <div className={styles.devFolds}>
        <details><summary><Box size={17} aria-hidden="true" /><span>{t('plugins:addLocal')}</span></summary>
          <div className={styles.devSources}>
            {importButton}
            {(['linked', 'copied'] as const).map(kind => {
              const linked = kind === 'linked'
              const Icon = linked ? FolderSymlink : Copy
              return <button key={kind} type="button" className={styles.devSource} disabled={busy || !snapshot.developmentMode} aria-label={t(linked ? 'plugins:link' : 'plugins:copy')}
                onClick={() => { void run({ type: 'import', kind }) }}>
                <Icon size={16} aria-hidden="true" /><span><strong>{t(linked ? 'plugins:link' : 'plugins:copy')}</strong>
                  <small>{t(linked ? 'plugins:linkHint' : 'plugins:copyHint')}</small></span><ArrowUpRight size={14} aria-hidden="true" /></button>
            })}
          </div>
        </details>
        <details onToggle={event => { if (event.currentTarget.open) void refreshPlugins().catch(cause => setFailure(cause.message)) }}>
          <summary><FileText size={17} aria-hidden="true" /><span>{t('plugins:logs')}</span></summary>
          <div className={styles.logToolbar}><span>{t('plugins:logCount', { count: snapshot.logs.length })}</span>
            <SettingsButton size="small" onClick={() => { void refreshPlugins().catch(cause => setFailure(cause.message)) }}>{t('plugins:refresh')}</SettingsButton></div>
          {snapshot.logs.length > 0 && <ScrollArea as="pre" className={styles.logs}>{snapshot.logs.map(log => `${log.time} ${log.pluginId ?? ''} ${log.instanceId ?? ''} ${log.method ?? ''} ${log.code} ${log.duration === undefined ? '' : `${log.duration}ms`}`).join('\n')}</ScrollArea>}
        </details>
      </div>
    </div>}
    {tab === 'installed' && <>
    <div className={styles.hubTools}>
      <InputGroup as="label" className={styles.search}><Search size={15} aria-hidden="true" /><SettingsInput type="search" aria-label={t('plugins:searchInstalled')} placeholder={t('plugins:searchShort')} value={query} onChange={event => { setQuery(event.target.value); clearActions() }} /></InputGroup>
      <SettingsButton size="small" disabled={checking || busy || !snapshot.distribution?.configured || Boolean(snapshot.distribution.operation)}
        onClick={() => { void checkUpdates() }}>{t('plugins:checkUpdates')}</SettingsButton>
    </div>
    <PluginDistributionError code={snapshot.distribution?.error} />
    <div className={styles.installedPanel} role="tabpanel" id="plugin-panel-installed" aria-labelledby="plugin-tab-installed">
    {visiblePlugins.length > 0 && <h3 className={styles.collectionHeading}>{t('plugins:installedCollection')}<span className={styles.count}>{visiblePlugins.length}</span></h3>}
    {imported && <p role="status">{t('plugins:importSucceeded')}</p>}
    {!visiblePlugins.length && !visibleBuiltins.length && <div className={styles.emptyState} role="status"><Package size={28} aria-hidden="true" /><strong>{t('plugins:noSearchResults')}</strong></div>}
    {visiblePlugins.length > 0 && <div className={styles.installedList}>
    {visiblePlugins.map(record => {
      const ownMenus = extensionRegistry.getDefinitions().find(definition => definition.id === record.manifest.id)?.menus ?? []
      const ownCommands = commands.commands.filter(command => command.id.startsWith(`command:${record.manifest.id}/`))
      const source = record.source.kind === 'official' ? t('plugins:official') : record.source.kind === 'linked' ? t('plugins:linked') : t('plugins:copied')
      const description = descriptionOf(record)
      const catalogEntry = snapshot.distribution?.entries.find(entry => entry.id === record.manifest.id)
      const operation = snapshot.distribution?.operation
      const blockedLocal = record.source.kind !== 'official' && !snapshot.developmentMode
      const reviewButton = <SettingsButton size="small" disabled={busy || blockedLocal} title={blockedLocal ? t('plugins:enableLocalFirst') : undefined}
        onClick={() => { clearActions(); setAuthorize(record) }}>{t('plugins:authorize')}</SettingsButton>
      const actionPending = authorize?.manifest.id === record.manifest.id || confirmation?.id === record.manifest.id
      return <section key={record.manifest.id} className={styles.installedRow} data-plugin-id={record.manifest.id}>
        <PluginIcon id={record.manifest.id} name={record.manifest.name} />
        <div className={styles.cardTitle}><strong>{record.manifest.name}</strong><span className={styles.meta}>v{record.manifest.version} · {source}</span></div>
        <span className={styles.chip} data-state={record.state}>{t(`plugins:state.${record.state}`)}</span>
        <div className={styles.quickAction}>
          {operation?.id === record.manifest.id ? <span role="status">{t('plugins:installing')} · {operation.percent}%</span>
            : hasPluginUpdate(record, catalogEntry) && <SettingsButton size="small" disabled={busy || Boolean(operation) || !catalogEntry.compatible || snapshot.distribution?.expired}
              onClick={() => updatePlugin(record, catalogEntry)}>{t('plugins:updateTo', { version: catalogEntry.version })}</SettingsButton>}
          {!record.enabled && !actionPending && reviewButton}</div>
        <details id={`plugin-manage-${record.manifest.id}`} className={styles.management} data-plugin-management><summary aria-label={t('plugins:manageNamed', { name: record.manifest.name })} title={t('plugins:manageDetails')}>
          <span>{t('plugins:manageShort')}</span></summary>
        <div className={styles.sections}>
          {description && <p className={styles.description}>{description}</p>}
          <div className={styles.actions}>
          {record.manifest.contributes.views.filter(view => view.location === 'settings').map(view => <SettingsButton key={view.id} disabled={busy || !record.enabled}
            onClick={() => openExtensionView(`extension:${record.manifest.id}/${view.id}`)}>{view.title}<ArrowUpRight size={13} aria-hidden="true" /></SettingsButton>)}
          {record.enabled && reviewButton}
          {record.enabled && <SettingsButton disabled={busy} onClick={() => { void run({ type: 'disable', id: record.manifest.id }) }}>{t('plugins:disable')}</SettingsButton>}
          {record.previousVersion && <SettingsButton disabled={busy || record.enabled} onClick={() => { clearActions(); setConfirmation({ type: 'rollback', id: record.manifest.id }) }}>{t('plugins:rollback')} · {record.previousVersion}</SettingsButton>}
          <SettingsButton variant="danger" disabled={busy} onClick={() => { clearActions(); setConfirmation({ type: 'uninstall', id: record.manifest.id }) }}>{t('plugins:uninstall')}</SettingsButton>
          </div>
        <PermissionDetails manifest={record.manifest} />
        <PluginSkills manifest={record.manifest} />
        <PluginContexts manifest={record.manifest} />
        <PluginWorkflows manifest={record.manifest} />
        <PluginWindows manifest={record.manifest} enabled={record.enabled && (record.source.kind === 'official' || snapshot.developmentMode)} />
        <PluginThemes manifest={record.manifest} />
        <PluginBackgroundPanel record={record} runs={snapshot.tasks ?? []} />
        {Boolean(record.manifest.contributes.settings?.length) && <details ref={configurationTarget?.pluginId === record.manifest.id ? configurationSection : undefined}><summary>{t('plugins:configuration')}</summary>
          <PluginConfigurationForm key={configurationTarget?.pluginId === record.manifest.id ? `${configurationTarget.scope}:${configurationTarget.proposal?.expectedRevision ?? ''}` : 'application'} record={record}
            initialScope={configurationTarget?.pluginId === record.manifest.id ? configurationTarget.scope : undefined}
            proposal={configurationTarget?.pluginId === record.manifest.id ? configurationTarget.proposal : undefined} onOpened={onOpened} />
        </details>}
        {ownCommands.length > 0 && <details><summary>{t('plugins:entries')}</summary>
          {ownCommands.map(command => <div key={command.id} className={styles.commandPreference}>
            <strong>{command.title}</strong>
            <div className={styles.preference}>
              <label className={styles.shortcutField}>{t('plugins:shortcut')}
                <SettingsInput aria-label={t('plugins:shortcut') + ' ' + command.title} placeholder={t('plugins:shortcutUnset')} value={shortcuts[command.id] ?? preferences.keybindings[command.id] ?? (Object.hasOwn(preferences.keybindings, command.id) ? '' : commands.bindings.find(binding => binding.commandId === command.id)?.key ?? '')}
                  onChange={event => setShortcuts(values => ({ ...values, [command.id]: event.target.value }))} />
              </label>
              <SettingsButton onClick={() => preference(() => { if (shortcuts[command.id] !== undefined) extensionCommands.setKeybinding(command.id, shortcuts[command.id] || null) })}>{t('plugins:applyShortcut')}</SettingsButton>
              <SettingsButton onClick={() => preference(() => { extensionCommands.setKeybinding(command.id, undefined); setShortcuts(values => { const next = { ...values }; delete next[command.id]; return next }) })}>{t('plugins:resetShortcut')}</SettingsButton>
            </div>
            {ownMenus.filter(menu => command.id === 'command:' + record.manifest.id + '/' + menu.command).map(menu => {
              const id = 'menu:' + record.manifest.id + '/' + menu.location + '/' + menu.command
              const location = menu.location === 'toolbox' ? t('plugins:showInToolbox') : t('plugins:showInWorkspaceAdd')
              return <label key={id} className={styles.entryPreference}>
                <span>{location}</span>
                <SettingsCheckbox role="switch" aria-label={command.title + ' - ' + location} checked={!preferences.menus[id]?.hidden}
                  onChange={event => preference(() => extensionCommands.setMenuPreference(id, { hidden: !event.target.checked }))} />
              </label>
            })}
          </div>)}
        </details>}
        <details><summary>{t('plugins:advanced')}</summary>
          <ScrollArea className={styles.path}>{record.source.directory}</ScrollArea>
          <p className={styles.hint} data-plugin-runtime>{t('plugins:runtime', { pages: record.runtime?.pages ?? 0, connected: record.runtime?.connected ?? 0, ready: record.runtime?.ready ?? 0 })}</p>
          <div className={styles.actions}>
            <SettingsButton disabled={busy} onClick={() => { void run({ type: 'reload', id: record.manifest.id }) }}>{t('plugins:reload')}</SettingsButton>
            <SettingsButton variant="danger" disabled={busy} onClick={() => { clearActions(); setConfirmation({ type: 'deleteData', id: record.manifest.id }) }}>{t('plugins:deleteData')}</SettingsButton>
          </div>
        </details>
        </div>
        </details>
        {record.error && <p role="status" className={styles.error}>{record.error}</p>}
        {blockedLocal && !record.enabled && <p className={styles.hint}>{t('plugins:enableLocalFirst')}</p>}
        {actionPending && actions}
      </section>
    })}
    </div>}
    {visibleBuiltins.length > 0 && <section className={styles.catalogList} aria-labelledby="plugin-builtins-title">
      <h3 id="plugin-builtins-title" className={styles.collectionHeading}>{t('plugins:builtinCollection')}<span className={styles.count}>{visibleBuiltins.length}</span></h3>
      <ul className={`${styles.catalogGrid} ${styles.builtinCards}`}>{visibleBuiltins.map(card => <li key={card.id}>
        <PluginIcon id={card.id} name={card.name} />
        <div className={styles.cardTitle}><strong>{card.name}</strong><span className={styles.meta}>{card.location}</span></div>
      </li>)}</ul>
    </section>}
    {!snapshot.plugins.length && !search && <div className={styles.actions}><p className={styles.hint}>{t('plugins:empty')}</p>
      <SettingsButton onClick={() => setTab('discover')}>{t('plugins:discover')}<ArrowUpRight size={14} aria-hidden="true" /></SettingsButton>
    </div>}
    {conflicts.map(conflict => <p key={conflict.key} role="status" className={styles.error}>KEYBINDING_CONFLICT · {conflict.key} · {conflict.commandIds.join(', ')}</p>)}
    </div></>}
  </div></div>
}
