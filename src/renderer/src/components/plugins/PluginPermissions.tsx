import { Button as SettingsButton, ScrollArea, SettingsRow } from '@janusx/ui'
import { Info } from 'lucide-react'
import type { Ref } from 'react'
import type { InstalledPlugin } from '../../../../shared/ipc/plugins'
import { openExtensionView } from '@/extensions/workbench'
import { useI18n } from '@/i18n/useI18n'
import { PluginIcon } from './PluginIcon'
import styles from './PluginSettingsPanel.module.css'

export function PluginThemes({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.themes?.length) return null
  return <details data-plugin-themes><summary>{t('plugins:themes')}</summary><p className={styles.hint}>{t('plugins:themeHint')}</p>
    {manifest.contributes.themes.map(theme => <SettingsRow className={styles.row} key={theme.id}><span>{theme.title} · {theme.base}</span>
      <code>{Object.values(theme.colors).join(' · ')}</code></SettingsRow>)}
  </details>
}

export function PluginWindows({ manifest, review = false, enabled = false }: { manifest: InstalledPlugin['manifest']; review?: boolean; enabled?: boolean }) {
  const { t } = useI18n('plugins')
  const windows = manifest.contributes.views.filter(view => view.location === 'window')
  if (!windows.length) return null
  return <details data-plugin-windows><summary>{t('plugins:windows')}</summary>
    <p className={styles.hint}>{t('plugins:windowHint')}</p>
    {windows.map(view => <SettingsRow className={styles.row} key={view.id}><span>{view.title} · {view.scope}</span>
      {!review && <SettingsButton disabled={!enabled} onClick={() => openExtensionView(`extension:${manifest.id}/${view.id}`)}>{t('plugins:openWindow')} · {view.title}</SettingsButton>}
    </SettingsRow>)}
  </details>
}

export function PluginContexts({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.contextProviders?.length) return null
  return <details data-plugin-contexts><summary>{t('plugins:contextProviders')}</summary>
    <p className={styles.hint}>{t('plugins:contextHint')}</p>
    {manifest.contributes.contextProviders.map(provider => <div className={styles.card} key={provider.id}>
      <strong>{provider.title} · v{provider.version}</strong><p>{provider.description}</p><ScrollArea as="pre" className={styles.path}>{provider.path}</ScrollArea>
    </div>)}
  </details>
}

export function PluginWorkflows({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.workflows?.length) return null
  return <details data-plugin-workflows><summary>{t('plugins:workflows')}</summary>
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

export function PluginSkills({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.contributes.skills?.length) return null
  return <details data-plugin-skills><summary>{t('plugins:skills')}</summary>
    <p className={styles.hint}>{t('plugins:skillHint')}</p>
    {manifest.contributes.skills.map(skill => <div className={styles.card} key={skill.id}>
      <strong>{skill.title} · v{skill.version}</strong>
      <p>{skill.description}</p><ScrollArea as="pre" className={styles.path}>{skill.instructions}</ScrollArea>
      <span>{skill.services.map(service => `${service.service}@${service.version}`).join(', ')}</span>
    </div>)}
  </details>
}

export function PermissionDetails({ manifest }: { manifest: InstalledPlugin['manifest'] }) {
  const { t } = useI18n('plugins')
  if (!manifest.permissions.length) return <p className={styles.hint}>{t('plugins:noPermissions')}</p>
  return <details><summary>{t('plugins:permissions')}<span className={styles.count}>{manifest.permissions.length}</span></summary>
    <ul className={styles.permissionList}>{manifest.permissions.map(permission => {
      const values = 'paths' in permission ? permission.paths : 'origins' in permission ? permission.origins : []
      return <li key={permission.name}><strong>{t('plugins:permissionNames.' + permission.name, { defaultValue: permission.name })}</strong>
        <code>{permission.name}</code>
        {permission.name === 'models.generate' && <p>{t('plugins:modelHint')}</p>}
        {permission.name === 'ui.workspace' && <p>{t('plugins:workspaceHandoffHint')}</p>}
        {values.length > 0 && <div className={styles.scopeValues}>{values.map(value => <code key={value}>{value}</code>)}</div>}</li>
    })}</ul>
  </details>
}

export function PluginPermissionReview({ record, busy, canEnable, sectionRef, onEnable, onCancel }: {
  record: InstalledPlugin; busy: boolean; canEnable: boolean; sectionRef: Ref<HTMLElement>; onEnable(): void; onCancel(): void
}) {
  const { t, currentLanguage } = useI18n('plugins')
  const { manifest } = record
  const source = record.source.kind === 'official' ? t('plugins:official') : record.source.kind === 'linked' ? t('plugins:linked') : t('plugins:copied')
  const names = manifest.permissions.map(permission => permission.name)
  const summary = new Intl.ListFormat(currentLanguage, { style: 'short', type: 'conjunction' }).format(
    names.map(name => t('plugins:permissionNames.' + name, { defaultValue: name })),
  )
  return <section ref={sectionRef} tabIndex={-1} className={styles.review} role="region" aria-label={t('plugins:authorize')}
    onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); if (!busy) onCancel() } }}>
    <div className={styles.reviewHeading}><PluginIcon id={manifest.id} name={manifest.name} /><div>
      <h3>{t('plugins:enableNamed', { name: manifest.name })}</h3><span className={styles.meta}>{record.source.publisher && `${record.source.publisher} · `}{source} · v{manifest.version}</span>
    </div></div>
    <dl className={styles.reviewFacts}>
      <div><dt>{t('plugins:accessScope')}</dt><dd>{t('plugins:grantHint')}</dd></div>
      <div><dt>{t('plugins:canDo')}</dt><dd>{summary || t('plugins:noPermissions')}</dd></div>
    </dl>
    {manifest.native && <p className={styles.notice}><Info size={15} aria-hidden="true" />{t('plugins:nativePermissionHint')}</p>}
    {names.includes('memory.personal') && <p className={styles.notice}><Info size={15} aria-hidden="true" />{t('plugins:personalMemoryPermission')}</p>}
    {names.includes('roundtable.run') && <p className={styles.hint}>{t('plugins:roundtableModelHint')}</p>}
    {names.includes('roundtable.attachments.read') && <p className={styles.hint}>{t('plugins:roundtableFilesHint')}</p>}
    <div className={styles.foldList}>
      <PermissionDetails manifest={manifest} />
      <PluginSkills manifest={manifest} />
      <PluginContexts manifest={manifest} />
      <PluginWorkflows manifest={manifest} />
      <PluginWindows manifest={manifest} review />
      <PluginThemes manifest={manifest} />
    </div>
    <div className={styles.reviewActions}><SettingsButton disabled={busy} onClick={onCancel}>{t('plugins:cancel')}</SettingsButton>
      <SettingsButton variant="primary" className={styles.solid} disabled={busy || !canEnable} onClick={onEnable}>{t('plugins:confirmEnable')}</SettingsButton></div>
  </section>
}
