import { Button, SettingsRow, SettingsSection } from '@janusx/ui'
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { orderedSidebarTools, useSidebarTools } from '@/stores/sidebar-tools'
import { useToolboxEntries } from './useToolboxEntries'
import { Select } from './ui/Select'
import styles from './AppSettingsModal.module.css'

export function SidebarToolsSettings() {
  const { t } = useI18n('settings')
  const tools = useToolboxEntries()
  const { pinned, pin, unpin, swap } = useSidebarTools()
  const shortcuts = orderedSidebarTools(pinned, tools)
  const available = tools.filter(tool => !pinned.includes(tool.id))

  return <SettingsSection heading={t('general.sidebarTools.heading')}>
    <SettingsRow className={styles.generalRow}>
      <p id="sidebar-tools-help" className={styles.generalHelp}>{t('general.sidebarTools.help')}</p>
      <Select value="" placeholder={t(available.length ? 'general.sidebarTools.add' : 'general.sidebarTools.allPinned')}
        ariaLabel={t('general.sidebarTools.add')} ariaDescribedBy="sidebar-tools-help"
        prefix={<Plus size={14} aria-hidden="true" />} disabled={!available.length}
        options={available.map(tool => ({ value: tool.id, label: tool.label, icon: tool.icon }))}
        onChange={pin} />
    </SettingsRow>
    {shortcuts.map((tool, index) => {
      const previous = shortcuts[index - 1]
      const next = shortcuts[index + 1]
      const name = { name: tool.label }
      return <SettingsRow className={styles.shortcutRow} key={tool.id}>
        <span className={styles.shortcutName} data-pinned-tool={tool.id}>{tool.icon}<span>{tool.label}</span></span>
        <div className={styles.shortcutActions}>
          <Button variant="ghost" size="icon" aria-label={t('general.sidebarTools.up', name)}
            title={t('general.sidebarTools.up', name)} disabled={!previous} onClick={() => swap(tool.id, previous.id)}>
            <ArrowUp size={15} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('general.sidebarTools.down', name)}
            title={t('general.sidebarTools.down', name)} disabled={!next} onClick={() => swap(tool.id, next.id)}>
            <ArrowDown size={15} />
          </Button>
          <Button variant="ghost" size="icon" aria-label={t('general.sidebarTools.unpin', name)}
            title={t('general.sidebarTools.unpin', name)} onClick={() => unpin(tool.id)}>
            <X size={15} />
          </Button>
        </div>
      </SettingsRow>
    })}
  </SettingsSection>
}
