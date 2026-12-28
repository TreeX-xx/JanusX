import { dividerHighlight } from '@/lib/divider-highlight'
import { useReducedMotion } from '@/lib/motion-preference'
import { Button, ScrollArea } from '@janusx/ui'
import { memo, useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type Dispatch, type SetStateAction, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useShallow } from 'zustand/react/shallow'
import { QuickSplitSizes, useQuickSplitContent } from './QuickSplit'
import { ArrowLeftRight, ChevronDown, ChevronUp, Ellipsis, Maximize, Minimize2, PanelsTopLeft, Plus, Puzzle, SquareTerminal, X } from 'lucide-react'
import { SuperAgentWorkspace } from './janus/SuperAgentWorkspace'
import { returnToSuperAgent } from '@/design/open-preview'
import { findSuperAgentPreviewSplit, SUPERAGENT_PREVIEW_MIN_WIDTH, superAgentPreviewSplitElementId } from '@/lib/superagent-preview-split'
import { PANEL_RESTORE_MARGIN } from '@/lib/auxiliary-layout'
import { PaneContentLabel, PaneContentPicker, type PaneContentPickerProps } from './PaneContentPicker'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { AuxiliaryPanelCollapseButton } from './ui/AuxiliaryPanelCollapseButton'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { FileEditor } from './FileEditor'
import { useEditorStore } from '@/stores/editor'
import { GlobalToolsLayout } from './GlobalToolsLayout'
import { openSessionLauncher } from '@/lib/session-launcher'
import { useSessionLauncherRequest } from '@/stores/workbench-navigation'
import { TerminalSelector } from './TerminalSelector'
import { canRestoreQuickSplit, useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useAppStore } from '@/stores/app'
import { useBrowserStore } from '@/stores/browser'
import { BrowserSurface } from './browser/BrowserSurface'
import { destroyBrowserSurface, popOutBrowserSurface } from '@/services/browser'
import { TerminalContextIndicator, TerminalUsageCard } from './TerminalUsageDetails'
import { CodexQuotaIndicator, useCodexQuotaEvents } from './CodexQuotaIndicator'
import { FooterUsagePopoverGroup } from './FooterUsagePopover'
import { MarkdownPane } from './MarkdownPane'
import { ExtensionViewHost } from '@/extensions/ExtensionViewHost'
import { useExtensionCommands, useExtensionViews } from '@/extensions/react'
import { extensionCommands } from '@/extensions/commands'
import { extensionRegistry } from '@/extensions/registry'
import { openExtensionView } from '@/extensions/workbench'
import {
  applyTerminalDraftLifecycle,
  clampDrawerHeight,
  DRAWER_MIN_HEIGHT,
  DRAWER_MIN_PANE_HEIGHT,
  getDrawerPanelId,
} from './note/quick-note-behavior'
import { CLITerminal } from './CLITerminal'
import { AgentSessionPane } from './AgentSessionPane'
import { TurnChangeIsland } from './TurnChangeIsland'
import { HoldToConfirm } from './ui/HoldToConfirm'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useI18n } from '@/i18n/useI18n'
import { getContextPopoverPosition, type PopoverAnchorRect, type PopoverSize } from './context-popover-position'
import {
  modelLabel,
  providerLabel,
} from '@/lib/terminal-labels'
import type { TerminalPreset, Terminal } from '@/types'
import {
  getActiveBrowserTabDragId,
  getActiveTerminalDragId,
  hasBrowserTabDrag,
  hasTerminalDrag,
  hasWorkspaceFileDrag,
  readBrowserTabDragData,
  readTerminalDragData,
} from '@/lib/terminal-file-reference'
import {
  activePaneTab,
  findTerminalPane,
  getLeafPanes,
  hasSelectedBlueprint,
  type PaneDropEdge,
  type ExtensionPaneContent,
  type PaneContent,
  type WorkspacePaneLeaf,
  type WorkspacePaneNode,
  type WorkspacePaneSplit,
} from '@/lib/workspace-pane'
import { midpointInsertIndex, SPLIT_RATIO_EQUAL } from '@/lib/pane-drop-hint'
import { animatePaneArrival, createPaneDropPreview } from '@/lib/pane-drop-preview'
import { startPaneTabDrag } from '@/lib/pane-tab-drag'
import { attachWheelScrollX, revealStripItem } from '@/lib/wheel-scroll-x'
import { getTerminalStatusVisual } from '@/lib/terminal-sidebar-visual'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import {
  describeShellEntry,
  listVisibleCliPresets,
  listVisibleShellEntries,
  type ShellProfilesSettings,
} from '../../../shared/shellProfiles'
import { useShellProfilesStore } from '@/stores/shell-profiles'
import { useThemeStore } from '@/stores/theme'
import {
  launchTerminalPreset,
  retryTerminalCreate,
  warmDefaultShellCache,
  warmShellProfilesCache,
  warmTerminalCreatePath,
} from '@/lib/terminal-launch'
// Note: terminal event subscriptions (created/status/exit/focus) are owned by
// App via useTerminalLifecycle — mounting them here dropped main-side launches
// whenever this area was unmounted (empty pane tree).
import { useTurnChangesStore } from '@/stores/turn-changes'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { SlidingSelection } from '@/components/shared/SlidingSelection'
import { TerminalStatusLight } from '@/components/ui/TerminalStatusLight'
import { TerminalPresetIcon } from '@/components/ui/TerminalPresetIcon'
import { TerminalInstallBadge } from '@/components/ui/TerminalInstallBadge'
import styles from './TerminalArea.module.css'
import {
  buildWorkspaceTerminalSurfaces,
  GLOBAL_PANE_SCOPE,
  HOT_WORKSPACE_EVICTION_GRACE_MS,
  MAX_HOT_WORKSPACE_SURFACES,
  touchWorkspaceSurfaceRecency,
} from '@/lib/workspace-front-surface'

/** 新建终端菜单项：CLI 预设卡片 + 用户自建 shell 条目（默认项带标记）。 */
interface TerminalPresetOption {
  key: string
  type: TerminalPreset
  name: string
  /** shell 条目的完整启动行，菜单行放不下，走 tooltip。 */
  command?: string
  shellProfileId?: string
  isDefaultShell?: boolean
}

function createPreset(type: TerminalPreset): TerminalPresetOption {
  return { key: type, type, name: getTerminalPresetMeta(type).label }
}

/**
 * 菜单内容按「已配置 + 显示」过滤：shell 条目在前（默认项带标记），其后是可见的
 * CLI 预设卡片。隐藏只影响这里，已有终端与会话照常运行。
 */
function buildTerminalMenuItems(settings: ShellProfilesSettings): TerminalPresetOption[] {
  const shellEntries: TerminalPresetOption[] = listVisibleShellEntries(settings).map((entry) => ({
    key: `shell:${entry.id}`,
    type: 'shell' as TerminalPreset,
    name: entry.name,
    command: describeShellEntry(entry),
    shellProfileId: entry.id,
    isDefaultShell: entry.isDefault,
  }))
  const cliPresets = listVisibleCliPresets(settings).map(createPreset)
  return [...shellEntries, ...cliPresets]
}

// 收起态 24×24 圆角 4,与工具栏相邻 h-6 w-6 rounded 按钮对齐
const TERMINAL_MENU_COLLAPSED_SIZE = 24
// 展开态为 portal 浮层（2 列 x 3 行，与空态 TerminalSelector 同取 6 的约数），
// 不占 tab 条宽度；窄 pane / 窄窗口下靠 getContextPopoverPosition 钳制在视口内。
// 不再用“展开宽度写死 = f(类型数量)”的内联胶囊——类型从 4 加到 6 时旧 166px
// 会把后两个图标裁掉，加第 7 个又得重算。
const TERMINAL_MENU_PANEL_WIDTH = 240
// 分组后（Shell 整行 + CLI 两列网格 + 两个分区标题）面板比早期纯网格高，
// 预估值只用于挂载首帧的视口钳制，量到真实尺寸后由 useLayoutEffect 纠正。
const TERMINAL_MENU_PANEL_ESTIMATED_HEIGHT = 240
// 收回动画时长：关闭时先播 terminal-menu-out 再卸载，与弹入 140ms 对称
const TERMINAL_MENU_EXIT_MS = 120

interface ToolPaneLocation {
  element: HTMLDivElement
  paneId: string
  visible: boolean
  focused: boolean
  toolbarHost: HTMLDivElement | null
}

function ToolPaneSlot({ register, paneId, active, visible, focused, toolbarHost }: Omit<ToolPaneLocation, 'element'> & {
  active: boolean
  register: Dispatch<SetStateAction<ToolPaneLocation | null>>
}) {
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = root.current!
    register({ element, paneId, visible, focused, toolbarHost })
    return () => register(current => current?.element === element ? null : current)
  }, [register, paneId, visible, focused, toolbarHost])
  return <div ref={root} className="absolute inset-0" hidden={!active} aria-hidden={!active} {...(!active ? { inert: '' } : {})} />
}

// Keep the portal target stable across pane-tree changes so moving a tab preserves its editor or composer.
function ResidentToolPane({ location, children }: { location: ToolPaneLocation | null; children: ReactNode }) {
  const [target] = useState(() => {
    const element = document.createElement('div')
    element.className = 'h-full'
    return element
  })
  const slot = location?.element
  useLayoutEffect(() => {
    slot?.appendChild(target)
    return () => target.remove()
  }, [slot, target])
  const focusPane = () => {
    if (location && !location.focused) useGlobalToolsStore.getState().setFocusedPane(location.paneId)
  }
  return createPortal(<div className="h-full" onPointerDownCapture={focusPane} onFocusCapture={focusPane}>
    {children}
  </div>, target)
}

interface PaneTreeViewProps {
  quickSplit?: boolean
  deferOffscreen?: boolean
  menuScope: string
  paneHeading?: boolean
  sessionActionsHost?: HTMLDivElement | null
  toolsRegion?: boolean
  inlineToolsToggle?: boolean
  setFilePane?: Dispatch<SetStateAction<ToolPaneLocation | null>>
  setSuperAgentPane?: Dispatch<SetStateAction<ToolPaneLocation | null>>
  node: WorkspacePaneNode | null
  workspaceVisible: boolean
  terminalsById: Map<string, Terminal>
  focusedPaneId: string | null
  activeTerminalId: string | null
  showFocusChrome: boolean
  onCollapseLayout: () => void
  onPaneFocus: (paneId: string) => void
  onTabSelect: (paneId: string, tabId: string) => void
  onKillTerminalFromTab: (terminalId: string, e?: React.MouseEvent) => void
  onCloseBrowserTab: (paneId: string, tabId: string, surfaceId: string) => void
  onCloseMarkdownTab: (paneId: string, tabId: string) => void
  onBrowserPopOut: (paneId: string, tabId: string, surfaceId: string) => void
  onBrowserTabDrop: (surfaceId: string, paneId: string, edge: PaneDropEdge | null, ratio: number) => void
  onKillTerminal: (terminalId: string, event?: React.MouseEvent) => void
  onTerminalDrop: (terminalId: string, paneId: string, edge: PaneDropEdge | null, ratio: number) => void
  onReorderTab: (paneId: string, tabId: string, targetIndex: number) => void
  onMoveTabToIndex: (contentId: string, paneId: string, targetIndex: number) => void
  onFluidCandidate: (contentId: string, paneId: string, event: React.PointerEvent) => void
  onResize: (splitId: string, ratio: number) => void
  paneMenuOwner: string | null
  onTogglePaneMenu: (owner: string) => void
  onClosePaneMenu: (owner?: string) => void
  onCreateTerminal: (preset: TerminalPresetOption, paneId: string) => void
  /** 新建终端菜单内容（shell 条目 + 可见 CLI 预设），由顶层按设置算出。 */
  terminalMenuItems: TerminalPresetOption[]
}

type ContentCloseProps = Pick<PaneTreeViewProps, 'onKillTerminalFromTab' | 'onCloseBrowserTab' | 'onCloseMarkdownTab'> & {
  tab: PaneContent
  paneId: string
  dismissMenu?: () => void
  disabled?: boolean
  tabIndex?: number
}

