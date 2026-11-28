import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useAppStore } from '@/stores/app'
import { useI18n } from '@/i18n/useI18n'

export function WorkspaceSidebarToggle() {
  const { t } = useI18n()
  const collapsed = useAppStore(s => s.sidebarCollapsed)
  const label = t(collapsed ? 'common:workspace.expandAria' : 'common:workspace.collapseAria')
  return <button type="button" className="workbench-title-action" aria-label={label} title={label}
    aria-controls="workspace-sidebar-content" aria-expanded={!collapsed} onClick={useAppStore.getState().toggleSidebar}>
    {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
  </button>
}
