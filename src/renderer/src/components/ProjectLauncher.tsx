import { useWorkbenchPageFocus } from '@/hooks/useWorkbenchPageFocus'
import { useWorkbenchNavigation, type RunConfigDestination } from '@/stores/workbench-navigation'
import { useI18n } from '@/i18n/useI18n'
import ProjectSettings from './ProjectSettings'
import styles from './ProjectLauncher.module.css'

export function ProjectLauncher(target: RunConfigDestination) {
  const { t } = useI18n('editor')
  const panelRef = useWorkbenchPageFocus(true, useWorkbenchNavigation.getState().closeRunConfig, '[data-id="run-project"]')
  return (
    <section data-run-config-page="" ref={panelRef} tabIndex={-1} aria-label={t('common:workspace.launcherTitle')} className={styles.page}>
      <header className={styles.header}>
        <h1>{t('common:workspace.launcherTitle')}</h1>
        <span title={target.projectPath}>{target.projectPath}</span>
      </header>
      <ProjectSettings {...target} />
    </section>
  )
}

export default ProjectLauncher
