import { ScrollArea } from '@janusx/ui'
import { useLayoutEffect, useRef } from 'react'
import { useAssistantPendingCount } from '@/components/knowledge/useAssistantPendingCount'
// Note: .agents/notes/workbench/right-dock.md
import { Puzzle } from 'lucide-react'
import { getRightToolDefinitions, isRightToolEnabled, rightToolLabel } from '@/right-tools/registry'
import type { RightToolDefinition, RightToolId } from '@/right-tools/types'
import { useExtensionViews } from '@/extensions/react'
import { extensionRegistry } from '@/extensions/registry'
import { useWorkspaceStore } from '@/stores/workspace'
import { useExperimentalStore } from '@/stores/experimental'
import { useI18n } from '@/i18n/useI18n'
import { ThemedTooltip } from '@/components/ui/ThemedTooltip'
import { SlidingSelection } from '@/components/shared/SlidingSelection'
import { usePendingToolActivation } from './usePendingToolActivation'
import styles from './RightDock.module.css'

interface RightToolRailProps {
  openToolIds: readonly RightToolId[]
  activeToolId: RightToolId | null
  onToggleTool: (toolId: RightToolId) => void
  visible?: boolean
}

export function RightToolRail({
  openToolIds,
  activeToolId,
  onToggleTool,
  visible = true,
}: RightToolRailProps) {
  const { t } = useI18n('common')
  useExtensionViews()
  const workspaceId = useWorkspaceStore((state) => state.activeWorkspaceId)
  const personaEnabled = useExperimentalStore((s) => s.persona)
  const knowledgeEnabled = useExperimentalStore((s) => s.knowledge)
  const pending = useAssistantPendingCount(visible)
  const visibleTools = getRightToolDefinitions().filter((tool) => isRightToolEnabled(tool.id, { persona: personaEnabled, knowledge: knowledgeEnabled })
    && (extensionRegistry.getView(tool.id)?.scope !== 'project' || workspaceId))
  const toolsRef = useRef<HTMLDivElement>(null)
  const toolsLayoutKey = visibleTools.map((tool) => tool.id).join(',')
  const { pendingToolId, visualToolId, requestActivate } = usePendingToolActivation({
    activeToolId, validToolIds: visibleTools.map((tool) => tool.id), onActivate: onToggleTool,
    disabled: !visible, resetKey: `${workspaceId}:${openToolIds.join(',')}`, toggleCurrent: true,
  })
  useLayoutEffect(() => {
    const viewport = toolsRef.current?.parentElement
    const item = toolsRef.current?.querySelector('[data-visual-active="true"]')
    if (!visible || !viewport || !item) return
    const { left, right } = item.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    if (left < bounds.left) viewport.scrollLeft += left - bounds.left
    else if (right > bounds.right) viewport.scrollLeft += right - bounds.right
  }, [visualToolId, visible])
  return (
    <ScrollArea axis="x" className={styles.headerTools} role="toolbar" aria-busy={pendingToolId !== null} aria-label={t('common:rightTool.railAria')}>
      <div ref={toolsRef} className={styles.railTools}>
        <SlidingSelection containerRef={toolsRef} activeId={visualToolId} itemAttribute="data-rail-tool"
          layoutKey={toolsLayoutKey} className={styles.railIndicator}
          testId="right-tool-rail-indicator" />
        {visibleTools.map((tool) => {
          const state = activeToolId === tool.id ? 'active' : openToolIds.includes(tool.id) ? 'open' : 'closed'
          const stateLabel = state === 'active'
            ? t('common:rightTool.railStateActive')
            : state === 'open'
              ? t('common:rightTool.railStateOpen')
              : t('common:rightTool.railStateClosed')
          return (
            <ThemedTooltip key={tool.id} label={rightToolLabel(tool, t)} placement="bottom">
              <button
                id={`right-tool-rail-${tool.id}`}
                type="button"
                className={styles.railButton}
                data-state={state}
                data-rail-tool={tool.id}
                data-visual-active={visible && visualToolId === tool.id}
                data-pending={pendingToolId === tool.id}
                data-onboarding={tool.id === 'files' ? 'files' : undefined}
                aria-label={t('common:rightTool.railButtonAria', { label: rightToolLabel(tool, t, 'ariaLabel'), state: stateLabel })}
                aria-pressed={visible && state === 'active'}
                aria-controls={`right-tool-panel-${tool.id}`}
                aria-expanded={visible && state === 'active'}
                onPointerEnter={tool.preload}
                onFocus={tool.preload}
                onClick={() => requestActivate(tool.id)}
              >
                <ToolIcon tool={tool} />
                {visible && visualToolId === tool.id && <span className={styles.toolLabel}>{rightToolLabel(tool, t, 'shortTitle')}</span>}
                {tool.id === 'assist' && pending !== null && pending > 0 && <span className={styles.railBadge}>{pending > 99 ? '99+' : pending}</span>}
              </button>
            </ThemedTooltip>
          )
        })}
      </div>
    </ScrollArea>
  )
}

function ToolIcon({ tool }: { tool: RightToolDefinition }) {
  const Icon = tool.iconComponent ?? Puzzle
  return <Icon className={styles.railIcon} size={16} strokeWidth={1.6} aria-hidden="true" />
}
