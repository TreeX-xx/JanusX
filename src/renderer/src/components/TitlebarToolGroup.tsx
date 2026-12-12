import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
// Note: .agents/notes/plugins/integrations/service-integrations.md — declared CPA launcher in the global tools menu.
import { createPortal } from 'react-dom'
import { ScrollArea } from '@janusx/ui'
import { ChevronDown, LayoutGrid, PanelRightClose, PanelRightOpen, Pin } from 'lucide-react'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { ToolboxIcon } from './ui/ToolboxIcon'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useAuxiliaryPanelsStore } from '@/stores/auxiliary-panels'
import { useToolbarWorkbenches } from '@/extensions/react'
import { installExtensionShortcuts } from '@/extensions/command-shortcuts'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { useI18n } from '@/i18n/useI18n'
import { useAppStore } from '@/stores/app'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorkspaceStore } from '@/stores/workspace'
import { orderedSidebarTools, useSidebarTools } from '@/stores/sidebar-tools'
import { useToolboxEntries, type ToolboxEntry } from './useToolboxEntries'
import sidebarStyles from './Sidebar.module.css'
import styles from './TitlebarToolGroup.module.css'

// Sidebar flyout placement: .agents/notes/workbench/global-tool-layout.md
const MENU_WIDTH = 210
const WINDOW_MARGIN = 8

/**
 * 顶栏全局工具入口：一个可展开的工具菜单。
 *
 * 触发器只有一枚通用工具图标（工具箱=一个控件装多件工具），
 * 展开后是浏览器 / Markdown 与声明 tool-menu 入口的扩展视图，
 * 触发器外形不再随工具数量变化。
 *
 * 每个工具的目标都是"打开中央内容"，与终端流程解耦——没有终端、没有项目时
 * 同样可达。pane 工具走 {@link openGlobalTool}：先翻回工作区正面并收起遮挡的
 * 工作台，再打开目标 pane；工作台插件直接打开或定位自身，保留当前实例。
 * 本组与其余工作台入口同排，由竖分隔线隔开
 * （见 markdown-pane-entry.md 的顶栏分组）。
 *
 * 全局工具只有一个实例；重复点击定位原工具，并展开已收起的工具区。
 */
