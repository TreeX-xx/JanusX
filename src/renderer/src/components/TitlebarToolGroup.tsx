import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { FileText, LayoutGrid, Pin } from 'lucide-react'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { useToolbarWorkbenches } from '@/extensions/react'
import { installExtensionShortcuts } from '@/extensions/command-shortcuts'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { useI18n } from '@/i18n/useI18n'
import { useEditorStore } from '@/stores/editor'
import { useWorkspaceStore } from '@/stores/workspace'
import { orderedSidebarTools, useSidebarTools } from '@/stores/sidebar-tools'
import { useToolboxEntries, type ToolboxEntry } from './useToolboxEntries'
import styles from './TitlebarToolGroup.module.css'

function OpenDocuments({ dismiss }: { dismiss: () => void }) {
  const { t } = useI18n()
  const files = useEditorStore(s => s.openFiles)
  const embedded = useEditorStore(s => s.isEmbedded)
  const active = useEditorStore(s => s.activeFileId)
  if (!embedded || !files.length) return null
  return <div role="group" aria-label={t('common:toolGroup.documents')}>
    <div className={styles.section}>{t('common:toolGroup.documents')}</div>
    {files.map(file => <button key={file.id} type="button" role="menuitem" className={styles.menuItem}
      title={file.absolutePath} aria-current={active === file.id || undefined}
      onClick={() => {
        dismiss()
        const editor = useEditorStore.getState()
        editor.setActiveFile(file.id)
        editor.showPanel()
      }}>
      <FileText className={styles.menuIcon} size={16} aria-hidden="true" />
      <span className={styles.menuLabel}>{file.name}</span>
      {file.isDirty && <span aria-hidden="true">●</span>}
    </button>)}
  </div>
}

// Keep extension shortcuts installed even when the titlebar is temporarily hidden.
export function TitlebarToolGroup({ hidden = false }: { hidden?: boolean }) {
  const { t } = useI18n()
  const tools = useToolboxEntries()
  const pinned = useSidebarTools(s => s.pinned)
  const project = useWorkspaceStore(s => s.workspaces.find(w => w.id === s.activeWorkspaceId)?.name)
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<CSSProperties>({})
  const dismiss = () => setOpen(false)
  useEffect(() => installExtensionShortcuts(window), [])
  useBrowserOcclusion(open)
  useOutsidePress(open, node => Boolean(anchor.current?.contains(node) || menu.current?.contains(node)), dismiss)

  useLayoutEffect(() => {
    if (!open) return
    if (hidden) { setOpen(false); return }
    const update = () => {
      const rect = anchor.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.min(252, window.innerWidth - 16)
      const top = rect.bottom + 7
      setPosition({ width, top, left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
        maxHeight: Math.max(0, window.innerHeight - top - 8) })
    }
    update()
    window.addEventListener('resize', update)
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      anchor.current?.focus()
    }
    document.addEventListener('keydown', keydown)
    return () => {
      window.removeEventListener('resize', update)
      document.removeEventListener('keydown', keydown)
    }
  }, [open, hidden])

  const pick = (tool: ToolboxEntry) => {
    dismiss()
    if (tool.workbench) void tool.open()
    else openGlobalTool(tool.open)
  }
  const focusFirst = () => requestAnimationFrame(() => menu.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus())
  const remaining = tools.filter(tool => !pinned.includes(tool.id))
  const groups = [
    { id: 'pinned', label: t('common:toolGroup.pinned'), entries: orderedSidebarTools(pinned, tools) },
    { id: 'project', label: [t('common:toolGroup.project'), project].filter(Boolean).join(' · '), entries: remaining.filter(tool => tool.project) },
    { id: 'global', label: t('common:toolGroup.global'), entries: remaining.filter(tool => !tool.project) },
  ]
  return <div className={styles.group}>
    <ThemedTooltip label={t('common:navigation.toolbox')} disabled={open} placement="bottom">
      <button ref={anchor} type="button" className={styles.trigger} data-id="tool-menu"
        aria-haspopup="menu" aria-controls={open ? menuId : undefined} aria-expanded={open}
        aria-label={t('common:toolGroup.triggerAction')}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || (event.key === 'Tab' && open && !event.shiftKey)) {
            event.preventDefault()
            setOpen(true)
            focusFirst()
          } else if (event.key === 'Tab' && open) dismiss()
        }}
        onClick={event => {
          setOpen(!open)
          if (!open && event.detail === 0) focusFirst()
        }}>
        <span aria-hidden="true">{t('common:navigation.toolbox')}</span>
        <LayoutGrid className={styles.icon} size={16} strokeWidth={1.65} aria-hidden="true" />
      </button>
    </ThemedTooltip>
    {open && createPortal(<div ref={menu} id={menuId} className={styles.menu} style={position}
      role="menu" aria-label={t('common:toolGroup.aria')}
      onKeyDown={event => {
        if (event.key === 'Tab') {
          dismiss()
          anchor.current?.focus()
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
        const index = items.indexOf(document.activeElement as HTMLButtonElement)
        const delta = event.key === 'ArrowDown' ? 1 : -1
        items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + delta + items.length) % items.length]?.focus()
      }}>
      {groups.map(group => group.entries.length > 0 && <div key={group.id} role="group" aria-label={group.label}>
        <div className={styles.section} title={group.label}>{group.label}</div>
        {group.entries.map(tool => <button key={tool.id} type="button" role="menuitem" className={styles.menuItem}
          data-id={tool.id} disabled={tool.disabled} title={tool.actionLabel} aria-label={tool.actionLabel}
          aria-description={pinned.includes(tool.id) ? t('common:toolGroup.pinned') : undefined}
          onClick={() => pick(tool)}>
          {tool.icon}
          <span className={styles.menuLabel}>{tool.workbench && tool.opened ? tool.actionLabel : tool.label}</span>
          {group.id === 'pinned' && <Pin className={styles.pinMark} size={12} aria-hidden="true" />}
          {tool.opened && <span className={styles.menuBadge}>{t('common:toolGroup.openedBadge')}</span>}
        </button>)}
      </div>)}
      <OpenDocuments dismiss={dismiss} />
    </div>, document.body)}
  </div>
}

/** 工具组与工作台分组之间的竖分隔线；没有可见工作台按钮时收起。 */
export function TitlebarToolSeparator() {
  const projectOpen = useWorkspaceStore(s => Boolean(s.activeWorkspaceId))
  if (!useToolbarWorkbenches(projectOpen).length) return null
  return <span className={styles.separator} aria-hidden="true" />
}
