import { useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { useToolbarWorkbenches } from '@/extensions/react'
import { openExtensionView } from '@/extensions/workbench'
import { Puzzle } from 'lucide-react'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { useI18n } from '@/i18n/useI18n'
import styles from './WorkbenchSwitcher.module.css'

export function WorkbenchSwitcher() {
  const { t } = useI18n()
  const activeWorkbench = useAppStore((s) => s.activeWorkbench)
  const projectOpen = useWorkspaceStore(s => Boolean(s.activeWorkspaceId))
  const pluginWorkbenches = useToolbarWorkbenches(projectOpen)

  return (
    <div className={styles.switcher} data-open={activeWorkbench ?? 'none'} aria-label={t('common:workbench.switcherAria')}>
      {pluginWorkbenches.map(view => {
        const Icon = view.icon ?? Puzzle
        return <ThemedTooltip key={view.id} label={`${view.extensionId} · ${view.title}`}>
          <button type="button" className={styles.button} data-id={view.id}
            data-status={activeWorkbench === view.id ? 'active' : 'idle'} aria-pressed={activeWorkbench === view.id}
            aria-label={`${view.extensionId} · ${view.title}`}
            onClick={() => activeWorkbench === view.id ? useAppStore.getState().closePluginWorkbench() : openExtensionView(view.id)}>
            <Icon className={styles.icon} /><span className={styles.led} aria-hidden="true" />
          </button>
        </ThemedTooltip>
      })}
    </div>
  )
}
