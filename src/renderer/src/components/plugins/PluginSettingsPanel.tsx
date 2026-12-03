import { useExperimentalStore } from '@/stores/experimental'
import { ScrollArea, InputGroup } from '@janusx/ui'
import { SettingsRow, Button as SettingsButton, Input as SettingsInput } from '@janusx/ui'
import { SettingsCheckbox } from '../ui/SettingsCheckbox'
// Note: .agents/notes/workbench/plugin-contract-v1.md - all-workspace access and entry preferences.
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Package, Search, Upload } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { pluginRequest, refreshPlugins, usePluginSnapshot } from '@/extensions/plugin-runtime'
import { useExtensionCommands } from '@/extensions/react'
import { extensionCommands } from '@/extensions/commands'
import { extensionRegistry } from '@/extensions/registry'
import { useWorkspaceStore } from '@/stores/workspace'
import type { InstalledPlugin, PluginCatalogEntry, PluginManageRequest } from '../../../../shared/ipc/plugins'
import styles from './PluginSettingsPanel.module.css'
import { PluginConfigurationForm } from './PluginConfigurationForm'
import { PluginBackgroundPanel } from './PluginBackgroundPanel'
import type { PluginAuthorizationTarget, PluginConfigurationTarget } from '@/extensions/plugin-configuration-navigation'
import { openExtensionView } from '@/extensions/workbench'
import { pluginConfigurationDrafts } from '@/extensions/plugin-configuration-drafts'
import { hasPluginUpdate } from './catalog-update'
import { PluginCatalog, PluginDistributionError } from './PluginCatalog'
import { PluginIcon } from './PluginIcon'

function PluginThemes({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.themes?.length) return null
  return <section data-plugin-themes><strong>{t('plugins:themes')}</strong><p className={styles.hint}>{t('plugins:themeHint')}</p>
    {manifest.contributes.themes.map(theme => <SettingsRow className={styles.row} key={theme.id}><span>{theme.title} · {theme.base}</span>
      <code>{Object.values(theme.colors).join(' · ')}</code></SettingsRow>)}
  </section>
}

function PluginWindows({ manifest, review = false, enabled = false }: { manifest: InstalledPlugin['manifest']; review?: boolean; enabled?: boolean }) {
  const { t } = useI18n('plugins')
  const windows = manifest.contributes.views.filter(view => view.location === 'window')
  if (!windows.length) return null
  return <details open={review || undefined} data-plugin-windows><summary>{t('plugins:windows')}</summary>
    <p className={styles.hint}>{t('plugins:windowHint')}</p>
    {windows.map(view => <SettingsRow className={styles.row} key={view.id}><span>{view.title} · {view.scope}</span>
      {!review && <SettingsButton disabled={!enabled} onClick={() => openExtensionView(`extension:${manifest.id}/${view.id}`)}>{t('plugins:openWindow')} · {view.title}</SettingsButton>}
    </SettingsRow>)}
  </details>
}

function PluginContexts({ manifest, review = false }: { manifest: InstalledPlugin['manifest']; review?: boolean }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.contextProviders?.length) return null
  return <details open={review || undefined} data-plugin-contexts><summary>{t('plugins:contextProviders')}</summary>
    <p className={styles.hint}>{t('plugins:contextHint')}</p>
    {manifest.contributes.contextProviders.map(provider => <div className={styles.card} key={provider.id}>
      <strong>{provider.title} · v{provider.version}</strong><p>{provider.description}</p><ScrollArea as="pre" className={styles.path}>{provider.path}</ScrollArea>
    </div>)}
  </details>
}

function PluginWorkflows({ manifest, review = false }: { manifest: InstalledPlugin['manifest']; review?: boolean }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.workflows?.length) return null
  return <details open={review || undefined} data-plugin-workflows><summary>{t('plugins:workflows')}</summary>
    <p className={styles.hint}>{t('plugins:workflowHint')}</p>
    {manifest.contributes.workflows.map(workflow => {
      const service = manifest.contributes.services?.find(service => service.id === workflow.service && service.version === workflow.version)
      const task = manifest.contributes.tasks?.find(task => task.id === service?.task)
      return <div className={styles.card} key={workflow.id}><strong>{workflow.title} · v{workflow.version}</strong>
        <ol>{task?.steps.map((step, index) => step.type === 'service' && <li key={index}>{step.plugin}/{step.service}@{step.version}
          <ScrollArea as="pre" className={styles.path}>{JSON.stringify({ input: step.input, inputFromTask: step.inputFromTask ?? {} }, null, 2)}</ScrollArea>
        </li>)}</ol>
      </div>
    })}
  </details>
}