export function TitlebarToolGroup({ sidebar = false, collapsed = false, hidden = false, onToolSelected }: { sidebar?: boolean; collapsed?: boolean; hidden?: boolean; onToolSelected?: () => void } = {}) {
  const tools = useToolboxEntries()
  const pinned = useSidebarTools(state => state.pinned)
  const shortcuts = orderedSidebarTools(pinned, tools)
  const { t } = useI18n()
  const paneTree = useGlobalToolsStore((s) => s.paneTree)
  const toolsCollapsed = useGlobalToolsStore(s => s.collapsed)
  const toolsCompact = useAuxiliaryPanelsStore(s => s.toolsCompact)
  const activeWorkbench = useAppStore(s => s.activeWorkbench)
  const workspaceVisible = useWorkbenchNavigation(s => s.page === 'workspace' && !s.settings && !s.runConfig)
  const toolsVisible = workspaceVisible && !activeWorkbench && !toolsCollapsed && !toolsCompact
  const PanelIcon = toolsVisible ? PanelRightClose : PanelRightOpen
  useEffect(() => installExtensionShortcuts(window), [])
  const [menuOpen, setMenuOpen] = useState(false)
  useBrowserOcclusion(menuOpen)
  const comboRef = useRef<HTMLDivElement | null>(null)

  const menuRef = useRef<HTMLDivElement>(null)
  const [menuPosition, setMenuPosition] = useState<CSSProperties>({})
  useLayoutEffect(() => {
    if (!sidebar || !menuOpen) return
    if (hidden) {
      setMenuOpen(false)
      return
    }
    const anchor = comboRef.current
    if (!anchor) return
    const rail = anchor.closest('aside')
    const update = () => {
      const rect = anchor.getBoundingClientRect()
      const width = Math.min(MENU_WIDTH, window.innerWidth - 2 * WINDOW_MARGIN)
      const right = (rail?.getBoundingClientRect().right ?? rect.right) + 6
      const maxLeft = window.innerWidth - WINDOW_MARGIN - width
      const beside = right <= maxLeft
      const left = beside ? right : Math.max(WINDOW_MARGIN, Math.min(rect.left, maxLeft))
      const top = beside ? rect.top : rect.bottom + 4
      setMenuPosition({ top, left, width, maxHeight: Math.max(0, window.innerHeight - top - WINDOW_MARGIN) })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(anchor)
    if (rail) observer.observe(rail)
    rail?.addEventListener('transitionend', update)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      rail?.removeEventListener('transitionend', update)
      window.removeEventListener('resize', update)
    }
  }, [menuOpen, sidebar, hidden])

  useOutsidePress(menuOpen, target => Boolean(comboRef.current?.contains(target) || menuRef.current?.contains(target)), () => setMenuOpen(false))
  useEffect(() => {
    if (!menuOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMenuOpen(false)
        comboRef.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen])

  const pick = (tool: ToolboxEntry) => {
    setMenuOpen(false)
    onToolSelected?.()
    // Reopening the active workbench must preserve its page and return target.
    if (tool.workbench) void tool.open()
    else openGlobalTool(tool.open)
  }

  const menu = menuOpen && <div ref={menuRef} className={styles.menu} data-sidebar-flyout={sidebar || undefined}
    style={sidebar ? menuPosition : undefined} role="menu" aria-label={t('common:toolGroup.aria')}>
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                role="menuitem"
                className={styles.menuItem}
                data-id={tool.id}
                disabled={tool.disabled}
                title={tool.actionLabel}
                aria-label={tool.actionLabel}
                aria-description={pinned.includes(tool.id) ? t('common:toolGroup.pinned') : undefined}
                onClick={() => pick(tool)}
              >
                {tool.icon}
                <span className={styles.menuLabel}>{tool.workbench && tool.opened ? tool.actionLabel : tool.label}</span>
                {pinned.includes(tool.id) && <Pin className={styles.pinMark} size={12} aria-hidden="true" />}
                {tool.opened && <span className={styles.menuBadge}>{t('common:toolGroup.openedBadge')}</span>}
              </button>
            ))}
            {sidebar && paneTree && <button type="button" role="menuitem" className={styles.menuItem}
              onClick={() => {
                setMenuOpen(false)
                onToolSelected?.()
                if (toolsVisible) useGlobalToolsStore.getState().setCollapsed(true)
                else openGlobalTool(() => useGlobalToolsStore.getState().setCollapsed(false))
              }}>
              <PanelIcon className={styles.menuIcon} size={14} strokeWidth={1.5} aria-hidden="true" />
              <span className={styles.menuLabel}>{t(toolsVisible ? 'common:toolGroup.collapseTools' : 'common:toolGroup.expandTools')}</span>
            </button>}
          </div>

  return (
    <div className={styles.group} data-sidebar={sidebar || undefined} data-collapsed={collapsed || undefined} aria-label={t('common:toolGroup.aria')}>
      <div className={styles.combo} ref={comboRef}>
        <ThemedTooltip label={t('common:toolGroup.triggerAction')} disabled={menuOpen} placement={collapsed ? 'left' : 'top'}>
          <button
            type="button"
            className={`${styles.trigger}${menuOpen ? ` ${styles.triggerOpen}` : ''}`}
            data-id="tool-menu"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t('common:toolGroup.triggerAction')}
            onKeyDown={event => {
              if (event.key === 'ArrowDown' || (event.key === 'Tab' && menuOpen && !event.shiftKey)) {
                event.preventDefault()
                setMenuOpen(true)
                requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus())
              }
            }}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {sidebar ? <><LayoutGrid size={15} strokeWidth={1.6} aria-hidden="true" /><span data-sidebar-label>{t('common:navigation.toolbox')}</span></> : <><ToolboxIcon className={styles.icon} size={16} strokeWidth={1.5} aria-hidden="true" />
            <ChevronDown className={styles.chevron} size={11} strokeWidth={2} aria-hidden="true" /></>}
          </button>
        </ThemedTooltip>

        {menuOpen && (sidebar ? createPortal(menu, document.body) : menu)}
      </div>
      {sidebar && shortcuts.length > 0 && <ScrollArea axis="y" className={styles.shortcuts}>
        {shortcuts.map(tool => (
          <ThemedTooltip key={tool.id} label={tool.label} disabled={!collapsed} placement="left">
            <button type="button" className={sidebarStyles.navRow} disabled={tool.disabled}
              aria-label={tool.label} data-sidebar-tool={tool.id}
              onClick={() => pick(tool)}>
              {tool.icon}<span data-sidebar-label>{tool.label}</span>
            </button>
          </ThemedTooltip>
        ))}
      </ScrollArea>}
    </div>
  )
}

/** 工具组与工作台分组之间的竖分隔线；没有可见工作台按钮时收起。 */
export function TitlebarToolSeparator() {
  const projectOpen = useWorkspaceStore(s => Boolean(s.activeWorkspaceId))
  if (!useToolbarWorkbenches(projectOpen).length) return null
  return <span className={styles.separator} aria-hidden="true" />
}