// Workspace contents share hold-to-close. See weave:plugins-integrations.
function PaneContentClose({ tab, paneId, dismissMenu, disabled, tabIndex, onKillTerminalFromTab, onCloseBrowserTab, onCloseMarkdownTab }: ContentCloseProps) {
  const { t } = useI18n('terminal')
  const label = tab.type === 'terminal' ? t(dismissMenu ? 'terminal:tab.killCurrentTerminal' : 'terminal:tab.closeTerminal')
    : tab.type === 'browser' ? t('terminal:tab.closeBrowser')
    : tab.type === 'markdown' ? t('terminal:tab.closeMarkdown') : t('common:action.close')
  return <HoldToConfirm as={dismissMenu ? 'button' : 'span'} role={dismissMenu ? 'menuitem' : undefined}
    data-tab-close="true" label={label} disabled={disabled} tabIndex={tabIndex}
    className={dismissMenu ? styles.paneHold : "ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] text-[13px] leading-none opacity-0 transition-[opacity,color,background] group-hover/tab:opacity-45 hover:!opacity-100 focus:opacity-100 hover:bg-[color-mix(in_srgb,var(--shell-text)_12%,transparent)]"}
    style={dismissMenu ? undefined : { color: tab.type === 'terminal' ? 'var(--shell-diff-del)' : 'var(--shell-muted)' }}
    onConfirm={() => {
      dismissMenu?.()
      if (tab.type === 'terminal') onKillTerminalFromTab(tab.terminalId)
      else if (tab.type === 'browser') onCloseBrowserTab(paneId, tab.id, tab.surfaceId)
      else onCloseMarkdownTab(paneId, tab.id)
    }}>
    <X size={dismissMenu ? 14 : 12} strokeWidth={1.6} aria-hidden="true" />
    {dismissMenu && <>{label}<span className={styles.holdHint}>{t('terminal:tab.holdHint')}</span></>}
  </HoldToConfirm>
}

// Stable tab props let a selection update render only the old and new labels.
const PaneTab = memo(function PaneTab({ tab, terminal, isActive, paneId, tabNodeRefs, toolTab,
  onFluidCandidate, onTabSelect, onKillTerminalFromTab, onCloseBrowserTab, onCloseMarkdownTab,
}: Pick<PaneTreeViewProps, 'onFluidCandidate' | 'onTabSelect' | 'onKillTerminalFromTab' | 'onCloseBrowserTab' | 'onCloseMarkdownTab'> & {
  tab: WorkspacePaneLeaf['tabs'][number]
  terminal: Terminal | undefined
  isActive: boolean
  paneId: string
  toolTab: boolean
  tabNodeRefs: React.MutableRefObject<Map<string, HTMLDivElement>>
}) {
  const { t } = useI18n('terminal')
  useExtensionViews()
  const tabVisual = terminal ? getTerminalStatusVisual(terminal.status) : undefined
  const tabStatusLabel = tabVisual ? t(tabVisual.labelKey) : undefined
  const tooltipLabel = terminal && tabStatusLabel
    ? `${providerLabel(terminal.preset, t)} · ${tabStatusLabel} · ${terminal.cwd}`
    : tab.type === 'browser' ? t('common:toolGroup.browser')
    : tab.type === 'file-preview' ? t('editor:fileEditor.previewTab')
    : tab.type === 'superagent' ? 'Janus SuperAgent'
    : tab.type === 'markdown' ? t('terminal:tab.view.note')
    : tab.type === 'extension' ? extensionRegistry.getView(tab.viewId)?.title ?? tab.viewId
    : tab.terminalId
  return (
    <ThemedTooltip label={tooltipLabel}>
    <div
      role={toolTab ? 'tab' : 'button'}
      id={toolTab ? `tool-tab-${tab.id}` : undefined}
      aria-controls={toolTab ? `tool-panel-${paneId}` : undefined}
      aria-label={toolTab ? (tab.type === 'superagent' ? 'SuperAgent' : tooltipLabel) : undefined}
      tabIndex={toolTab && !isActive ? -1 : 0}
      draggable={false}
      data-tab-id={tab.id}
      ref={(node) => {
        if (node) tabNodeRefs.current.set(tab.id, node)
        else tabNodeRefs.current.delete(tab.id)
      }}
      onPointerDown={(event) => onFluidCandidate(tab.id, paneId, event)}
      onClick={() => onTabSelect(paneId, tab.id)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onTabSelect(paneId, tab.id)
      }}
      className={`${styles.tab} group/tab font-mono`}
      data-active={isActive ? 'true' : 'false'}
      aria-pressed={toolTab ? undefined : isActive}
      aria-selected={toolTab ? isActive : undefined}
    >
      {/*-- tab 左侧状态灯：与左侧工作区同一盏灯（TerminalStatusLight 紧凑环），
           色/形/动效三编码；8px 环比原来 6px 点宽 2px，仍在 144px 预算余量内。 --*/}
      {terminal && (
        <TerminalStatusLight status={terminal.status} compact />
      )}
      <PaneContentLabel tab={tab} terminal={terminal} isActive={isActive} toolTab={toolTab} />
      <PaneContentClose tab={tab} paneId={paneId} tabIndex={toolTab && !isActive ? -1 : undefined}
        onKillTerminalFromTab={onKillTerminalFromTab} onCloseBrowserTab={onCloseBrowserTab} onCloseMarkdownTab={onCloseMarkdownTab} />
    </div>
    </ThemedTooltip>
  )
})

function PaneTreeView(props: PaneTreeViewProps) {
  const { t } = useI18n('terminal')
  if (!props.node) {
    return (
      <div className="flex h-full items-center justify-center text-sm font-mono text-[var(--shell-dim)]">
        {t('terminal:paneTree.waitingTerminal')}
      </div>
    )
  }

  if (props.node.type === 'split') {
    return <SplitPaneNode split={props.node} {...props} />
  }

  return <LeafPane leaf={props.node} {...props} />
}

