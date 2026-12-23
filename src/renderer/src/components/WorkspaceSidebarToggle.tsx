import { PanelLeft } from 'lucide-react'
import type { WorkspaceSidebarLayout } from '@/hooks/useWorkspaceSidebar'
import { useI18n } from '@/i18n/useI18n'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { QuickSplit } from './QuickSplit'

export function WorkspaceSidebarToggle({ layout }: { layout: WorkspaceSidebarLayout }) {
  const { t } = useI18n()
  const label = t(layout.visible ? 'common:workspace.collapseAria' : 'common:workspace.expandAria')
  return <>
    <QuickSplit layout={layout} />
    <ThemedTooltip label={label} placement="bottom">
      <button type="button" className="workbench-title-action workbench-panel-toggle workbench-sidebar-trigger" aria-label={label}
        aria-controls="workspace-sidebar-content" aria-expanded={layout.visible} {...layout.triggerProps}>
        <PanelLeft preserveAspectRatio="none" aria-hidden="true">
          <path className="workbench-panel-toggle-fill" d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4Z" />
        </PanelLeft>
      </button>
    </ThemedTooltip>
  </>
}
