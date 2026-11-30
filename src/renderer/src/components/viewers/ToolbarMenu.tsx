import { useContext, type ReactNode } from 'react'
import { Ellipsis, type LucideIcon } from 'lucide-react'
import { ActionMenu } from '../ui/ActionMenu'
import { ViewerActive } from './ViewerToolbar'

export function ToolbarMenu({ label, children, icon: Icon = Ellipsis }: { label: string; children: ReactNode; icon?: LucideIcon }) {
  const active = useContext(ViewerActive)
  return <ActionMenu label={label} icon={<Icon size={15} aria-hidden="true" />} active={active} triggerClassName="shell-icon-btn viewer-icon">
    {children}
  </ActionMenu>
}