function SplitPaneNode({ split, onResize, ...props }: PaneTreeViewProps & { split: WorkspacePaneSplit }) {
  const { t } = useI18n('terminal')
  const containerRef = useRef<HTMLDivElement>(null)
  const [resizing, setResizing] = useState(false)
  const pairedId = useGlobalToolsStore(s => props.toolsRegion ? s.superAgentPreviewSplitId : null)
  const pair = findSuperAgentPreviewSplit(split, pairedId === split.id ? pairedId : null)
  const focusedPaneId = useGlobalToolsStore(s => pair ? s.focusedPaneId : null)
  const previousSide = useRef(false)
  const [compact, setCompact] = useState(false)
  const adapt = pair !== null
  useLayoutEffect(() => {
    if (!adapt) { setCompact(false); return }
    const element = containerRef.current!
    const measure = () => {
      if (element.clientWidth) setCompact(previous => element.clientWidth < SUPERAGENT_PREVIEW_MIN_WIDTH + (previous ? PANEL_RESTORE_MARGIN : 0))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [adapt])
  const selectedSide = pair && focusedPaneId === pair.second.id ? true : pair && focusedPaneId === pair.first.id ? false : previousSide.current
  useLayoutEffect(() => { previousSide.current = selectedSide }, [selectedSide])
  const singlePane = adapt && compact
  const hideConversation = singlePane && selectedSide
  const hidePreview = singlePane && !selectedSide
  const isHorizontal = split.direction === 'horizontal'

  const resizeFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const container = containerRef.current
    if (!container || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const rect = container.getBoundingClientRect()
    const dividerSize = isHorizontal ? event.currentTarget.offsetWidth : event.currentTarget.offsetHeight
    const offset = isHorizontal ? event.clientX - rect.left : event.clientY - rect.top
    const length = isHorizontal ? rect.width : rect.height
    onResize(split.id, props.quickSplit
      ? (offset + dividerSize / 2) / (length + dividerSize)
      : (offset - dividerSize / 2) / (length - dividerSize))
  }

  const endResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    setResizing(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return (
    <div
      ref={containerRef}
      id={adapt ? superAgentPreviewSplitElementId(split.id) : undefined}
      data-companion-compact={adapt ? singlePane : undefined}
      className={`flex h-full w-full min-h-0 min-w-0 ${isHorizontal && !singlePane ? 'flex-row' : 'flex-col'}`}
    >
      {singlePane && pair && <div className={styles.companionSwitch}>
        <button type="button" onClick={() => {
          if (selectedSide) returnToSuperAgent()
          else if (pair.second.activeTabId) props.onTabSelect(pair.second.id, pair.second.activeTabId)
        }}>{t(selectedSide ? 'conversation.capabilities.returnToChat' : 'conversation.capabilities.openPreview')}</button>
      </div>}
      <div hidden={hideConversation} className={`min-h-0 min-w-0 ${singlePane ? 'flex-1' : ''}`}
        style={singlePane ? undefined : {
          // Include a trailing gutter in each cell, including the last cell of an odd row.
          flexBasis: props.quickSplit
            ? `calc((100% + var(--pane-divider-size)) * ${split.ratio} - var(--pane-divider-size))`
            : `calc((100% - var(--pane-divider-size)) * ${split.ratio})`,
          flexGrow: 0, flexShrink: 0,
        }}>
        <PaneTreeView {...props} workspaceVisible={props.workspaceVisible && !hideConversation} node={split.first} onResize={onResize} />
      </div>
      <div className={styles.divider} data-direction={split.direction} style={singlePane ? { display: 'none' } : undefined}>
        <div
          role="separator"
          aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
          aria-valuemin={15}
          aria-valuemax={85}
          aria-valuenow={Math.round(split.ratio * 100)}
          tabIndex={0}
          className={styles.resize}
          {...dividerHighlight} data-resize-axis={isHorizontal ? 'x' : 'y'}
          data-resizing={resizing}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.stopPropagation()
            event.currentTarget.setPointerCapture(event.pointerId)
            setResizing(true)
          }}
          onPointerMove={resizeFromPointer}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          onLostPointerCapture={() => setResizing(false)}
          onDoubleClick={() => onResize(split.id, 0.5)}
          onKeyDown={(event) => {
            const decrease = isHorizontal ? 'ArrowLeft' : 'ArrowUp'
            const increase = isHorizontal ? 'ArrowRight' : 'ArrowDown'
            if (![decrease, increase, 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            event.stopPropagation()
            onResize(split.id, event.key === 'Home' ? 0.15 : event.key === 'End' ? 0.85
              : split.ratio + (event.key === decrease ? -0.05 : 0.05))
          }}
        />
      </div>
      <div hidden={hidePreview} className="min-h-0 min-w-0 flex-1">
        <PaneTreeView {...props} workspaceVisible={props.workspaceVisible && !hidePreview} node={split.second} onResize={onResize} />
      </div>
    </div>
  )
}

interface SplitPaneMenu extends PaneContentPickerProps {
  focused: boolean
  tools: boolean
  commands: ReactNode
  onDrag: (id: string, event: React.PointerEvent) => void
}

function PaneActionsMenu({
  pane,
  open,
  onToggle,
  onSelect,
  onClose,
  items,
}: {
  open: boolean
  onToggle: (event: React.MouseEvent<HTMLButtonElement>) => void
  onSelect: (preset: TerminalPresetOption) => void
  onClose: () => void
  pane?: SplitPaneMenu
  items: TerminalPresetOption[]
}) {
  const toggleRef = useRef<HTMLButtonElement | null>(null)
  useExtensionCommands()
  const workspaceId = useWorkspaceStore((state) => state.activeWorkspaceId)
  const workspaceEntries = extensionCommands.getMenus('workspace-add', Boolean(workspaceId))
  const panelRef = useRef<HTMLDivElement | null>(null)
  const exitTimerRef = useRef<number | null>(null)
  const wasOpenRef = useRef(open)
  // Shell 与 CLI 分两组：前者是"可切换的 shell 清单"，后者是终端类型卡片
  const shellItems = items.filter((item) => item.type === 'shell')
  const cliItems = items.filter((item) => item.type !== 'shell')
  // Shell 区默认折叠：头部即默认 shell，展开后才铺开全部
  const defaultShell = shellItems.find((item) => item.isDefaultShell) ?? shellItems[0]
  const [shellOpen, setShellOpen] = useState(false)
  const showPresets = !pane
  const current = pane && activePaneTab(pane.leaf)
  const currentTerminal = current?.type === 'terminal' ? pane?.terminals.get(current.terminalId) : undefined
  const [anchorRect, setAnchorRect] = useState<PopoverAnchorRect | null>(null)
  const [panelSize, setPanelSize] = useState<PopoverSize>({
    width: TERMINAL_MENU_PANEL_WIDTH,
    height: TERMINAL_MENU_PANEL_ESTIMATED_HEIGHT,
  })
  // renderPanel 滞后于 open：关闭时先播收回动画再卸载；exiting 期间仍按旧锚点定位
  const [renderPanel, setRenderPanel] = useState(false)
  const [exiting, setExiting] = useState(false)
  // 浮层 portal 到 body 后与原生网页（CPA / 浏览器）的视图矩形相交时会被盖住——
  // WebContentsView 永远在 DOM 之上。按既有对话框/工具箱同一套让位规则持租约，
  // 覆盖整个 renderPanel 生命周期（含收回动画），原生视图让位后菜单可点。
  useBrowserOcclusion(renderPanel)
  const { t } = useI18n('terminal')
  const triggerLabel = pane ? t('terminal:tab.paneActions') : open ? 'Close terminal menu' : 'New Terminal'
  const paneHint = currentTerminal ? currentTerminal.cwd + ' · ' + t('terminal:tab.paneHint') : t('terminal:tab.paneHint')


  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
      setExiting(false)
      setRenderPanel(true)
      // 打开时记录触发按钮位置；浮层 portal 到 body 后按它定位，不受 tab 条 overflow 裁剪
      const rect = toggleRef.current?.getBoundingClientRect()
      if (rect) {
        const next = { top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width }
        setAnchorRect((current) =>
          current &&
          current.top === next.top &&
          current.bottom === next.bottom &&
          current.left === next.left &&
          current.width === next.width
            ? current
            : next,
        )
      }
      return
    }
    // 从未打开过则无需收回动画
    if (!wasOpenRef.current) return
    wasOpenRef.current = false
    setExiting(true)
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null
      setRenderPanel(false)
      setExiting(false)
    }, TERMINAL_MENU_EXIT_MS)
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (!renderPanel || !panelRef.current) return
    const rect = panelRef.current.getBoundingClientRect()
    if (rect.width !== panelSize.width || rect.height !== panelSize.height) {
      setPanelSize({ width: rect.width, height: rect.height })
    }
  }, [renderPanel, panelSize.height, panelSize.width, showPresets, shellOpen, pane?.leaf.tabs.length])

  // 瞬态菜单：窗口缩放/滚动直接关闭（下次打开重新定位），Escape 关闭
  useEffect(() => {
    if (!open) return
    const handleViewportChange = (event: Event) => {
      if (event.target instanceof Node && panelRef.current?.contains(event.target)) return
      onClose()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        toggleRef.current?.focus({ preventScroll: true })
      }
    }
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, open])

  const position =
    renderPanel && anchorRect
      ? getContextPopoverPosition(anchorRect, panelSize, {
          width: window.innerWidth,
          height: window.innerHeight,
        }, pane ? 'start' : 'center')
      : null

  const menuVisible = open && position !== null
  useLayoutEffect(() => {
    if (!menuVisible) return
    const panel = panelRef.current
    const item = panel?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
      ?? panel?.querySelector<HTMLElement>('[role^="menuitem"]:enabled')
    item?.focus({ preventScroll: true })
  }, [menuVisible])

  return (
    <div
      data-terminal-menu-root="true"
      className={pane ? styles.headingMenu : "flex shrink-0 items-center font-mono"}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <ThemedTooltip label={pane && !pane.tools && current ? paneHint : triggerLabel}>
      <button
        type="button"
        ref={toggleRef}
        data-onboarding={showPresets ? 'new-terminal' : undefined}
        data-tool-pane-actions={pane?.tools || undefined}
        data-pane-drag-handle={pane && !pane.tools && current ? current.id : undefined}
        aria-label={pane && !pane.tools ? undefined : triggerLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={onToggle}
        onKeyDown={pane ? event => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            event.currentTarget.click()
          }
        } : undefined}
        onPointerDown={pane && !pane.tools && current ? event => pane.onDrag(current.id, event) : undefined}
        className={pane && !pane.tools ? styles.headingButton : styles.action}
        style={pane ? undefined : {
          width: TERMINAL_MENU_COLLAPSED_SIZE,
          height: TERMINAL_MENU_COLLAPSED_SIZE,
        }}
      >
        {/* 用两条细条绘制 +,文本字形在行框内偏上,旋转 45° 后偏差会沿对角放大 */}
        {pane?.tools ? <Ellipsis size={15} aria-hidden="true" /> : pane ? <>
          {current ? <PaneContentLabel tab={current} terminal={currentTerminal} isActive={pane.focused} />
            : <><SquareTerminal size={14} aria-hidden="true" /><span>{t('terminal:tab.emptyPane')}</span></>}
          {pane.leaf.tabs.length > 1 && <span aria-hidden="true" className={styles.headingCount}>+{pane.leaf.tabs.length - 1}</span>}
          <Ellipsis size={13} aria-hidden="true" className={styles.headingMore} />
          <span className="sr-only">{triggerLabel}</span>
        </> : <span
          aria-hidden="true"
          className="relative block h-[9px] w-[9px] transition-transform duration-200 ease-out"
          style={{ transform: open ? 'rotate(45deg)' : 'rotate(0deg)' }}
        >
          <span className="absolute left-0 top-[4px] h-px w-full bg-current" />
          <span className="absolute left-[4px] top-0 h-full w-px bg-current" />
        </span>}
      </button>
      </ThemedTooltip>
      {/* 外壳浮层都在菜单默认层级之上（toast 栈 10000 / Titlebar 9999 /
          TeamSetupGate 2000 / 侧栏弹窗 1200），菜单落点又在右上角，正好会被盖住；
          提到所有外壳浮层之上。 */}
      {renderPanel &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            data-terminal-menu-root="true"
            role="menu"
            aria-label={pane ? triggerLabel : 'New terminal'}
            aria-hidden={!open}
            {...(!open ? { inert: '' } : {})}
            onKeyDown={event => {
              if (event.key === 'Tab') {
                onClose()
                toggleRef.current?.focus({ preventScroll: true })
                return
              }
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:enabled'))
              if (!items.length) return
              event.preventDefault()
              const index = items.indexOf(document.activeElement as HTMLElement)
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
                : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
              items[next].focus()
            }}
            className="fixed z-[11000] rounded-[10px] border font-mono"
            onMouseDown={(event) => event.stopPropagation()}
            style={{
              top: position.top,
              left: position.left,
              width: TERMINAL_MENU_PANEL_WIDTH,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: 'calc(100dvh - 16px)',
              overflowY: 'auto',
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              borderColor: 'var(--control-border)',
              background: 'var(--popover-background)',
              boxShadow: 'var(--popover-shadow)',
              transformOrigin: `${position.placement === 'above' ? 'bottom' : 'top'} ${pane ? 'left' : 'right'}`,
              animation: exiting
                ? `terminal-menu-out ${TERMINAL_MENU_EXIT_MS}ms ease-in forwards`
                : 'terminal-menu-in 140ms ease-out',
            }}
          >
            {pane && (pane.overflowIds ? pane.overflowIds.length > 0 : pane.leaf.tabs.length > 1) && <>
              <PaneContentPicker {...pane} onClose={onClose} />
              {(!pane.tools || !!pane.commands) && <div role="separator" className={styles.menuDivider} />}
            </>}
            {/* Shell 区默认折叠：头部一行就是默认 shell（点了直接开终端），
                箭头展开后才铺开全部已配置 shell —— 与空白页 Shell 卡片同一套交互 */}
            {showPresets && shellItems.length > 0 && (
              <>
                <div className="terminal-menu-section" role="presentation">
                  {t('terminal:shellMenu.shell')}
                </div>
                <div className="terminal-menu-shell-head">
                  <ThemedTooltip
                    label={
                      defaultShell?.command
                        ? `${defaultShell.name} · ${defaultShell.command}`
                        : (defaultShell?.name ?? '')
                    }
                  >
                  <button
                    type="button"
                    role="menuitem"
                    aria-label={`New ${defaultShell?.name ?? 'shell'} terminal`}
                    className={`terminal-preset-item terminal-preset-item-wide flex min-w-0 items-center gap-2 rounded-md border px-2 py-[7px] text-left text-[12px] leading-none transition-[background,border-color] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--shell-accent-border)]`}
                    style={{
                      borderColor: 'transparent',
                      background: 'transparent',
                      color: 'var(--shell-text)',
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      if (defaultShell) onSelect(defaultShell)
                    }}
                  >
                    <TerminalPresetIcon preset="shell" className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      {defaultShell?.name ?? t('terminal:provider.shell')}
                    </span>
                    {defaultShell?.isDefaultShell && (
                      <span
                        aria-hidden="true"
                        className="shrink-0 rounded-[3px] px-1 text-[9px] leading-[14px]"
                        style={{
                          background: 'var(--accent-mid)',
                          color: 'var(--shell-accent-strong)',
                        }}
                      >
                        {t('terminal:shellMenu.default')}
                      </span>
                    )}
                  </button>
                  </ThemedTooltip>
                  {/* 只有一条 shell 时没有可铺开的内容，箭头不出现 */}
                  {shellItems.length > 1 && (
                    <ThemedTooltip label={t('terminal:shellMenu.pickShell')}>
                    <button
                      type="button"
                      className={`terminal-preset-item terminal-menu-shell-toggle flex items-center justify-center rounded-md border transition-[background,border-color] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--shell-accent-border)]`}
                      style={{
                        borderColor: 'transparent',
                        background: 'transparent',
                        color: 'var(--shell-text)',
                      }}
                      aria-expanded={shellOpen}
                      role="menuitem"
                      aria-label={t('terminal:shellMenu.pickShell')}
                      onClick={(event) => {
                        event.stopPropagation()
                        setShellOpen((open) => !open)
                      }}
                    >
                      <ChevronDown
                        size={13}
                        strokeWidth={2}
                        aria-hidden="true"
                        style={{
                          transition: 'transform 160ms ease',
                          transform: shellOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                        }}
                      />
                    </button>
                    </ThemedTooltip>
                  )}
                </div>

                {shellOpen && (
                  <div className="flex flex-col gap-1">
                    {shellItems.map((item) => (
                      <ThemedTooltip key={item.key} label={item.command ? `${item.name} · ${item.command}` : item.name}>
                      <button
                        type="button"
                        role="menuitem"
                        aria-label={`New ${item.name} terminal`}
                        className={`terminal-preset-item terminal-preset-item-wide terminal-preset-item-nested flex min-w-0 items-center gap-2 rounded-md border px-2 py-[7px] text-left text-[12px] leading-none transition-[background,border-color] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--shell-accent-border)]`}
                        style={{
                          borderColor: 'transparent',
                          background: 'transparent',
                          color: 'var(--shell-text)',
                        }}
                        onClick={(event) => {
                          event.stopPropagation()
                          onSelect(item)
                        }}
                      >
                        <TerminalPresetIcon preset={item.type} className="h-4 w-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{item.name}</span>
                        {item.isDefaultShell && (
                          <span
                            aria-hidden="true"
                            className="shrink-0 rounded-[3px] px-1 text-[9px] leading-[14px]"
                            style={{
                              background: 'var(--accent-mid)',
                              color: 'var(--shell-accent-strong)',
                            }}
                          >
                            {t('terminal:shellMenu.default')}
                          </span>
                        )}
                      </button>
                      </ThemedTooltip>
                    ))}
                  </div>
                )}
              </>
            )}

            {showPresets && cliItems.length > 0 && (
              <>
                <div className="terminal-menu-section" role="presentation">
                  {t('terminal:shellMenu.cli')}
                </div>
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: 4,
                  }}
                >
                  {cliItems.map((item) => (
                    <ThemedTooltip key={item.key} label={item.command ? `${item.name} · ${item.command}` : item.name}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-label={`New ${item.name} terminal`}
                      className={`terminal-preset-item relative flex min-w-0 items-center gap-2 rounded-md border pl-2 pr-5 py-[7px] text-left text-[12px] leading-none transition-[background,border-color] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--shell-accent-border)]`}
                      style={{
                        borderColor: 'transparent',
                        background: 'transparent',
                        color: 'var(--shell-text)',
                      }}
                      onClick={(event) => {
                        event.stopPropagation()
                        onSelect(item)
                      }}
                    >
                      <TerminalPresetIcon preset={item.type} className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      <TerminalInstallBadge preset={item.type} compact />
                    </button>
                    </ThemedTooltip>
                  ))}
                </div>
              </>
            )}
            {showPresets && workspaceEntries.map((entry) => {
              const view = entry.view
              const Icon = view.icon ?? Puzzle
              return (
                <button key={entry.id} type="button" role="menuitem"
                  disabled={!extensionCommands.canExecute(entry.commandId, Boolean(workspaceId))}
                  className="terminal-preset-item flex items-center gap-2 rounded-md px-2 py-[7px] text-left text-xs"
                  style={{ color: 'var(--shell-text)' }}
                  onClick={() => { extensionCommands.execute(entry.commandId, Boolean(workspaceId), openExtensionView); onClose() }}>
                  <Icon size={16} aria-hidden="true" /><span className="truncate">{extensionCommands.getSnapshot().commands.find((command) => command.id === entry.commandId)?.title ?? view.title}</span>
                </button>
              )
            })}
            {pane?.commands}
          </div>,
          document.body,
        )}
    </div>
  )
}

function FigmaCompanionReturn() {
  const companion = useGlobalToolsStore(s => s.figmaCompanion && getLeafPanes(s.paneTree).some(pane => pane.tabs.some(tab => tab.type === 'superagent')))
  const { t } = useI18n('terminal')
  return companion ? <button type="button" data-companion-return="" className="shrink-0 px-2 text-xs" onClick={returnToSuperAgent}>{t('conversation.capabilities.returnToChat')}</button> : null
}

// Keep the close callback and extension subtree local to this tab. Draft and
// telemetry updates in a sibling pane do not change the extension's inputs.
const ExtensionTab = memo(function ExtensionTab({ tab, paneId, active, workspaceVisible, workspaceId, workspacePath, onClose }: {
  tab: ExtensionPaneContent
  paneId: string
  active: boolean
  workspaceVisible: boolean
  workspaceId: string | null
  workspacePath: string | null
  onClose: PaneTreeViewProps['onCloseMarkdownTab']
}) {
  return <div className="absolute inset-0" hidden={!active}
    aria-hidden={!active} {...(!active ? { inert: '' } : {})}>
    <ExtensionViewHost viewId={tab.viewId} instanceKey={tab.instanceKey} location="workspace" active={workspaceVisible && active}
      workspaceId={workspaceId} workspacePath={workspacePath} onClose={() => onClose(paneId, tab.id)} />
  </div>
})

