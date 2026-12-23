import { localExecutionPlatform } from '@/lib/execution-capabilities'
import { PanelRight, PanelsTopLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { MinimizedEditor } from '../../../../shared/ipc/system'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { useWorkspaceStore } from '@/stores/workspace'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useAppStore } from '@/stores/app'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { RightDockToggle } from './RightDockToggle'
import { useRightToolStore } from '@/stores/right-tools'
import { useI18n } from '@/i18n/useI18n'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import styles from './RightDock.module.css'

// weave:workbench-aux-panels
// The visible inspector takes priority. Otherwise restore the open tool pane.
export function RightPanelToggle() {
  const hasTools = useGlobalToolsStore(s => Boolean(s.paneTree))
  const hasInspector = useRightToolStore(s => s.activeToolId !== null)
  const inspectorHidden = useAppStore(s => s.panelCollapsed)
  const project = useWorkspaceStore(s => s.activeWorkspaceId)
  return (hasTools || project) && (!hasInspector || inspectorHidden) ? <ToolAreaToggle /> : <RightDockToggle />
}

export function ToolAreaToggle() {
  const { t } = useI18n()
  const hasTools = useGlobalToolsStore(s => !!s.paneTree)
  const project = useWorkspaceStore(s => s.activeWorkspaceId)
  const collapsed = useGlobalToolsStore(s => s.collapsed)
  const compact = useAuxiliaryPanelsStore(s => s.toolsCompact)
  const workspacePage = useWorkbenchNavigation(s => s.page === 'workspace')
  const workbench = useAppStore(s => s.activeWorkbench)
  const expanded = hasTools && workspacePage && !workbench && !collapsed && !compact
  const label = t(expanded ? 'common:toolGroup.collapseTools' : 'common:toolGroup.expandTools')
  return <ThemedTooltip placement="bottom" label={hasTools ? label : t(project ? 'common:rightTool.tool.files.title' : 'common:toolGroup.noOpenTools')}>
    <button type="button" className="workbench-title-action workbench-panel-toggle" data-tools-toggle="" disabled={!hasTools && !project}
      aria-label={label} aria-controls="global-tools-region" aria-expanded={expanded}
      onClick={() => {
        // Navigating to the current workspace again would discard the inline launcher.
        const entry = useWorkbenchNavigation.getState().sessionEntry
        if (expanded) useGlobalToolsStore.getState().setCollapsed(true)
        else if (hasTools && workspacePage && !workbench && entry?.page === 'compose' && !entry.compact) {
          useGlobalToolsStore.getState().setCollapsed(false)
        } else openGlobalTool(() => hasTools ? useGlobalToolsStore.getState().setCollapsed(false) : useRightToolStore.getState().openTool('files'))
      }}>
      <PanelRight size={16} strokeWidth={1.6} aria-hidden="true">
        <path className="workbench-panel-toggle-fill" d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4Z" />
      </PanelRight>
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