function PluginSkills({ manifest, review = false }: { manifest: InstalledPlugin['manifest']; review?: boolean }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.skills?.length) return null
  return <details open={review || undefined} data-plugin-skills><summary>{t('plugins:skills')}</summary>
    <p className={styles.hint}>{t('plugins:skillHint')}</p>
    {manifest.contributes.skills.map(skill => <div className={styles.card} key={skill.id}>
      <strong>{skill.title} · v{skill.version}</strong>
      <p>{skill.description}</p><ScrollArea as="pre" className={styles.path}>{skill.instructions}</ScrollArea>
      <span>{skill.services.map(service => `${service.service}@${service.version}`).join(', ')}</span>
    </div>)}
  </details>
}

export function PluginSettingsPanel({ configurationTarget, authorizationTarget, onOpened }: { configurationTarget?: PluginConfigurationTarget | null; authorizationTarget?: PluginAuthorizationTarget | null; onOpened?: () => void }) {
  const { t } = useI18n('plugins')
  const snapshot = usePluginSnapshot()
  const previouslyEnabled = useExperimentalStore(state => state.persona)
  const [tab, setTab] = useState<'installed' | 'discover' | 'developer'>('installed')
  const [query, setQuery] = useState('')
  useEffect(() => { if (configurationTarget) { setTab('installed'); setQuery('') } }, [configurationTarget])
  const configurationSection = useRef<HTMLDetailsElement>(null)
  const locatedConfiguration = useRef<PluginConfigurationTarget | null>(null)
  useEffect(() => {
    const section = configurationSection.current
    if (!configurationTarget || !section || locatedConfiguration.current === configurationTarget) return
    locatedConfiguration.current = configurationTarget
    const management = section.closest<HTMLDetailsElement>('[data-plugin-management]')
    if (management) management.open = true
    section.open = true
    section.scrollIntoView({ block: 'nearest' })
    section.querySelector('summary')?.focus({ preventScroll: true })
  }, [configurationTarget, snapshot.plugins, tab, query])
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
  const [logsOpen, setLogsOpen] = useState(false)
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
      const result = await pluginRequest<{ imported?: boolean }>(request)
      if (request.type === 'deleteData' || request.type === 'uninstall') pluginConfigurationDrafts.clearPlugin(request.id)
      await refreshPlugins(); setAuthorize(null); setConfirmation(null)
      if (request.type === 'updateOfficial') {
        const updated = usePluginSnapshot.getState().plugins.find(plugin => plugin.manifest.id === request.id)
        if (updated && updated.manifest.version === request.version && !updated.enabled) setAuthorize(updated)
      }
      if (request.type === 'enable' && request.id === authorizationTarget?.pluginId) onOpened?.()
      if (request.type === 'import' || request.type === 'importPackage') { setTab('installed'); setQuery('') }
      if (request.type === 'importPackage') setImported(Boolean(result?.imported))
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
  const visiblePlugins = snapshot.plugins.filter(({ manifest }) => [manifest.name, manifest.description ?? '', manifest.id].some(value => value.toLocaleLowerCase().includes(search)))
  const actions = (authorize || confirmation) && <>
    {authorize && <section ref={actionSection} tabIndex={-1} className={`${styles.card} ${styles.review}`} role="region" aria-label={t('plugins:authorize')}>
      <span className={styles.label}>{authorize.manifest.name} — {t('plugins:permissions')}</span>
      <ScrollArea as="pre" className={styles.path}>{JSON.stringify(authorize.manifest.permissions, null, 2)}</ScrollArea>
      {authorize.manifest.permissions.some(permission => permission.name === 'memory.personal') && <p role="note">{t('plugins:personalMemoryPermission')}</p>}
      {authorize.manifest.native && <p role="note">{t('plugins:nativePermissionHint')}</p>}
      <PluginSkills manifest={authorize.manifest} review />
      <PluginContexts manifest={authorize.manifest} review />
      <PluginWorkflows manifest={authorize.manifest} review />
      <PluginWindows manifest={authorize.manifest} review />
      <PluginThemes manifest={authorize.manifest} />
      {authorize.manifest.permissions.some(permission => permission.name === 'roundtable.run') && <p className={styles.hint}>{t('plugins:roundtableModelHint')}</p>}
      {authorize.manifest.permissions.some(permission => permission.name === 'roundtable.attachments.read') && <p className={styles.hint}>{t('plugins:roundtableFilesHint')}</p>}
      {authorize.manifest.permissions.some(permission => permission.name === 'models.generate') && <p className={styles.hint}>{t('plugins:modelHint')}</p>}
      {authorize.manifest.permissions.some(permission => permission.name === 'ui.workspace') && <p className={styles.hint}>{t('plugins:workspaceHandoffHint')}</p>}
      <p className={styles.hint}>{t('plugins:grantHint')}</p>
      <div className={styles.actions}><SettingsButton variant="primary" className={styles.primary} disabled={busy} onClick={() => { void run({ type: 'enable', id: authorize.manifest.id }) }}>{t('plugins:confirmEnable')}</SettingsButton>
        <SettingsButton onClick={() => setAuthorize(null)}>{t('plugins:cancel')}</SettingsButton></div>
    </section>}
    {confirmation && <section ref={actionSection} tabIndex={-1} className={`${styles.card} ${styles.review}`} role="alertdialog" aria-label={t(confirmation.type === 'updateOfficial' ? 'plugins:update' : `plugins:${confirmation.type}`)}>
      <span className={styles.label}>{snapshot.plugins.find(record => record.manifest.id === confirmation.id)?.manifest.name ?? confirmation.id}</span>
      <p className={styles.description}>{confirmation.type === 'updateOfficial' ? t('plugins:updateRestart', { version: confirmation.version }) : confirmation.type === 'uninstall' ? t('plugins:uninstallHint') : confirmation.type === 'rollback' ? t('plugins:rollbackHint') : t('plugins:deleteHint')}</p>
      <div className={styles.actions}><SettingsButton variant="primary" className={styles.primary} disabled={busy} onClick={() => { void run({ ...confirmation }) }}>{t('plugins:confirm')}</SettingsButton>
        <SettingsButton onClick={() => setConfirmation(null)}>{t('plugins:cancel')}</SettingsButton></div>
    </section>}
  </>
  const clearActions = () => { setAuthorize(null); setConfirmation(null) }
  return <div className={styles.root} data-plugin-settings>
    <div className={styles.tabs} role="tablist" aria-label={t('plugins:title')}>
      {(['installed', 'discover', 'developer'] as const).map((id, index, tabs) => <SettingsButton variant="tab" key={id} role="tab" id={`plugin-tab-${id}`} aria-controls={`plugin-panel-${id}`}
        aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} onClick={() => { setTab(id); clearActions() }}
        onKeyDown={event => {
          const next = event.key === 'ArrowRight' ? tabs[(index + 1) % tabs.length] : event.key === 'ArrowLeft' ? tabs[(index + tabs.length - 1) % tabs.length] : event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : null
          if (next) { event.preventDefault(); clearActions(); setTab(next); document.getElementById(`plugin-tab-${next}`)?.focus() }
        }}>{t(`plugins:${id}`)}{id === 'installed' ? ` (${snapshot.plugins.length})` : ''}</SettingsButton>)}
    </div>
    {failure && <p role="alert" className={styles.error}>{failure}</p>}
    {tab === 'installed' && previouslyEnabled && !snapshot.plugins.some(record => record.manifest.id === 'official.personal-profile')
      && <p className={styles.hint}>{t('plugins:personalProfileMigration')} <button type="button" onClick={() => setTab('discover')}>{t('plugins:discover')}</button></p>}
    {tab === 'discover' && <div role="tabpanel" id="plugin-panel-discover" aria-labelledby="plugin-tab-discover"><PluginCatalog onUpdate={updatePlugin}
      pending={busy} onNavigate={clearActions} onAuthorize={record => { clearActions(); setAuthorize(record) }}
      onUninstall={id => { clearActions(); setConfirmation({ type: 'uninstall', id }) }}
      onManage={id => { clearActions(); setQuery(id); setTab('installed') }} onOpened={onOpened}
    >{actions}</PluginCatalog></div>}
    {tab === 'developer' && <div className={styles.root} role="tabpanel" id="plugin-panel-developer" aria-labelledby="plugin-tab-developer">
    <label className={styles.settingRow}>
      <span className={styles.settingText}><span className={styles.label}>{t('plugins:development')}</span>
        <span className={styles.hint}>{t('plugins:developmentHint')}</span></span>
      <SettingsCheckbox aria-label={t('plugins:development')} checked={snapshot.developmentMode} disabled={busy}
        onChange={event => { void run({ type: 'development', enabled: event.target.checked }) }} />
    </label>
    <p className={styles.hint}>{t('plugins:hostBoundary')}</p>
    <div className={styles.actions}>
      <SettingsButton title={t('plugins:importPackageHint')} disabled={busy || !snapshot.developmentMode || Boolean(snapshot.distribution?.operation)} onClick={() => { void run({ type: 'importPackage' }) }}><Upload size={14} aria-hidden="true" />{t('plugins:importPackage')}</SettingsButton>
      <SettingsButton disabled={busy || !snapshot.developmentMode} onClick={() => { void run({ type: 'import', kind: 'linked' }) }}>{t('plugins:link')}</SettingsButton>
      <SettingsButton disabled={busy || !snapshot.developmentMode} onClick={() => { void run({ type: 'import', kind: 'copied' }) }}>{t('plugins:copy')}</SettingsButton>
      <SettingsButton disabled={busy} aria-pressed={logsOpen} onClick={() => { setLogsOpen(value => !value); void refreshPlugins() }}>{t('plugins:logs')}</SettingsButton>
    </div>
    {logsOpen && <section className={styles.card}><div className={styles.toolbar}><span className={styles.label}>{t('plugins:logs')}</span><SettingsButton onClick={() => { void refreshPlugins() }}>{t('plugins:refresh')}</SettingsButton></div>
      <ScrollArea as="pre" className={styles.logs}>{snapshot.logs.map(log => `${log.time} ${log.pluginId ?? ''} ${log.instanceId ?? ''} ${log.method ?? ''} ${log.code} ${log.duration === undefined ? '' : `${log.duration}ms`}`).join('\n')}</ScrollArea></section>}
    </div>}
    {tab === 'installed' && <div className={styles.root} role="tabpanel" id="plugin-panel-installed" aria-labelledby="plugin-tab-installed">
    <div className={styles.marketToolbar}>
      <InputGroup as="label" className={styles.search}><Search size={15} aria-hidden="true" /><SettingsInput type="search" aria-label={t('plugins:searchInstalled')} placeholder={t('plugins:searchInstalled')} value={query} onChange={event => setQuery(event.target.value)} /></InputGroup>
      <SettingsButton disabled={checking || busy || !snapshot.distribution?.configured || Boolean(snapshot.distribution.operation)}
        onClick={() => { void checkUpdates() }}>{t('plugins:checkUpdates')}</SettingsButton>
    </div>
    <PluginDistributionError code={snapshot.distribution?.error} />
    <div className={styles.collectionHeading}><strong>{t('plugins:installedCollection')}</strong><span>{visiblePlugins.length}</span></div>
    {imported && <p role="status">{t('plugins:importSucceeded')}</p>}
    {!visiblePlugins.length && <div className={styles.emptyState} role="status"><Package size={28} aria-hidden="true" /><strong>{t(snapshot.plugins.length ? 'plugins:noSearchResults' : 'plugins:emptyTitle')}</strong>
      {!snapshot.plugins.length && <><p>{t('plugins:empty')}</p><SettingsButton onClick={() => setTab('discover')}>{t('plugins:discover')}<ArrowUpRight size={14} aria-hidden="true" /></SettingsButton></>}
    </div>}
    <div className={styles.marketGrid}>
    {visiblePlugins.map(record => {
      const ownMenus = extensionRegistry.getDefinitions().find(definition => definition.id === record.manifest.id)?.menus ?? []
      const ownCommands = commands.commands.filter(command => command.id.startsWith(`command:${record.manifest.id}/`))
      const entry = snapshot.distribution?.entries.find(item => item.id === record.manifest.id)
      const operation = snapshot.distribution?.operation
      const source = record.source.kind === 'official' ? t('plugins:official') : record.source.kind === 'linked' ? t('plugins:linked') : t('plugins:copied')
      return <section key={record.manifest.id} className={`${styles.card} ${styles.marketCard}`} data-plugin-id={record.manifest.id}>
        <div className={styles.cardHeader}>
          <PluginIcon id={record.manifest.id} name={record.manifest.name} />
          <div className={styles.cardTitle}>
            <strong>{record.manifest.name}</strong>
            <span className={styles.meta}>v{record.manifest.version} · {source}</span>
          </div>
          <span className={styles.chip} data-state={record.state}>{t(`plugins:state.${record.state}`)}</span>
        </div>
        {record.manifest.description && <p className={styles.description}>{record.manifest.description}</p>}
        {record.error && <p role="status" className={styles.error}>{record.error}</p>}
        <div className={styles.actions}>
          {operation?.id === record.manifest.id ? <span role="status">{t('plugins:installing')} · {operation.percent}%</span>
            : hasPluginUpdate(record, entry) && <SettingsButton disabled={busy || Boolean(operation) || !entry.compatible || snapshot.distribution?.expired}
              onClick={() => updatePlugin(record, entry)}>{t('plugins:updateTo', { version: entry.version })}</SettingsButton>}
          {!record.enabled && <SettingsButton variant="primary" className={styles.primary} disabled={busy || record.source.kind !== 'official' && !snapshot.developmentMode} onClick={() => { setAuthorize(record) }}>{t('plugins:authorize')}</SettingsButton>}
          {record.manifest.contributes.views.filter(view => view.location === 'settings').map(view => <SettingsButton key={view.id} disabled={busy || !record.enabled}
            onClick={() => openExtensionView(`extension:${record.manifest.id}/${view.id}`)}>{view.title}</SettingsButton>)}
          {record.enabled && <SettingsButton disabled={busy || record.source.kind !== 'official' && !snapshot.developmentMode} onClick={() => { setAuthorize(record) }}>{t('plugins:authorize')}</SettingsButton>}
          {record.enabled && <SettingsButton disabled={busy} onClick={() => { void run({ type: 'disable', id: record.manifest.id }) }}>{t('plugins:disable')}</SettingsButton>}
          {record.previousVersion && <SettingsButton disabled={busy || record.enabled} onClick={() => setConfirmation({ type: 'rollback', id: record.manifest.id })}>{t('plugins:rollback')} · {record.previousVersion}</SettingsButton>}
          <SettingsButton variant="danger" className={styles.danger} disabled={busy} onClick={() => setConfirmation({ type: 'uninstall', id: record.manifest.id })}>{t('plugins:uninstall')}</SettingsButton>
        </div>
        {(authorize?.manifest.id === record.manifest.id || confirmation?.id === record.manifest.id) && actions}
        <details className={styles.management} data-plugin-management><summary>{t('plugins:manageDetails')}</summary>
        <div className={styles.sections}>
        <details><summary>{t('plugins:permissions')}</summary><ScrollArea as="pre" className={styles.path}>{JSON.stringify(record.manifest.permissions, null, 2)}</ScrollArea></details>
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
            <SettingsButton variant="danger" className={styles.danger} disabled={busy} onClick={() => setConfirmation({ type: 'deleteData', id: record.manifest.id })}>{t('plugins:deleteData')}</SettingsButton>
          </div>
        </details>
        </div>
        </details>
      </section>
    })}
    </div>
    {conflicts.map(conflict => <p key={conflict.key} role="status" className={styles.error}>KEYBINDING_CONFLICT · {conflict.key} · {conflict.commandIds.join(', ')}</p>)}
    </div>}
  </div>
}