function LeafPane({
  menuScope,
  quickSplit,
  deferOffscreen = false,
  paneHeading = false,
  sessionActionsHost,
  toolsRegion = false,
  inlineToolsToggle = false,
  setSuperAgentPane, setFilePane,
  leaf,
  workspaceVisible,
  terminalsById,
  focusedPaneId,
  showFocusChrome,
  onCollapseLayout,
  onPaneFocus,
  onTabSelect,
  onKillTerminalFromTab,
  onCloseBrowserTab,
  onCloseMarkdownTab,
  onBrowserPopOut,
  onBrowserTabDrop,
  onKillTerminal,
  onTerminalDrop,
  onReorderTab,
  onMoveTabToIndex,
  onFluidCandidate,
  paneMenuOwner,
  onTogglePaneMenu,
  onClosePaneMenu,
  onCreateTerminal,
  terminalMenuItems,
}: PaneTreeViewProps & { leaf: WorkspacePaneLeaf }) {
  const { t } = useI18n('terminal')
  useExtensionViews()
  const [preview] = useState(createPaneDropPreview)
  const [quickToolbar, setQuickToolbar] = useState<HTMLDivElement | null>(null)
  const [superAgentToolbar, setSuperAgentToolbar] = useState<HTMLDivElement | null>(null)
  /*-- tab 条排序占位：插入位是摘除拖拽 tab 后的数组下标，与 reorderPaneTab 语义一致 --*/
  const [tabInsertIndex, setTabInsertIndex] = useState<number | null>(null)
  const tabNodeRefs = useRef(new Map<string, HTMLDivElement>())
  const tabStripRef = useRef<HTMLDivElement>(null)
  const toolMenuSlotRef = useRef<HTMLDivElement>(null)
  const [toolTabsOverflow, setToolTabsOverflow] = useState(false)
  const [overflowIds, setOverflowIds] = useState<string[]>([])
  const tabDragInFlight = useWorkspaceStore((state) => state.tabDragInFlight)
  const isFocused = leaf.id === focusedPaneId
  const content = useQuickSplitContent(deferOffscreen, isFocused)
  const activeTab = activePaneTab(leaf)
  const activeTabId = leaf.activeTabId ?? activeTab?.id ?? null
  const activeTerminal = activeTab?.type === 'terminal' ? terminalsById.get(activeTab.terminalId) ?? null : null
  const splitStatus = quickSplit && activeTerminal ? getTerminalStatusVisual(activeTerminal.status) : null
  // Sidebar and pane tab ownership are defined in weave:workbench-splits.
  const actionsHost = !paneHeading && activeTerminal ? sessionActionsHost : null
  const menuId = menuScope + '/' + leaf.id
  // The embedded file strip already provides tabs and close actions when it owns the whole tools area.
  const filesOnly = toolsRegion && !inlineToolsToggle && !showFocusChrome
    && leaf.tabs.length === 1 && activeTab?.type === 'file-preview'
  const showToolMenu = showFocusChrome || toolTabsOverflow
  const terminalMenuOpen = workspaceVisible && paneMenuOwner === menuId && (!toolsRegion || showToolMenu)

  useLayoutEffect(() => {
    if (!toolsRegion || showToolMenu || paneMenuOwner !== menuId) return
    onClosePaneMenu(menuId)
    if (activeTabId) tabNodeRefs.current.get(activeTabId)?.focus({ preventScroll: true })
  }, [activeTabId, menuId, onClosePaneMenu, paneMenuOwner, showToolMenu, toolsRegion])

  // A menu and its hold-to-end action belong to one visible session and anchor.
  useLayoutEffect(() => () => {
    if (workspaceVisible && isFocused) onClosePaneMenu(menuId)
  }, [actionsHost, paneHeading, activeTabId, isFocused, menuId, workspaceVisible, onClosePaneMenu])

  const openMenu = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      event.stopPropagation()
      const strip = tabStripRef.current
      if (toolsRegion && strip) {
        const viewport = strip.getBoundingClientRect()
        setOverflowIds(leaf.tabs.filter(tab => {
          const rect = tabNodeRefs.current.get(tab.id)?.getBoundingClientRect()
          return rect && (rect.left < viewport.left - 1 || rect.right > viewport.right + 1)
        }).map(tab => tab.id))
      }
      if (!isFocused) onPaneFocus(leaf.id)
      onTogglePaneMenu(menuId)
    },
    [isFocused, leaf.id, leaf.tabs, menuId, onPaneFocus, onTogglePaneMenu, toolsRegion]
  )

  /*-- 原生拖拽（仅侧栏终端拖入）解析被拖 tab 的内容 id；tab 条内排序走指针会话 --*/
  const resolveStripDraggedTabId = useCallback((event: React.DragEvent) => {
    const dragTerminalId =
      readTerminalDragData(event.dataTransfer) || getActiveTerminalDragId()
    if (dragTerminalId) return `terminal:${dragTerminalId}`
    const dragBrowserSurfaceId =
      readBrowserTabDragData(event.dataTransfer) || getActiveBrowserTabDragId()
    if (dragBrowserSurfaceId) return `browser:${dragBrowserSurfaceId}`
    return null
  }, [])

  const acceptsNativeDrag = useCallback((event: React.DragEvent) => {
    const id = resolveStripDraggedTabId(event)
    if (leaf.tabs.length === 1 && leaf.tabs[0].id === id) return false
    const global = !!id && getLeafPanes(useGlobalToolsStore.getState().paneTree).some((pane) => pane.tabs.some((tab) => tab.id === id))
    return toolsRegion ? global : !global
  }, [resolveStripDraggedTabId, toolsRegion, leaf.tabs])

  const nativeTerminalId = getActiveTerminalDragId()
  const nativeBrowserId = getActiveBrowserTabDragId()
  const stripDraggedTabId = nativeTerminalId ? `terminal:${nativeTerminalId}` : nativeBrowserId ? `browser:${nativeBrowserId}` : null
  const stripDraggedIsLocal = leaf.tabs.some((tab) => tab.id === stripDraggedTabId)

  useEffect(() => {
    const clear = () => { setTabInsertIndex(null); preview.clear() }
    window.addEventListener('dragend', clear)
    window.addEventListener('drop', clear)
    window.addEventListener('blur', clear)
    window.addEventListener('resize', clear)
    return () => {
      preview.clear()
      window.removeEventListener('dragend', clear)
      window.removeEventListener('drop', clear)
      window.removeEventListener('blur', clear)
      window.removeEventListener('resize', clear)
    }
  }, [preview, workspaceVisible, leaf.id])

  /*-- 标签条滚动条隐藏，竖向滚轮换轴横向滚、选中 tab 自动入视口（与文件窗口 filetab 同规） --*/
  useEffect(() => {
    const strip = tabStripRef.current
    return strip ? attachWheelScrollX(strip) : undefined
  }, [actionsHost, paneHeading])
  useLayoutEffect(() => {
    const strip = tabStripRef.current
    if (!strip || !workspaceVisible) return
    const update = () => {
      if (toolsRegion && strip.clientWidth && !tabDragInFlight && tabInsertIndex === null) {
        const lastId = leaf.tabs.at(-1)?.id
        const lastTab = lastId ? tabNodeRefs.current.get(lastId) : undefined
        const menuSlot = toolMenuSlotRef.current
        // Measure against the space available without the button, so it cannot create its own overflow.
        const availableRight = strip.getBoundingClientRect().right + (menuSlot?.getBoundingClientRect().width ?? 0)
        const overflow = !!lastTab && lastTab.getBoundingClientRect().right + strip.scrollLeft > availableRight + 1
        if (!overflow && !showFocusChrome && activeTabId && menuSlot?.contains(document.activeElement)) {
          tabNodeRefs.current.get(activeTabId)?.focus({ preventScroll: true })
        }
        setToolTabsOverflow(overflow)
      }
      revealStripItem(strip, 'data-tab-id', activeTabId)
    }
    update()
    if (!toolsRegion) return
    const observer = new ResizeObserver(update)
    observer.observe(strip)
    for (const tab of tabNodeRefs.current.values()) observer.observe(tab)
    return () => observer.disconnect()
  }, [actionsHost, activeTabId, leaf.tabs, paneHeading, showFocusChrome, tabDragInFlight, tabInsertIndex, toolsRegion, workspaceVisible])

  /*-- 按指针 X 落在哪个 tab 中线左侧决定插入位；被拖 tab 先摘除再算 --*/
  const computeTabInsertIndex = useCallback((clientX: number, draggedId: string | null) => {
    const rects: { left: number; width: number }[] = []
    for (const tab of leaf.tabs) {
      if (tab.id === draggedId) continue
      const node = tabNodeRefs.current.get(tab.id)
      if (!node) continue
      const rect = node.getBoundingClientRect()
      rects.push({ left: rect.left, width: rect.width })
    }
    return midpointInsertIndex(rects, clientX)
  }, [leaf.tabs])

  const handleTabStripDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (hasWorkspaceFileDrag(event.dataTransfer)) return
    if (!acceptsNativeDrag(event)) return
    const draggedId = resolveStripDraggedTabId(event)
    if (!draggedId && !hasTerminalDrag(event.dataTransfer) && !hasBrowserTabDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    preview.clear()
    const index = computeTabInsertIndex(event.clientX, draggedId)
    setTabInsertIndex((current) => (current === index ? current : index))
  }, [computeTabInsertIndex, resolveStripDraggedTabId, acceptsNativeDrag, preview])

  const handleTabStripDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setTabInsertIndex(null)
  }, [])

  const handleTabStripDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (hasWorkspaceFileDrag(event.dataTransfer)) return
    if (!acceptsNativeDrag(event)) return
    const draggedId = resolveStripDraggedTabId(event)
    if (!draggedId && !hasTerminalDrag(event.dataTransfer) && !hasBrowserTabDrag(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    const index = computeTabInsertIndex(event.clientX, draggedId)
    setTabInsertIndex(null)
    preview.clear()
    if (!draggedId) return
    if (leaf.tabs.some((tab) => tab.id === draggedId)) {
      onReorderTab(leaf.id, draggedId, index)
      return
    }
    onMoveTabToIndex(draggedId, leaf.id, index)
  }, [computeTabInsertIndex, leaf.id, leaf.tabs, onMoveTabToIndex, onReorderTab, resolveStripDraggedTabId, acceptsNativeDrag, preview])

  // Every session already has a place in the grid. Sidebar drags must use the
  // actual source pane, which need not be the focused one.
  const swapSource = useCallback((terminalId: string | null | undefined) =>
    quickSplit && terminalId ? findTerminalPane(useWorkspaceStore.getState().paneTree, terminalId).paneId : null,
  [quickSplit])

  const handleDragOver = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (hasWorkspaceFileDrag(event.dataTransfer)) return
    if (!acceptsNativeDrag(event)) return

    const dragTerminalId =
      readTerminalDragData(event.dataTransfer) || getActiveTerminalDragId()
    const dragBrowserSurfaceId =
      readBrowserTabDragData(event.dataTransfer) || getActiveBrowserTabDragId()
    if (!hasTerminalDrag(event.dataTransfer) && !dragTerminalId && !hasBrowserTabDrag(event.dataTransfer) && !dragBrowserSurfaceId) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    preview.show(event.currentTarget, event.clientX, event.clientY, swapSource(dragTerminalId) ? 'swap' : 'merge')
  }, [acceptsNativeDrag, preview, swapSource])

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (hasWorkspaceFileDrag(event.dataTransfer)) return

    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      preview.clear()
    }
  }, [preview])

  const handleDrop = useCallback((event: React.DragEvent<HTMLElement>) => {
    if (hasWorkspaceFileDrag(event.dataTransfer)) return
    if (!acceptsNativeDrag(event)) return

    const dragTerminalId =
      readTerminalDragData(event.dataTransfer) || getActiveTerminalDragId()
    const dragBrowserSurfaceId =
      readBrowserTabDragData(event.dataTransfer) || getActiveBrowserTabDragId()
    if (!hasTerminalDrag(event.dataTransfer) && !dragTerminalId && !hasBrowserTabDrag(event.dataTransfer) && !dragBrowserSurfaceId) return
    event.preventDefault()
    event.stopPropagation()
    const sourceId = swapSource(dragTerminalId)
    const hint = preview.show(event.currentTarget, event.clientX, event.clientY, sourceId ? 'swap' : 'merge')
    const edge: PaneDropEdge | null = hint === 'center' ? null : hint
    const ratio = SPLIT_RATIO_EQUAL
    preview.clear()
    const region = event.currentTarget.closest<HTMLElement>('[data-pane-region]')
    if (!edge && sourceId) {
      useWorkspaceStore.getState().swapPanes(leaf.id, sourceId)
    } else if (dragBrowserSurfaceId && !dragTerminalId) {
      onBrowserTabDrop(dragBrowserSurfaceId, leaf.id, edge, ratio)
    } else if (dragTerminalId) {
      onTerminalDrop(dragTerminalId, leaf.id, edge, ratio)
    } else return
    // A sidebar drag does not pass through the pane's pointer-down focus handler.
    if (!toolsRegion) useGlobalToolsStore.getState().setFocused(false)
    if (edge) {
      const store = toolsRegion ? useGlobalToolsStore : useWorkspaceStore
      animatePaneArrival(region, store.getState().focusedPaneId)
    }
  }, [leaf.id, onTerminalDrop, onBrowserTabDrop, acceptsNativeDrag, preview, toolsRegion, swapSource])

  const renderPaneTab = (tab: WorkspacePaneLeaf['tabs'][number]) => (
    <PaneTab key={tab.id} tab={tab} toolTab={toolsRegion}
      terminal={tab.type === 'terminal' ? terminalsById.get(tab.terminalId) : undefined}
      isActive={tab.id === activeTabId} paneId={leaf.id} tabNodeRefs={tabNodeRefs}
      onFluidCandidate={onFluidCandidate} onTabSelect={onTabSelect}
      onKillTerminalFromTab={onKillTerminalFromTab} onCloseBrowserTab={onCloseBrowserTab}
      onCloseMarkdownTab={onCloseMarkdownTab} />
  )

  const openPaneLauncher = () => {
    onClosePaneMenu()
    const workspaceId = useWorkspaceStore.getState().activeWorkspaceId
    if (workspaceId) openSessionLauncher({ workspaceId, cwd: activeTerminal?.cwd, paneId: leaf.id })
    else openSessionLauncher()
  }

  const paneCommands = (paneHeading || (toolsRegion && showFocusChrome)) && <>
    {paneHeading && showFocusChrome && <button type="button" role="menuitem" className={styles.paneMenuItem} onClick={openPaneLauncher}>
      <Plus size={14} aria-hidden="true" />{t('terminal:tab.newInPane')}
    </button>}
    {showFocusChrome && <HoldToConfirm role="menuitem" label={t('terminal:tab.mergePanes')}
      className={styles.paneHold} disabled={!terminalMenuOpen} onConfirm={() => { onClosePaneMenu(); onCollapseLayout() }}>
      <Minimize2 size={14} strokeWidth={1.6} aria-hidden="true" />
      {t('terminal:tab.mergePanes')}<span className={styles.holdHint}>{t('terminal:tab.holdHint')}</span>
    </HoldToConfirm>}
    {!toolsRegion && activeTab && <PaneContentClose tab={activeTab} paneId={leaf.id} dismissMenu={onClosePaneMenu}
      disabled={!terminalMenuOpen} onKillTerminalFromTab={onKillTerminalFromTab}
      onCloseBrowserTab={onCloseBrowserTab} onCloseMarkdownTab={onCloseMarkdownTab} />}
  </>
  const terminalMenu = <PaneActionsMenu
    pane={paneHeading || toolsRegion ? { leaf, overflowIds: toolsRegion ? overflowIds : undefined, terminals: terminalsById, focused: isFocused, tools: toolsRegion, commands: paneCommands,
      onSelectContent: id => {
        onTabSelect(leaf.id, id)
        if (toolsRegion) tabNodeRefs.current.get(id)?.focus({ preventScroll: true })
      }, onReorderContent: (id, index) => onReorderTab(leaf.id, id, index),
      onDrag: (id, event) => onFluidCandidate(id, leaf.id, event) } : undefined}
    open={terminalMenuOpen}
    onToggle={openMenu}
    onSelect={item => onCreateTerminal(item, leaf.id)}
    onClose={onClosePaneMenu}
    items={terminalMenuItems}
  />

  return (
    <section
      ref={content.ref}
      data-pane-id={leaf.id}
      data-only-tab={leaf.tabs.length === 1 ? leaf.tabs[0].id : undefined}
      data-tool-pane={toolsRegion || undefined}
      className={styles.pane}
      data-focused={isFocused}
      data-split={showFocusChrome}
      onPointerDownCapture={e => { if (!isFocused && !(e.target as Element).closest('[data-quick-swap]')) onPaneFocus(leaf.id) }}
      // As the composer gives way Chromium can retarget the drop to this
      // section with only a dragenter before release.
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {filesOnly ? null : paneHeading ? <div className={styles.paneHeading} data-pane-heading="">
        {terminalMenu}
        {quickSplit && activeTerminal && splitStatus && <>
          {activeTerminal.conversationEnabled && <div ref={setQuickToolbar} className={styles.quickToolbar} />}
          <span className={styles.splitStatus} role="img" aria-label={t(splitStatus.labelKey)}>
            <TerminalStatusLight status={activeTerminal.status} compact />
          </span>
          {!isFocused && <ThemedTooltip label={t('common:quickSplit.swap')}>
            <Button variant="plain" className={styles.maximize} data-quick-swap="" aria-label={t('common:quickSplit.swap')}
              onClick={() => useWorkspaceStore.getState().swapPanes(leaf.id)}>
              <ArrowLeftRight size={14} strokeWidth={1.65} aria-hidden="true" />
            </Button>
          </ThemedTooltip>}
          <ThemedTooltip label={t('common:quickSplit.maximize')}>
            <Button variant="plain" className={styles.maximize} aria-label={t('common:quickSplit.maximize')}
              onClick={() => { onPaneFocus(leaf.id); onCollapseLayout() }}>
              <Maximize size={13} strokeWidth={1.65} aria-hidden="true" />
            </Button>
          </ThemedTooltip>
        </>}
      </div> : actionsHost && activeTerminal ? createPortal(
        <HoldToConfirm key={activeTerminal.id} label={t('terminal:tab.endCurrentSession')}
          className={styles.sessionClose} onConfirm={() => onKillTerminal(activeTerminal.id)}>
          <X size={14} strokeWidth={1.6} aria-hidden="true" />
        </HoldToConfirm>, actionsHost,
      ) : <div className={styles.header}>
        {/*-- 仅标签滚动，动作区保持为不可收缩的兄弟节点，窄 pane 与多 tab 不会把按钮滚出视口。 --*/}
        <ScrollArea axis="x" scrollbar="hidden"
          data-tab-strip={leaf.id}
          role={toolsRegion ? 'tablist' : undefined}
          aria-label={toolsRegion ? t('terminal:tab.paneContents') : undefined}
          onKeyDown={toolsRegion ? event => {
            const index = leaf.tabs.findIndex(tab => tabNodeRefs.current.get(tab.id) === event.target)
            if (index < 0) return
            const last = leaf.tabs.length - 1
            let next: number
            switch (event.key) {
              case 'ArrowLeft': next = index === 0 ? last : index - 1; break
              case 'ArrowRight': next = index === last ? 0 : index + 1; break
              case 'Home': next = 0; break
              case 'End': next = last; break
              default: return
            }
            event.preventDefault()
            const id = leaf.tabs[next].id
            onTabSelect(leaf.id, id)
            tabNodeRefs.current.get(id)?.focus({ preventScroll: true })
          } : undefined}
          ref={tabStripRef}
          onDragEnter={handleTabStripDragOver}
          onDragOver={handleTabStripDragOver}
          onDragLeave={handleTabStripDragLeave}
          onDrop={handleTabStripDrop}
          className={styles.strip}
        >
          <SlidingSelection containerRef={tabStripRef} activeId={activeTabId} itemAttribute="data-tab-id"
            layoutKey={leaf.tabs.map((tab) => tab.id).join(',')} hidden={tabDragInFlight || tabInsertIndex !== null}
            className={styles.tabIndicator} testId="pane-tab-indicator" />
          {(() => {
            /*-- 排序占位：同 pane 拖拽先摘除源 tab，异 pane 全量保留；
                 占位与 tab 同宽（basis 144px），兄弟 tab 被 flex 自然挤开即让位。
                 占位与正式标签使用相同圆角和间隔。 --*/
            if (tabInsertIndex == null) {
              return leaf.tabs.map(renderPaneTab)
            }
            const ordered = stripDraggedIsLocal && stripDraggedTabId
              ? leaf.tabs.filter((tab) => tab.id !== stripDraggedTabId)
              : leaf.tabs
            const slots: ReactNode[] = []
            for (let slot = 0; slot <= ordered.length; slot += 1) {
              if (slot === tabInsertIndex) {
                slots.push(
                  <div
                    key={`tab-drop-placeholder-${leaf.id}`}
                    aria-hidden="true"
                    data-tab-placeholder="true"
                    className={styles.placeholder}
                    style={{
                      animation: 'pane-drop-hint-in 110ms ease-out',
                    }}
                  >
                    <span className="block h-[3px] w-10 rounded-full" style={{ background: 'var(--shell-muted)' }} />
                  </div>
                )
              }
              if (slot < ordered.length) {
                slots.push(renderPaneTab(ordered[slot]))
              }
            }
            return slots
          })()}
          <div data-tab-drag-spacer="" aria-hidden="true" style={{ width: 0, flexShrink: 0 }} />
          <div data-tab-drag-slot="" aria-hidden="true" className={styles.slot} />
        </ScrollArea>
        {activeTab?.type === 'superagent' && <div ref={setSuperAgentToolbar} className={styles.headingAccessory} />}
        {activeTab?.type === 'extension' && activeTab.viewId === 'extension:official.figma/design' && <FigmaCompanionReturn />}
        <div className={styles.controls}>
          {inlineToolsToggle && <AuxiliaryPanelCollapseButton label={t('common:toolGroup.collapseTools')}
            onCollapse={() => useGlobalToolsStore.getState().setCollapsed(true)} />}
          {showFocusChrome && !toolsRegion && (
            <HoldToConfirm label={t('terminal:tab.collapseLayout')} onConfirm={onCollapseLayout} className={styles.action}>
              <Minimize2 size={13} strokeWidth={1.6} aria-hidden="true" />
            </HoldToConfirm>
          )}
          {toolsRegion ? <div ref={toolMenuSlotRef}>{showToolMenu && terminalMenu}</div> : terminalMenu}
          {!toolsRegion && <HoldToConfirm
            label={t('terminal:tab.killCurrentTerminal')}
            disabled={!activeTerminal}
            className={`${styles.action} ${styles.danger} text-[14px] leading-none`}
            onConfirm={() => activeTerminal && onKillTerminal(activeTerminal.id)}
          >
            -
          </HoldToConfirm>}
        </div>
      </div>}

      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        role={toolsRegion ? 'tabpanel' : undefined}
        id={toolsRegion ? `tool-panel-${leaf.id}` : undefined}
        aria-labelledby={toolsRegion && activeTabId ? `tool-tab-${activeTabId}` : undefined}
      >
        {leaf.tabs.map((tab) => {
          if (tab.type === 'browser') {
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                className="absolute inset-0"
                style={{
                  visibility: isActive ? 'visible' : 'hidden',
                  pointerEvents: isActive ? 'auto' : 'none',
                  zIndex: isActive ? 1 : 0,
                }}
                aria-hidden={!isActive}
              >
                <BrowserSurface
                  surfaceId={tab.surfaceId}
                  carrier="pane"
                  visible={workspaceVisible && isActive}
                  onRequestPopOut={() => onBrowserPopOut(leaf.id, tab.id, tab.surfaceId)}
                />
              </div>
            )
          }

          if (tab.type === 'markdown') {
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                className="absolute inset-0"
                style={{
                  visibility: isActive ? 'visible' : 'hidden',
                  pointerEvents: isActive ? 'auto' : 'none',
                  zIndex: isActive ? 1 : 0,
                }}
                aria-hidden={!isActive}
              >
                <MarkdownPane panelId={tab.panelId} />
              </div>
            )
          }

          if (tab.type === 'extension') {
            const isActive = tab.id === activeTabId
            const state = useWorkspaceStore.getState()
            const projectId = toolsRegion && tab.scope === 'project' ? state.activeWorkspaceId : tab.projectId
            const workspace = state.workspaces.find((item) => item.id === projectId)
            return <ExtensionTab key={tab.id} tab={tab} paneId={leaf.id} active={isActive} workspaceVisible={workspaceVisible}
              workspaceId={projectId} workspacePath={workspace?.path ?? null} onClose={onCloseMarkdownTab} />
          }

          const register = tab.type === 'superagent' ? setSuperAgentPane : tab.type === 'file-preview' ? setFilePane : undefined
          if (register) {
            const isActive = tab.id === activeTabId
            return <ToolPaneSlot key={tab.id} register={register} paneId={leaf.id} active={isActive}
              visible={workspaceVisible && isActive} focused={workspaceVisible && isActive && isFocused} toolbarHost={superAgentToolbar} />
          }
          if (tab.type !== 'terminal') return null
          const terminal = terminalsById.get(tab.terminalId)
          if (!terminal) return null
          const isActive = tab.id === activeTabId

          return (
            <div
              key={tab.id}
              className={`${styles.terminalContent} absolute inset-0`}
              data-pty-viewport={terminal.conversationEnabled ? undefined : ''}
              data-session-terminal={workspaceVisible && isActive ? terminal.id : undefined}
              data-refresh-content={terminal.conversationEnabled ? undefined : workspaceVisible && isActive ? 'ready' : 'inactive'}
              style={{
                visibility: isActive ? 'visible' : 'hidden',
                pointerEvents: isActive ? 'auto' : 'none',
                zIndex: isActive ? 1 : 0,
              }}
              aria-hidden={!isActive}
            >
              {!content.ready ? null : terminal.conversationEnabled ? <AgentSessionPane
                terminalId={terminal.id}
                toolbarHost={quickSplit && isActive ? quickToolbar : null}
                compactHistory={quickSplit || leaf.tabs.length > 1}
                visible={workspaceVisible && isActive}
                focused={workspaceVisible && isFocused && isActive}
                workspaceVisible={workspaceVisible}
              /> : <CLITerminal
                terminalId={terminal.id}
                visible={workspaceVisible && isActive}
                focused={workspaceVisible && isFocused && isActive}
                workspaceVisible={workspaceVisible}
              />}
              {/* 仅 PTY 真死才弹模态遮罩：创建失败（errorMessage）或非零退出（exitCode）。
                  Turn 级失败（429/5xx）主进程上报 'degraded' 保持可用，此处再加一道兜底，
                  避免无 message 的裸 'error'（历史残留/误报）锁死输入。 */}
              {(terminal.status === 'error' && (terminal.errorMessage || terminal.exitCode !== undefined)) && (
                <div
                  className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
                  style={{ background: 'var(--modal-backdrop)' }}
                >
                  <div
                    className="pointer-events-auto flex max-w-[320px] flex-col items-center gap-3 rounded-lg border px-5 py-4 text-center font-mono"
                    style={{
                      borderColor: 'color-mix(in srgb, var(--status-danger) 28%, transparent)',
                      background: 'var(--shell-chrome-raised)',
                      boxShadow: '0 12px 32px color-mix(in srgb, var(--shadow-color) 35%, transparent)',
                    }}
                  >
                    <div className="text-[12px]" style={{ color: 'var(--shell-diff-del)' }}>
                      Terminal failed to start
                    </div>
                    <div className="text-[11px] leading-relaxed text-[var(--shell-muted)]">
                      {terminal.errorMessage || t('terminal:error.unknown')}
                    </div>
                    <button
                      type="button"
                      className="rounded border px-3 py-1.5 text-[11px] transition-colors hover:bg-[color-mix(in_srgb,_var(--primary)_8%,_transparent)]"
                      style={{ borderColor: 'color-mix(in srgb, var(--primary) 28%, transparent)', color: 'var(--shell-accent)' }}
                      onClick={() => {
                        void retryTerminalCreate(terminal.id)
                      }}
                    >
                      Retry
                    </button>
                  </div>
                </div>
              )}
              {!terminal.conversationEnabled && <TurnChangeIsland
                terminalId={terminal.id}
                focused={workspaceVisible && isFocused && isActive}
              />}
            </div>
          )
        })}
        {leaf.tabs.length === 0 && (
          <div
            className="flex h-full flex-col items-center justify-center gap-3 text-center font-mono text-[12px]"
            style={{ color: 'var(--shell-dim)' }}
          >
            <div>Empty pane</div>
            <button
              type="button"
              onClick={paneHeading ? openPaneLauncher : openMenu}
              className="terminal-empty-new rounded border px-3 py-1.5 text-[11px] transition-colors"
              style={{
                borderColor: 'var(--shell-accent-border)',
                color: 'var(--shell-accent-strong)',
                background: 'transparent',
              }}
            >
              {paneHeading ? t('common:navigation.newSession') : 'New Terminal'}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

export function TerminalArea({ auxiliaryControls = false, visible = true, workbench }: {
  auxiliaryControls?: boolean
  visible?: boolean
  workbench?: {
    sessionActionsHost: HTMLDivElement | null
    onInstallStatusHostChange?: (host: HTMLDivElement | null) => void
  }
}) {
  const { sessionActionsHost, onInstallStatusHostChange } = workbench ?? {}
  useCodexQuotaEvents()
  const reducedMotion = useReducedMotion()
  const memorySaver = useThemeStore(s => s.preferences.memorySaver)
  const terminalLauncher = useSuperAgentUIStore(state => state.terminalLauncher)
  const { t } = useI18n('terminal')
  // Geometry and collapse are owned by GlobalToolsLayout. Subscribing to them
  // here rerenders every terminal/editor on each outer splitter movement.
  const globalTools = useGlobalToolsStore(useShallow((s) => ({
    paneTree: s.paneTree, focused: s.focused, focusedPaneId: s.focusedPaneId, collapsed: s.collapsed,
    collapsePaneLayout: s.collapsePaneLayout, setFocusedPane: s.setFocusedPane,
    setPaneTab: s.setPaneTab, reorderPaneTab: s.reorderPaneTab,
    movePaneTabToIndex: s.movePaneTabToIndex, dropContent: s.dropContent, resizePane: s.resizePane,
  })))
  // P5: useShallow 细粒度订阅——整 store 订阅会让任意无关字段变化都重渲染这棵大组件树
  const {
    workspaces,
    terminals,
    activeTerminalId,
    activeWorkspaceId,
    terminalSnapshots,
    paneTree,
    focusedPaneId,
    setActiveTerminal,
    removeTerminal,
    setFocusedPane,
    setPaneTab,
    collapsePaneLayout,
    resizePane,
    moveTerminalToPane,
    splitPaneWithTerminal,
    movePaneContentToPane,
    splitPaneWithContent,
    reorderPaneTab,
    movePaneTabToIndex,
    closePaneTab,
    setTabDragInFlight,
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      terminals: s.terminals,
      activeTerminalId: s.activeTerminalId,
      activeWorkspaceId: s.activeWorkspaceId,
      terminalSnapshots: s.terminalSnapshots,
      paneTree: s.paneTree,
      focusedPaneId: s.focusedPaneId,
      setActiveTerminal: s.setActiveTerminal,
      removeTerminal: s.removeTerminal,
      setFocusedPane: s.setFocusedPane,
      setPaneTab: s.setPaneTab,
      collapsePaneLayout: s.collapsePaneLayout,
      resizePane: s.resizePane,
      moveTerminalToPane: s.moveTerminalToPane,
      splitPaneWithTerminal: s.splitPaneWithTerminal,
      movePaneContentToPane: s.movePaneContentToPane,
      splitPaneWithContent: s.splitPaneWithContent,
      reorderPaneTab: s.reorderPaneTab,
      movePaneTabToIndex: s.movePaneTabToIndex,
      closePaneTab: s.closePaneTab,
      setTabDragInFlight: s.setTabDragInFlight,
    }))
  )
  const [hotWorkspaceIds, setHotWorkspaceIds] = useState<string[]>(() =>
    touchWorkspaceSurfaceRecency([], activeWorkspaceId)
  )
  const hotWorkspaceEvictionTimerRef = useRef<number | null>(null)
  const setLoadState = useAppStore((s) => s.setLoadState)
  const terminalAreaRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Removing a focused editor during React's commit can skip focusout. The
    // selection tracker then retains the detached pane until another edit.
    const releaseEditor = (region: 'project' | 'tools') => {
      const editor = document.activeElement
      if (editor instanceof HTMLElement && editor.matches('input, textarea, [contenteditable="true"]') &&
        terminalAreaRef.current?.contains(editor) && editor.closest(`[data-pane-region="${region}"]`)) editor.blur()
    }
    const offProject = useWorkspaceStore.subscribe((next, previous) => {
      if (previous.paneTree && !next.paneTree) releaseEditor('project')
    })
    const offTools = useGlobalToolsStore.subscribe((next, previous) => {
      if (previous.paneTree && !next.paneTree) releaseEditor('tools')
    })
    return () => { offProject(); offTools() }
  }, [])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [drawerMounted, setDrawerMounted] = useState(false)
  const drawerRef = useRef<HTMLDivElement>(null)
  const drawerToggleRef = useRef<HTMLButtonElement>(null)
  const drawerPanelRef = useRef<HTMLElement>(null)
  const drawerScrollRef = useRef<HTMLDivElement>(null)
  useBrowserOcclusion(drawerMounted)
  const closeDrawer = useCallback((restoreFocus = false) => {
    setDrawerOpen(false)
    if (restoreFocus) drawerToggleRef.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (drawerOpen) { setDrawerMounted(true); return }
    const timer = window.setTimeout(() => setDrawerMounted(false), reducedMotion ? 0 : 190)
    return () => window.clearTimeout(timer)
  }, [drawerOpen, reducedMotion])
  useLayoutEffect(() => {
    if (drawerPanelRef.current) drawerPanelRef.current.inert = !drawerOpen
    if (drawerOpen && drawerScrollRef.current) drawerScrollRef.current.scrollTop = 0
  }, [drawerOpen, drawerMounted])
  useEffect(() => {
    if (!drawerOpen) return
    const outside = (event: Event) => {
      if (event.target instanceof Node && !drawerRef.current?.contains(event.target)) closeDrawer()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeDrawer(true) }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [drawerOpen, closeDrawer])
  const [drawerHeight, setDrawerHeight] = useState<number | undefined>(undefined)
  const [drawerMeasuredHeight, setDrawerMeasuredHeight] = useState(0)
  useLayoutEffect(() => {
    const panel = drawerPanelRef.current
    if (!drawerMounted || !panel) return
    const measure = () => setDrawerMeasuredHeight(Math.round(panel.getBoundingClientRect().height))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [drawerMounted])
  const [drawerResizing, setDrawerResizing] = useState(false)
  const drawerResizeRef = useRef<{ pointerId: number; target: HTMLDivElement; startY: number; startHeight: number; maximum: number } | null>(null)
  const drawerBodyStyleRef = useRef<{ cursor: string; userSelect: string } | null>(null)
  const drawerKeyboardResizeUntilRef = useRef(0)
  const [paneMenuOwner, setPaneMenuOwner] = useState<string | null>(null)
  const fileCloseRef = useRef<(() => void) | null>(null)
  const [filePane, setFilePane] = useState<ToolPaneLocation | null>(null)
  const [superAgentPane, setSuperAgentPane] = useState<ToolPaneLocation | null>(null)
  const cancelTabDragRef = useRef<(() => void) | null>(null)
  // AC7: launching guard for handlePresetSelect, mirroring TerminalSelector's
  // launchingPreset pattern. Prevents double-click / rapid preset selection
  // from firing two concurrent terminal:create requests for the same preset.
  const [launchingPreset, setLaunchingPreset] = useState(false)
  // 新建终端菜单按设置里的条目与显隐实时生成；设置「终端管理」改完即生效。
  const shellProfiles = useShellProfilesStore((s) => s.settings)
  const terminalMenuItems = useMemo(() => buildTerminalMenuItems(shellProfiles), [shellProfiles])
  const terminalsById = useMemo(() => {
    const map = new Map<string, Terminal>()
    for (const snapshot of Object.values(terminalSnapshots)) {
      for (const terminal of snapshot.terminals) {
        map.set(terminal.id, terminal)
      }
    }
    for (const terminal of terminals) {
      map.set(terminal.id, terminal)
    }
    return map
  }, [terminalSnapshots, terminals])

  const workspaceSurfaces = useMemo(() => {
    return buildWorkspaceTerminalSurfaces(terminalSnapshots, activeWorkspaceId, {
      paneTree,
      activeTerminalId,
      focusedPaneId,
    }, hotWorkspaceIds)
  }, [activeTerminalId, activeWorkspaceId, focusedPaneId, hotWorkspaceIds, paneTree, terminalSnapshots])

  useEffect(() => {
    setHotWorkspaceIds((recentWorkspaceIds) =>
      touchWorkspaceSurfaceRecency(
        recentWorkspaceIds,
        activeWorkspaceId,
        MAX_HOT_WORKSPACE_SURFACES + 1,
      )
    )

    if (hotWorkspaceEvictionTimerRef.current !== null) {
      window.clearTimeout(hotWorkspaceEvictionTimerRef.current)
    }
    hotWorkspaceEvictionTimerRef.current = window.setTimeout(() => {
      hotWorkspaceEvictionTimerRef.current = null
      setHotWorkspaceIds((recentWorkspaceIds) =>
        recentWorkspaceIds.slice(0, MAX_HOT_WORKSPACE_SURFACES)
      )
    }, HOT_WORKSPACE_EVICTION_GRACE_MS)

    return () => {
      if (hotWorkspaceEvictionTimerRef.current !== null) {
        window.clearTimeout(hotWorkspaceEvictionTimerRef.current)
        hotWorkspaceEvictionTimerRef.current = null
      }
    }
  }, [activeWorkspaceId])

  const closePaneMenu = useCallback((owner?: string) => {
    setPaneMenuOwner(current => owner && current !== owner ? current : null)
  }, [])

  const togglePaneMenu = useCallback((owner: string) => {
    setPaneMenuOwner(current => current === owner ? null : owner)
  }, [])

  // 点击外部关闭弹出环
  useEffect(() => {
    if (!paneMenuOwner) return
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      if (!target?.closest('[data-terminal-menu-root="true"]')) {
        closePaneMenu()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [closePaneMenu, paneMenuOwner])

  useEffect(() => {
    if (paneTree) return
    if (terminals.length <= 1) {
      setLoadState('no-terminal')
      return
    }
    setActiveTerminal(activeTerminalId ?? terminals[0].id)
  }, [activeTerminalId, paneTree, setActiveTerminal, setLoadState, terminals])

  const handleKillTerminal = useCallback(
    async (id: string, e?: React.MouseEvent) => {
      e?.stopPropagation()
      try {
        await window.electron.terminal.kill(id)
      } catch {
        // ignore
      }
      removeTerminal(id)
      applyTerminalDraftLifecycle('kill-removed', id)
      useTurnChangesStore.getState().clearTerminal(id)
      if (useWorkspaceStore.getState().terminals.length === 0) {
        setLoadState('no-terminal')
      }
    },
    [removeTerminal, setLoadState]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey || (!event.ctrlKey && !event.metaKey)) return
      const key = event.key.toLowerCase()
      /*-- Ctrl/Cmd+Shift+B：主动调用浏览器（已有则激活，否则新建）。
           Markdown 的 Ctrl/Cmd+Shift+N 已随入口移到全局，不再依赖抽屉挂载。 --*/
      if (key === 'b') {
        event.preventDefault()
        void useWorkspaceStore.getState().openBrowserInWorkspace()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  /*-- 关闭浏览器 pane tab：先销毁主进程 surface 再移除 pane 内容 --*/
  const handleCloseBrowserTab = useCallback(
    async (paneId: string, tabId: string, surfaceId: string) => {
      const global = useGlobalToolsStore.getState().browserSurfaceId === surfaceId
      await destroyBrowserSurface(surfaceId)
      if (global) useGlobalToolsStore.getState().forgetBrowser(surfaceId)
      else closePaneTab(paneId, tabId)
    },
    [closePaneTab]
  )

  /*-- 关闭 Markdown 标签只移除呈现，不碰草稿：删除文稿是编辑器里的独立动作 --*/
  const handleCloseMarkdownTab = useCallback(
    (paneId: string, tabId: string) => {
      if (getLeafPanes(useGlobalToolsStore.getState().paneTree).some((pane) => pane.id === paneId)) {
        if (tabId === 'file-preview' && useEditorStore.getState().openFiles.length) {
          fileCloseRef.current?.()
        } else useGlobalToolsStore.getState().closePaneTab(paneId, tabId)
      } else closePaneTab(paneId, tabId)
    },
    [closePaneTab]
  )

  /*-- 弹出为独立窗口：乐观更新载体后再移除 pane 内容，避免卸载时误隐藏已移交的视图 --*/
  const handleBrowserPopOut = useCallback(
    async (paneId: string, tabId: string, surfaceId: string) => {
      const { workspaces, activeWorkspaceId } = useWorkspaceStore.getState()
      const project = workspaces.find(item => item.id === activeWorkspaceId)
      const result = await popOutBrowserSurface(surfaceId, project && { id: project.id, name: project.name })
      if (!result.success) return
      useBrowserStore.getState().markCarrier(surfaceId, 'window')
      if (useGlobalToolsStore.getState().browserSurfaceId === surfaceId) useGlobalToolsStore.getState().closePaneTab(paneId, tabId)
      else closePaneTab(paneId, tabId)
    },
    [closePaneTab]
  )

  const handleTerminalDrop = useCallback(
    (terminalId: string, paneId: string, edge: PaneDropEdge | null, ratio: number) => {
      if (edge) {
        splitPaneWithTerminal(terminalId, paneId, edge, ratio)
        return
      }
      moveTerminalToPane(terminalId, paneId)
    },
    [moveTerminalToPane, splitPaneWithTerminal]
  )

  /*-- browser / markdown tab 拖拽落点：边缘分屏，否则移入目标 pane（与 terminal 同语义） --*/
  const handlePaneContentDrop = useCallback(
    (contentId: string, paneId: string, edge: PaneDropEdge | null, ratio: number) => {
      if (edge) {
        splitPaneWithContent(contentId, paneId, edge, ratio)
        return
      }
      movePaneContentToPane(contentId, paneId)
    },
    [movePaneContentToPane, splitPaneWithContent]
  )

  /*-- 侧栏 HTML5 拖入的 browser tab：带上 browser: 前缀转内容中立的落点处理 --*/
  const handleBrowserTabDrop = useCallback(
    (surfaceId: string, paneId: string, edge: PaneDropEdge | null, ratio: number) => {
      handlePaneContentDrop(`browser:${surfaceId}`, paneId, edge, ratio)
    },
    [handlePaneContentDrop]
  )

  /*-- tab 条内排序落点：同 pane 调整顺序，异 pane 按下标插入（画布中央落点仍走追加合并） --*/
  const handleReorderTab = useCallback(
    (paneId: string, tabId: string, targetIndex: number) => {
      reorderPaneTab(paneId, tabId, targetIndex)
    },
    [reorderPaneTab]
  )

  const handleMoveTabToIndex = useCallback(
    (contentId: string, paneId: string, targetIndex: number) => {
      movePaneTabToIndex(contentId, paneId, targetIndex)
    },
    [movePaneTabToIndex]
  )

  useLayoutEffect(() => () => cancelTabDragRef.current?.(), [activeWorkspaceId, paneTree, globalTools.paneTree, globalTools.collapsed, sessionActionsHost, visible])

  const handleFluidCandidate = useCallback((contentId: string, paneId: string, event: React.PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || !terminalAreaRef.current) return
    const source = event.currentTarget as HTMLElement
    const control = (event.target as Element).closest('[data-tab-close], button, [role="button"]')
    if (control && control !== source) return
    cancelTabDragRef.current?.()
    const region = source.closest<HTMLElement>('[data-pane-region]') ?? terminalAreaRef.current
    cancelTabDragRef.current = startPaneTabDrag({
      root: region,
      source,
      event: event.nativeEvent,
      onActiveChange: setTabDragInFlight,
      onDrop: (target) => {
        if (region.dataset.paneRegion === 'tools') {
          const tools = useGlobalToolsStore.getState()
          if (target.index !== undefined) {
            tools.movePaneTabToIndex(contentId, target.paneId, target.index)
            tools.setPaneTab(target.paneId, contentId)
          } else {
            const edge = target.zone === 'center' ? null : target.zone
            tools.dropContent(contentId, target.paneId, edge, SPLIT_RATIO_EQUAL)
            if (edge) animatePaneArrival(region, useGlobalToolsStore.getState().focusedPaneId)
          }
          return
        }
        if (target.zone === 'center' && source.hasAttribute('data-pane-drag-handle')) {
          useWorkspaceStore.getState().swapPanes(target.paneId, paneId)
          return
        }
        if (target.index !== undefined) {
          if (target.paneId === paneId) handleReorderTab(paneId, contentId, target.index)
          else handleMoveTabToIndex(contentId, target.paneId, target.index)
          // An unchanged insertion index must still select the dragged tab.
          setPaneTab(target.paneId, contentId)
          return
        }
        const edge = target.zone === 'center' ? null : target.zone
        if (contentId.startsWith('terminal:')) handleTerminalDrop(contentId.slice(9), target.paneId, edge, SPLIT_RATIO_EQUAL)
        else {
          handlePaneContentDrop(contentId, target.paneId, edge, SPLIT_RATIO_EQUAL)
        }
        if (edge) animatePaneArrival(region, useWorkspaceStore.getState().focusedPaneId)
      },
    })
  }, [setTabDragInFlight, handleReorderTab, handleMoveTabToIndex, setPaneTab, handleTerminalDrop, handlePaneContentDrop])

  const handlePresetSelect = useCallback(
    async (item: TerminalPresetOption, paneId: string) => {
      closePaneMenu()
      if (!activeWorkspaceId) return
      // AC7: reject concurrent preset launches (double-click, rapid reselect).
      if (launchingPreset) return

      const workspace = useWorkspaceStore.getState().workspaces.find((w) => w.id === activeWorkspaceId)
      if (!workspace) return

      setLaunchingPreset(true)
      try {
        await launchTerminalPreset({
          preset: item.type,
          paneId,
          workspaceId: activeWorkspaceId,
          workspacePath: workspace.path,
          cwd: useWorktreeStore.getState().activePaths[activeWorkspaceId] ?? workspace.path,
          // shell 条目保留用户写的名称（新建后终端显示实际 shell 名），CLI 预设沿用原小写名。
          name: item.type === 'shell' ? item.name : item.name.toLowerCase(),
          // 临时选择只作用本次新建：传条目 id，不动全局默认值。
          ...(item.shellProfileId ? { shellProfileId: item.shellProfileId } : {}),
        })
      } finally {
        setLaunchingPreset(false)
      }
    },
    [activeWorkspaceId, closePaneMenu, launchingPreset]
  )

  useEffect(() => {
    // Pane menus read these saved entries even when launch prewarming is disabled.
    warmShellProfilesCache()
    if (memorySaver) return
    warmDefaultShellCache()
    warmTerminalCreatePath()
  }, [memorySaver])

  const panes = useMemo(() => getLeafPanes(paneTree), [paneTree])
  const layout = useWorkspaceStore(s => canRestoreQuickSplit(s) ? s.previousLayout : null)
  const quickRows = layout?.rows ?? 0
  const quickActive = quickRows > 0
  const visibleRows = layout?.size === 2 && layout.sessionCount > 2 ? 1 : Math.min(quickRows, 2)
  useLayoutEffect(() => {
    if (!quickActive) return
    const host = terminalAreaRef.current?.querySelector<HTMLElement>('[data-pane-host]')
    if (!host) return
    const observer = new ResizeObserver(() => useWorkspaceStore.getState().resizeQuickSplit(host.clientWidth))
    observer.observe(host)
    return () => observer.disconnect()
  }, [quickActive])
  useLayoutEffect(() => {
    if (!quickRows) return
    const grid = terminalAreaRef.current?.querySelector<HTMLElement>('[data-quick-split-layout]')
    const pane = grid?.querySelector<HTMLElement>('[data-focused="true"]')
    if (!grid || !pane || grid.scrollHeight <= grid.clientHeight) return
    const top = pane.offsetTop - grid.scrollTop
    if (top < 0 || pane.offsetHeight >= grid.clientHeight) grid.scrollTop += top
    else if (top + pane.offsetHeight > grid.clientHeight) grid.scrollTop += top + pane.offsetHeight - grid.clientHeight
  }, [layout, quickRows, focusedPaneId])
  const activeTerminal = activeTerminalId ? terminalsById.get(activeTerminalId) ?? null : null
  const footerWorkspace = workspaces.find(workspace => workspace.id === (activeTerminal?.workspaceId ?? activeWorkspaceId))
  // Overlapping the visible pane identities reserves their shared width during a focus change.
  const footerTerminals = panes.flatMap(pane => {
    const tab = activePaneTab(pane)
    const terminal = tab?.type === 'terminal' && terminalsById.get(tab.terminalId)
    return terminal ? [terminal] : []
  })
  if (activeTerminal && !footerTerminals.includes(activeTerminal)) footerTerminals.push(activeTerminal)

  const getDrawerMaxHeight = useCallback(() => {
    const areaHeight = terminalAreaRef.current?.clientHeight ?? 0
    return Math.max(DRAWER_MIN_HEIGHT, Math.min(window.innerHeight * .6, areaHeight - DRAWER_MIN_PANE_HEIGHT))
  }, [])

  const finishDrawerResize = useCallback(() => {
    const session = drawerResizeRef.current
    if (session?.target.hasPointerCapture(session.pointerId)) {
      session.target.releasePointerCapture(session.pointerId)
    }
    drawerResizeRef.current = null
    if (session) setDrawerResizing(false)
    if (drawerBodyStyleRef.current) {
      document.body.style.cursor = drawerBodyStyleRef.current.cursor
      document.body.style.userSelect = drawerBodyStyleRef.current.userSelect
      drawerBodyStyleRef.current = null
    }
  }, [])

  useEffect(() => finishDrawerResize, [finishDrawerResize])

  useEffect(() => {
    if (!drawerOpen) finishDrawerResize()
  }, [drawerOpen, finishDrawerResize])

  const handleDrawerResizeStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    finishDrawerResize()
    const maximum = getDrawerMaxHeight()
    drawerResizeRef.current = {
      pointerId: event.pointerId,
      target: event.currentTarget,
      startY: event.clientY,
      startHeight: Math.min(drawerPanelRef.current?.getBoundingClientRect().height || 360, maximum),
      maximum,
    }
    drawerBodyStyleRef.current = {
      cursor: document.body.style.cursor,
      userSelect: document.body.style.userSelect,
    }
    document.body.style.cursor = 'row-resize'
    document.body.style.userSelect = 'none'
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrawerResizing(true)
    event.preventDefault()
  }

  const handleDrawerResizeMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = drawerResizeRef.current
    if (!session || session.pointerId !== event.pointerId) return
    setDrawerHeight(clampDrawerHeight(session.startHeight + session.startY - event.clientY, session.maximum))
  }

  const handleDrawerResizeEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drawerResizeRef.current?.pointerId === event.pointerId) finishDrawerResize()
  }

  const handleDrawerResizeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const maximum = getDrawerMaxHeight()
    const current = Math.min(drawerPanelRef.current?.getBoundingClientRect().height || 360, maximum)
    const heights: Partial<Record<string, number>> = {
      ArrowUp: current + 16,
      ArrowDown: current - 16,
      Home: DRAWER_MIN_HEIGHT,
      End: maximum,
    }
    const height = heights[event.key]
    if (height === undefined) return
    event.preventDefault()
    // The focused terminal re-takes DOM focus on every refit; keep the handle focused for the keystrokes that follow.
    drawerKeyboardResizeUntilRef.current = Date.now() + 250
    const clamped = clampDrawerHeight(height, maximum)
    setDrawerHeight(clamped)
  }

  const handleDrawerResizeBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const stolenByTerminal = event.relatedTarget instanceof HTMLElement && event.relatedTarget.classList.contains('xterm-helper-textarea')
    if (stolenByTerminal && Date.now() < drawerKeyboardResizeUntilRef.current) event.currentTarget.focus()
  }

  const toolPanes = getLeafPanes(globalTools.paneTree)
  const hasFilePreview = toolPanes.some(leaf => leaf.tabs.some(tab => tab.type === 'file-preview'))
  const hasSuperAgent = toolPanes.some(leaf => leaf.tabs.some(tab => tab.type === 'superagent'))
  const blueprintSelected = hasSelectedBlueprint(globalTools.paneTree)
  const launcherRequest = useSessionLauncherRequest(activeWorkspaceId)
  const hasProject = !!launcherRequest || paneTree !== null
    || (activeWorkspaceId !== null && (terminalLauncher || globalTools.collapsed || !(hasSuperAgent || blueprintSelected)))
  return (
      <div
        ref={terminalAreaRef}
        className={styles.area}
    >
      <GlobalToolsLayout hasProject={hasProject} projectTree={layout ? layout.paneTree : paneTree} externalControls={auxiliaryControls}
        tools={(toolsVisible) => <PaneTreeView
          inlineToolsToggle={!auxiliaryControls}
          toolsRegion menuScope="tools" setFilePane={setFilePane} setSuperAgentPane={setSuperAgentPane} node={globalTools.paneTree} workspaceVisible={visible && toolsVisible}
          terminalsById={terminalsById} focusedPaneId={globalTools.focused ? globalTools.focusedPaneId : null}
          activeTerminalId={null} showFocusChrome={getLeafPanes(globalTools.paneTree).length > 1}
          onCollapseLayout={globalTools.collapsePaneLayout} onPaneFocus={globalTools.setFocusedPane}
          onTabSelect={globalTools.setPaneTab} onKillTerminalFromTab={handleKillTerminal}
          onCloseBrowserTab={handleCloseBrowserTab} onCloseMarkdownTab={handleCloseMarkdownTab}
          onBrowserPopOut={handleBrowserPopOut} onKillTerminal={handleKillTerminal}
          onTerminalDrop={() => {}} onReorderTab={globalTools.reorderPaneTab}
          onMoveTabToIndex={globalTools.movePaneTabToIndex} onFluidCandidate={handleFluidCandidate}
          onBrowserTabDrop={(id, paneId, edge, ratio) => globalTools.dropContent('browser:' + id, paneId, edge, ratio)}
          onResize={globalTools.resizePane} paneMenuOwner={visible && toolsVisible ? paneMenuOwner : null} onTogglePaneMenu={togglePaneMenu}
          onClosePaneMenu={closePaneMenu} onCreateTerminal={handlePresetSelect} terminalMenuItems={terminalMenuItems}
        />}
        project={(projectVisible, toolsVisible) => <>
      <div className={styles.paneHost} data-pane-host="" data-launcher-boundary="">
        {(launcherRequest || !paneTree && activeWorkspaceId) && <TerminalSelector key={activeWorkspaceId} compact={!!launcherRequest?.compact} />}
        {workspaceSurfaces.map((surface) => {
          // 无项目时活动 surface 的宿主是全局哨兵，可见性按哨兵判；
          // 有项目时仍按真实 workspaceId 判。
          const workspaceVisible = projectVisible && !(launcherRequest && !launcherRequest.compact) && (activeWorkspaceId === null
            ? surface.workspaceId === GLOBAL_PANE_SCOPE
            : surface.workspaceId === activeWorkspaceId)
          const quickSplit = quickActive && visible && !launcherRequest && workspaceVisible
          const titlebarHost = visible && workspaceVisible && activeWorkspaceId && !toolsVisible
            && surface.paneTree?.type === 'leaf' && surface.paneTree.tabs.every(tab => tab.type === 'terminal')
            ? sessionActionsHost : null
          return (
            <div
              key={surface.workspaceId}
              className="absolute inset-0"
              data-quick-split-layout={quickSplit ? (layout?.size === 2 ? 'pair' : 'grid') : undefined}
              style={{
                display: workspaceVisible ? 'block' : 'none',
                ...(quickSplit ? { '--quick-rows': quickRows, '--quick-visible-rows': visibleRows } : {}),
              }}
              {...(!workspaceVisible ? { inert: '' } : {})}
              aria-hidden={!workspaceVisible}
            >
              <PaneTreeView
                menuScope={'project:' + surface.workspaceId}
                quickSplit={quickSplit}
                deferOffscreen={quickSplit && quickRows > 2}
                node={surface.paneTree}
                paneHeading={!!workbench && visible && workspaceVisible && !titlebarHost}
                sessionActionsHost={titlebarHost}
                workspaceVisible={workspaceVisible}
                terminalsById={terminalsById}
                focusedPaneId={visible && !launcherRequest && !globalTools.focused ? surface.focusedPaneId : null}
                activeTerminalId={surface.activeTerminalId}
                showFocusChrome={workspaceVisible && panes.length > 1}
                onCollapseLayout={collapsePaneLayout}
                onPaneFocus={setFocusedPane}
                onTabSelect={setPaneTab}
                onKillTerminalFromTab={handleKillTerminal}
                onCloseBrowserTab={handleCloseBrowserTab}
                onCloseMarkdownTab={handleCloseMarkdownTab}
                onBrowserPopOut={handleBrowserPopOut}
                onKillTerminal={handleKillTerminal}
                onTerminalDrop={handleTerminalDrop}
                onReorderTab={handleReorderTab}
                onMoveTabToIndex={handleMoveTabToIndex}
                onFluidCandidate={handleFluidCandidate}
                onBrowserTabDrop={handleBrowserTabDrop}
                onResize={resizePane}
                paneMenuOwner={visible && workspaceVisible ? paneMenuOwner : null}
                onTogglePaneMenu={togglePaneMenu}
                onClosePaneMenu={closePaneMenu}
                onCreateTerminal={handlePresetSelect}
                terminalMenuItems={terminalMenuItems}
              />
            </div>
          )
        })}
      </div>

      <div ref={drawerRef} className={styles.projectFooter}>
        {visible && projectVisible && onInstallStatusHostChange && <div ref={onInstallStatusHostChange}
          className={drawerMounted ? styles.installAbovePanel : undefined}
          style={drawerMounted ? { bottom: drawerMeasuredHeight } : undefined} />}
        <div data-runtime-drawer="" data-open={drawerOpen} className={styles.drawer}>
          <div className={styles.drawerBar} onClick={(event) => {
            if (!(event.target as Element).closest('button')) setDrawerOpen(value => !value)
          }}>
            <ThemedTooltip label={footerWorkspace?.path ?? t('terminal:tab.runtimeAria')}>
              <button ref={drawerToggleRef} type="button" className={styles.drawerToggle}
                aria-expanded={drawerOpen} aria-controls={getDrawerPanelId()}
                aria-label={t('terminal:tab.runtimePanelToggle')} onClick={() => setDrawerOpen(value => !value)}>
                <PanelsTopLeft size={15} strokeWidth={1.6} aria-hidden="true" />
                <span>{footerWorkspace?.name ?? t('terminal:tab.runtimeAria')}</span>
                <ChevronUp size={12} strokeWidth={1.6} aria-hidden="true" className={styles.drawerChevron} />
              </button>
            </ThemedTooltip>
            {activeTerminal ? <>
              <span className={styles.drawerDetails}>
                {footerTerminals.map(terminal => {
                  const model = modelLabel(terminal, t)
                  const provider = providerLabel(terminal.preset, t)
                  return <span key={terminal.id} className={styles.drawerIdentity} aria-hidden={terminal.id !== activeTerminal.id}>
                    <ThemedTooltip disabled={terminal.id !== activeTerminal.id} label={provider + ' · ' + terminal.cwd}>
                      <span className={styles.drawerProvider}>{provider}</span>
                    </ThemedTooltip>
                    <span className={styles.drawerModel} title={model}>{model}</span>
                  </span>
                })}
              </span>
              {visible && projectVisible && <FooterUsagePopoverGroup>
                <TerminalContextIndicator terminal={activeTerminal} />
                {activeTerminal.preset === 'codex' && activeTerminal.exitCode === undefined &&
                  <CodexQuotaIndicator key={activeTerminal.id} id={activeTerminal.id} />}
              </FooterUsagePopoverGroup>}
            </> : <span className="truncate text-[var(--shell-dim)]">{t('terminal:tab.noTelemetryData')}</span>}
            {quickActive && !launcherRequest && <QuickSplitSizes />}
          </div>
          <section ref={drawerPanelRef} id={getDrawerPanelId()} hidden={!drawerMounted} aria-hidden={!drawerOpen}
            aria-label={t('terminal:tab.runtimeAria')} className={styles.drawerPanel} data-open={drawerOpen}
            style={{ height: drawerHeight ?? 'auto', maxHeight: drawerHeight === undefined ? 'min(360px, 50dvh, calc(100dvh - 200px))' : 'min(60dvh, calc(100dvh - 200px))', transition: drawerResizing ? 'none' : undefined }}>
            {drawerOpen && (
            <div
              className="term-drawer-resize"
              {...dividerHighlight} data-resize-axis="y"
              data-resizing={drawerResizing}
              role="separator"
              aria-label={t('terminal:tab.drawerResizeAria')}
              aria-orientation="horizontal"
              aria-valuemin={DRAWER_MIN_HEIGHT}
              aria-valuemax={Math.round(getDrawerMaxHeight())}
              aria-valuenow={drawerMeasuredHeight || Math.round(Math.min(drawerHeight ?? 360, getDrawerMaxHeight()))}
              tabIndex={0}
              onPointerDown={handleDrawerResizeStart}
              onPointerMove={handleDrawerResizeMove}
              onPointerUp={handleDrawerResizeEnd}
              onPointerCancel={handleDrawerResizeEnd}
              onLostPointerCapture={handleDrawerResizeEnd}
              onKeyDown={handleDrawerResizeKeyDown}
              onBlur={handleDrawerResizeBlur}
            />
            )}
            <header className={styles.drawerHeading}>
              <div><strong>{t('terminal:tab.terminalRuntime')}</strong><span>{terminals.length} {t('terminal:sessions.countSuffix')}</span></div>
              <button type="button" className={styles.drawerClose} aria-label={t('terminal:tab.closeRuntimePanel')} onClick={() => closeDrawer(true)}><X size={15} aria-hidden="true" /></button>
            </header>
            <ScrollArea ref={drawerScrollRef} className={styles.drawerScroll}>
              {terminals.length === 0 ? <div className={styles.drawerEmpty}>{t('terminal:tab.noTelemetryData')}</div> :
                <div className={styles.runtimeGrid}>
                  {terminals.map(terminal => <TerminalUsageCard key={terminal.id} terminal={terminal} visible={drawerOpen} mounted={drawerMounted || drawerOpen}
                    active={terminal.id === activeTerminalId} workspaceName={workspaces.find(workspace => workspace.id === terminal.workspaceId)?.name}
                    onSelect={setActiveTerminal} />)}
                </div>}
            </ScrollArea>
          </section>
        </div>
      </div>

        </>}
      />
      {hasSuperAgent && <ResidentToolPane location={superAgentPane}>
        <SuperAgentWorkspace visible={superAgentPane?.visible ?? false} focused={superAgentPane?.focused ?? false}
          toolbarHost={superAgentPane?.toolbarHost ?? null} />
      </ResidentToolPane>}
      {hasFilePreview && <ResidentToolPane location={filePane}>
        <FileEditor active={filePane?.visible ?? false} focused={filePane?.focused ?? false} closeRef={fileCloseRef} />
      </ResidentToolPane>}

    </div>
  )
}
