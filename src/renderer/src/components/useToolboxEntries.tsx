import type { ReactNode } from 'react'
import { Globe, MonitorPlay, Puzzle } from 'lucide-react'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openBesideSuperAgent, openSuperAgent } from '@/lib/superagent-navigation'
import { DESIGN_VIEW } from '../../../shared/design/plugin'
import { MarkdownIcon } from './ui/MarkdownIcon'
import { pluginViewIcons } from '@/extensions/plugin-icons'

import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import { useRightToolStore } from '@/stores/right-tools'
import { useExtensionCommands, useExtensionViews } from '@/extensions/react'
import { canonicalRightToolId, getRightToolDefinitions, getRightToolView, rightToolLabel, isRightToolEnabled } from '@/right-tools/registry'
import { useExperimentalStore } from '@/stores/experimental'
import { extensionCommands } from '@/extensions/commands'
import { openExtensionView } from '@/extensions/workbench'
import { getLeafPanes, usesToolPane } from '@/lib/workspace-pane'
import { useI18n } from '@/i18n/useI18n'
import { useAppStore } from '@/stores/app'
import { resolveGlobalToolOpenState } from '@/lib/global-tool-entry'
import styles from './TitlebarToolGroup.module.css'

const SuperAgentIcon = pluginViewIcons.get('official.superagent') ?? Puzzle

export interface ToolboxEntry {
  id: string
  icon: ReactNode
  label: string
  actionLabel: string
  opened: boolean
  disabled?: boolean
  workbench?: boolean
  project?: boolean
  open: () => void | Promise<void>
}

export function useToolboxEntries(): ToolboxEntry[] {
  const superAgentEnabled = useSuperAgentEnabled()
  const { t } = useI18n()
  const terminalId = useWorkspaceStore(s => s.activeTerminalId)
  const openBrowserInWorkspace = useWorkspaceStore((s) => s.openBrowserInWorkspace)
  const openMarkdownInWorkspace = useWorkspaceStore((s) => s.openMarkdownInWorkspace)
  const paneTree = useGlobalToolsStore((s) => s.paneTree)
  const projectTree = useWorkspaceStore((s) => s.paneTree)
  const browserSurfaceId = useGlobalToolsStore((s) => s.browserSurfaceId)
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const openRightTools = useRightToolStore((s) => s.openToolIds)
  const activeWorkbench = useAppStore(s => s.activeWorkbench)
  const { commands } = useExtensionCommands()
  useExtensionViews()
  const knowledge = useExperimentalStore(s => s.knowledge)
  const persona = useExperimentalStore(s => s.persona)
  // A contributed command owns its own visibility and ordering, including hidden menu items.
  const commandViews = new Set(commands.map(command => command.viewId))
  const dockTools = getRightToolDefinitions().filter(tool => {
    const view = getRightToolView(tool.id)
    return view && !commandViews.has(view.id) && isRightToolEnabled(tool.id, { knowledge, persona })
  })
  const openState = { ...resolveGlobalToolOpenState(paneTree), browser: browserSurfaceId !== null }
  return [
    ...(typeof window !== 'undefined' && window.electron?.windowPreview ? [{
      id: 'codex-live', icon: <MonitorPlay className={styles.menuIcon} size={16} />,
      label: 'Codex Live', actionLabel: 'Codex Live', opened: false, disabled: !terminalId,
      open: () => { if (terminalId) window.electron.windowPreview?.open('terminal:' + terminalId) },
    }] : []),
    ...dockTools.map(tool => {
      const view = getRightToolView(tool.id)
      const project = view?.scope === 'project'
      const Icon = tool.iconComponent ?? Puzzle
      const label = rightToolLabel(tool, t)
      return {
        id: tool.id, icon: <Icon className={styles.menuIcon} size={16} aria-hidden="true" />,
        label, actionLabel: label, project, disabled: project && !workspaceId,
        opened: view?.location === 'workspace'
          ? getLeafPanes(paneTree).some(leaf => leaf.tabs.some(tab => tab.type === 'extension' && tab.viewId === view.id))
          : openRightTools.includes(tool.id),
        open: () => useRightToolStore.getState().openTool(tool.id),
      }
    }),
    ...(superAgentEnabled ? [{
      id: 'superagent', icon: <SuperAgentIcon className={styles.menuIcon} size={16} />,
      label: 'Janus SuperAgent', actionLabel: t('janus:superagent.open'),
      opened: getLeafPanes(paneTree).some(leaf => leaf.tabs.some(tab => tab.type === 'superagent')),
      open: openSuperAgent,
    }] : []),
    {
      id: 'browser',
      icon: <Globe className={styles.menuIcon} size={14} strokeWidth={1.5} aria-hidden="true" />,
      label: t('common:toolGroup.browser'),
      actionLabel: openState.browser ? t('common:toolGroup.browserOpened') : t('common:toolGroup.browserAction'),
      opened: openState.browser,
      open: () => openBrowserInWorkspace(),
    },
    {
      id: 'markdown', project: Boolean(workspaceId),
      icon: <MarkdownIcon className={`${styles.menuIcon} ${styles.markdownIcon}`} strokeWidth={1.75} aria-hidden="true" />,
      label: t('common:toolGroup.markdown'),
      actionLabel: openState.markdown ? t('common:toolGroup.markdownOpened') : t('common:toolGroup.markdownAction'),
      opened: openState.markdown,
      open: () => openMarkdownInWorkspace(),
    },
    ...extensionCommands.getToolboxMenus(Boolean(workspaceId)).map((entry) => {
      const view = entry.view
      const Icon = view.icon ?? Puzzle
      const title = commands.find((command) => command.id === entry.commandId)?.title ?? view.title
      const workbench = view.location === 'workbench'
      const workbenchOpen = workbench && activeWorkbench === view.id
      const actionLabel = workbenchOpen ? t('common:toolGroup.returnToTool', { name: view.title }) : title
      return {
        id: entry.id,
        icon: <Icon className={styles.menuIcon} size={14} strokeWidth={1.5} aria-hidden="true" />,
        label: title,
        actionLabel,
        workbench,
        project: view.scope === 'project',
        disabled: !extensionCommands.canExecute(entry.commandId, Boolean(workspaceId)),
        opened: workbench ? workbenchOpen : view.location === 'right'
          ? openRightTools.some((id) => id === canonicalRightToolId(view.id))
          : getLeafPanes(usesToolPane(view.id, view.scope) ? paneTree : projectTree).some((leaf) => leaf.tabs.some((tab) => tab.type === 'extension' && tab.viewId === view.id)),
        open: () => { extensionCommands.execute(entry.commandId, Boolean(workspaceId), id => {
          const tools = useGlobalToolsStore.getState()
          if (id === DESIGN_VIEW && workspaceId && tools.focused && !tools.collapsed && tools.focusedTabId === 'superagent') {
            return openBesideSuperAgent(id, workspaceId)
          }
          return openExtensionView(id)
        }) },
      }
    }),
  ]
}
