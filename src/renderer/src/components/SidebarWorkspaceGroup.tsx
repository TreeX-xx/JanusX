import { useLayoutEffect, useRef, useState, type DragEventHandler, type ReactNode } from 'react'
import type { WorkspaceSidebarGroup } from '@/types'
import { useI18n } from '@/i18n/useI18n'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { SidebarActionMenu, openSidebarRowActions } from './SidebarActionMenu'
import styles from './Sidebar.module.css'

// Note: .agents/notes/workbench/terminal-sidebar-states.md
function GroupFolders() {
  return <svg className={styles.groupFolders} width="23" height="23" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className={styles.rearFolder} d="M2.5 15.5V5.8c0-1 .8-1.8 1.8-1.8h3.1l2 2H16c1 0 1.8.8 1.8 1.8" />
    <path d="M5.5 18.5V9.4c0-.9.7-1.6 1.6-1.6h3.3l1.9 2h5.6c1 0 1.7.7 1.7 1.7v6.8" />
    <path className={styles.folderFlap} d="M5.5 12.3H18c.9 0 1.6.7 1.6 1.6v4.6c0 .9-.7 1.6-1.6 1.6H7.1c-.9 0-1.6-.7-1.6-1.6z" />
  </svg>
}

interface Props {
  group: WorkspaceSidebarGroup
  count: number
  expanded: boolean
  active: boolean
  hasHiddenSplit: boolean
  dropTarget: boolean
  renameInput?: ReactNode
  onToggle: () => void
  onOpenActions: () => void
  onRename: () => void
  onUngroup: () => void
  onDragOver: DragEventHandler<HTMLDivElement>
  onDrop: DragEventHandler<HTMLDivElement>
  children: () => ReactNode
}

export function SidebarWorkspaceGroup({ group, count, expanded, active, hasHiddenSplit, dropTarget, renameInput,
  onToggle, onOpenActions, onRename, onUngroup, onDragOver, onDrop, children }: Props) {
  const { t } = useI18n('common')
  const panel = useRef<HTMLDivElement>(null)
  const [retained, setRetained] = useState(expanded)
  const panelId = `workspace-group-members-${group.id}`

  // Release member list watchers after the exit transition. Reopening cancels that cleanup.
  useLayoutEffect(() => {
    if (expanded) {
      setRetained(true)
      return
    }
    const transitions = panel.current?.getAnimations() ?? []
    if (!transitions.length) {
      setRetained(false)
      return
    }
    let closing = true
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (closing) setRetained(false)
    })
    return () => { closing = false }
  }, [expanded])

  return <div className={styles.groupSection}>
    <div className={styles.groupHeader} data-sidebar-action-row="" data-expanded={expanded} data-active={active} data-drop-target={dropTarget}
      data-contains-split={hasHiddenSplit || undefined}
      onContextMenu={event => {
        if (renameInput) return
        event.preventDefault()
        event.stopPropagation()
        openSidebarRowActions(event.currentTarget)
      }} onDragOver={onDragOver} onDrop={onDrop}>
      {renameInput ? <><GroupFolders />{renameInput}</> :
        <ThemedTooltip label={t('workspace.groupCountTitle', { name: group.name, count })}>
          <button type="button" className={styles.groupToggle} aria-expanded={expanded} aria-controls={panelId}
            aria-description={hasHiddenSplit ? t('navigation.containsSplitTerminal') : undefined}
            onClick={onToggle} onKeyDown={event => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              if ((event.key === 'ArrowRight') !== expanded) onToggle()
            }}>
            <GroupFolders />
            <span className={styles.groupName}>{group.name}</span>
          </button>
        </ThemedTooltip>}
      {!expanded && active && <span aria-hidden="true" className={styles.groupActiveDot} />}
      {renameInput ? <span className={styles.terminalCount}>{count}</span> :
        <SidebarActionMenu label={`${group.name} · ${t('workspace.moreActions')}`} onOpen={onOpenActions}
          summary={<span className={styles.terminalCount}>{count}</span>}>
          <button type="button" onClick={onRename}>{t('workspace.renameGroup')}</button>
          <button type="button" onClick={onUngroup}>{t('workspace.ungroup')}</button>
        </SidebarActionMenu>}
    </div>
    <div ref={panel} id={panelId} className={styles.workspaceChildList} aria-hidden={!expanded} {...(!expanded ? { inert: '' } : {})}>
      <div className="min-h-0 overflow-hidden">{(expanded || retained) && children()}</div>
    </div>
  </div>
}
