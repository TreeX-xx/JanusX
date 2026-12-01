import { PanelRight } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useAppStore } from '@/stores/app'
import { useRightToolStore } from '@/stores/right-tools'
import { ThemedTooltip } from '../ui/ThemedTooltip'

export function RightDockToggle() {
  const { t } = useI18n('common')
  const collapsed = useAppStore(state => state.panelCollapsed)
  const activeTool = useRightToolStore(state => state.activeToolId)
  const expanded = !collapsed && activeTool !== null
  const preload = useRightToolStore(state => state.preloadPanel)
  const label = t(expanded ? 'common:rightDock.collapseAria' : 'common:rightDock.expandAria')
  return <ThemedTooltip label={label} placement="bottom">
    <button type="button" className="workbench-title-action workbench-panel-toggle workbench-dock-trigger"
      aria-label={label} aria-controls="right-tool-panel" aria-expanded={expanded}
      onPointerEnter={expanded ? undefined : preload} onFocus={expanded ? undefined : preload}
      onClick={() => useRightToolStore.getState().togglePanel()}>
      <PanelRight preserveAspectRatio="none" aria-hidden="true">
        <path className="workbench-panel-toggle-fill" d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4Z" />
      </PanelRight>
    </button>
  </ThemedTooltip>
}
