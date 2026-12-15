import { localExecutionPlatform } from '@/lib/execution-capabilities'
import { PanelsTopLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { MinimizedEditor } from '../../../../shared/ipc/system'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useAppStore } from '@/stores/app'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { ToolboxIcon } from '../ui/ToolboxIcon'
import { useI18n } from '@/i18n/useI18n'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import styles from './RightDock.module.css'

// Note: .agents/notes/workbench/global-tool-layout.md
export function ToolAreaToggle() {
  const { t } = useI18n()
  const hasTools = useGlobalToolsStore(s => !!s.paneTree)
  const collapsed = useGlobalToolsStore(s => s.collapsed)
  const compact = useAuxiliaryPanelsStore(s => s.toolsCompact)
  const workspacePage = useWorkbenchNavigation(s => s.page === 'workspace')
  const workbench = useAppStore(s => s.activeWorkbench)
  const expanded = hasTools && workspacePage && !workbench && !collapsed && !compact
  const label = t(expanded ? 'common:toolGroup.collapseTools' : 'common:toolGroup.expandTools')
  return <ThemedTooltip placement="bottom" label={hasTools ? label : t('common:toolGroup.noOpenTools')}>
    <button type="button" className="workbench-title-action" data-tools-toggle="" disabled={!hasTools}
      aria-label={label} aria-controls="global-tools-region" aria-expanded={expanded}
      onClick={() => expanded ? useGlobalToolsStore.getState().setCollapsed(true)
        : openGlobalTool(() => useGlobalToolsStore.getState().setCollapsed(false))}>
      <ToolboxIcon size={16} strokeWidth={1.6} aria-hidden="true" />
    </button>
  </ThemedTooltip>
}

export function AuxiliaryPanelButtons() {
  const { t } = useI18n()
  const [minimized, setMinimized] = useState<MinimizedEditor[]>([])
  useEffect(() => {
    if (localExecutionPlatform() === 'darwin') return window.electron.window.onMinimizedEditors(setMinimized)
  }, [])
  if (!minimized.length) return null
  return <div className={styles.auxiliaryTools} role="group" aria-label={t('common:toolGroup.auxiliaryPanels')}>
    {minimized.map(editor => {
      const label = `${t('editor:fileEditor.restoreFloating', { title: editor.title })} · ${editor.workspacePath}`
      return <ThemedTooltip key={editor.id} placement="bottom" label={label}>
        <button type="button" className={styles.railButton} aria-label={label}
          onClick={() => window.electron.window.restoreEditor(editor.id)}>
          <PanelsTopLeft size={16} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </ThemedTooltip>
    })}
  </div>
}
