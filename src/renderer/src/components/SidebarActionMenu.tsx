import type { KeyboardEvent, ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { ActionMenu } from './ui/ActionMenu'
import styles from './Sidebar.module.css'

// Note: .agents/notes/sessions/workspace-row-actions-menu.md
export function SidebarActionMenu({ label, children, summary, onOpen }: {
  label: string; children: ReactNode; summary?: ReactNode; onOpen?: () => void
}) {
  return <span className={styles.actionSlot}>
    {summary && <span className={styles.actionSummary}>{summary}</span>}
    <ActionMenu label={label} placement="right-start" onOpen={onOpen} triggerClassName={styles.actionTrigger}
      icon={<Ellipsis size={15} strokeWidth={1.8} aria-hidden="true" />}>
      {children}
    </ActionMenu>
  </span>
}

export function openSidebarRowActions(row: HTMLElement) {
  const trigger = row.querySelector<HTMLButtonElement>('[data-action-menu-trigger]')
  if (!trigger) return false
  if (trigger.getAttribute('aria-expanded') === 'false') trigger.click()
  return true
}

export function handleSidebarMenuShortcut(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
  const row = (event.target as HTMLElement).closest<HTMLElement>('[data-sidebar-action-row]')
  if (row && openSidebarRowActions(row)) {
    event.preventDefault()
    event.stopPropagation()
  }
}
