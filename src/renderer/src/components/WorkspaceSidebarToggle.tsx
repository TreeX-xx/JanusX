import { PanelLeft } from 'lucide-react'
import type { WorkspaceSidebarLayout } from '@/hooks/useWorkspaceSidebar'
import { useI18n } from '@/i18n/useI18n'

export function WorkspaceSidebarToggle({ layout }: { layout: WorkspaceSidebarLayout }) {
  const { t } = useI18n()
  const label = t(layout.triggerCloses ? 'common:workspace.collapseAria' : 'common:workspace.expandAria')
  return <button type="button" className="workbench-title-action" aria-label={label} title={label}
    aria-controls="workspace-sidebar-content" aria-expanded={layout.visible} {...layout.triggerProps}>
    <PanelLeft aria-hidden="true" />
  </button>
}
