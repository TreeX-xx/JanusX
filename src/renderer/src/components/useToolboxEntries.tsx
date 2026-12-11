import type { ReactNode } from 'react'
import { Globe, Puzzle } from 'lucide-react'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openSuperAgent } from '@/lib/superagent-navigation'
import { MarkdownIcon } from './ui/MarkdownIcon'
import { pluginViewIcons } from '@/extensions/plugin-icons'

import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import { useRightToolStore } from '@/stores/right-tools'
import { canonicalRightToolId } from '@/right-tools/registry'
import { extensionCommands } from '@/extensions/commands'
import { openExtensionView } from '@/extensions/workbench'
import { getLeafPanes, usesToolPane } from '@/lib/workspace-pane'
import { useI18n } from '@/i18n/useI18n'
import { useAppStore } from '@/stores/app'
import { useExtensionCommands } from '@/extensions/react'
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
  open: () => void | Promise<void>
}

export function useToolboxEntries(): ToolboxEntry[] {
  const superAgentEnabled = useSuperAgentEnabled()
  const { t } = useI18n()
  const openBrowserInWorkspace = useWorkspaceStore((s) => s.openBrowserInWorkspace)
  const openMarkdownInWorkspace = useWorkspaceStore((s) => s.openMarkdownInWorkspace)
  const paneTree = useGlobalToolsStore((s) => s.paneTree)
  const projectTree = useWorkspaceStore((s) => s.paneTree)
  const browserSurfaceId = useGlobalToolsStore((s) => s.browserSurfaceId)
  const workspaceId = useWorkspaceStore((s) => s.activeWorkspaceId)
  const openRightTools = useRightToolStore((s) => s.openToolIds)
  const activeWorkbench = useAppStore(s => s.activeWorkbench)
  useExtensionCommands()
  const openState = { ...resolveGlobalToolOpenState(paneTree), browser: browserSurfaceId !== null }
  return [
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
      id: 'markdown',
      icon: <MarkdownIcon className={`${styles.menuIcon} ${styles.markdownIcon}`} strokeWidth={1.75} aria-hidden="true" />,
      label: t('common:toolGroup.markdown'),
      actionLabel: openState.markdown ? t('common:toolGroup.markdownOpened') : t('common:toolGroup.markdownAction'),
      opened: openState.markdown,
      open: () => openMarkdownInWorkspace(),
    },
    ...extensionCommands.getToolboxMenus(Boolean(workspaceId)).map((entry) => {
      const view = entry.view
      const Icon = view.icon ?? Puzzle
      const title = extensionCommands.getSnapshot().commands.find((command) => command.id === entry.commandId)?.title ?? view.title
      const workbench = view.location === 'workbench'
      const workbenchOpen = workbench && activeWorkbench === view.id
      const actionLabel = workbenchOpen ? t('common:toolGroup.returnToTool', { name: view.title }) : title
      return {
        id: entry.id,
        icon: <Icon className={styles.menuIcon} size={14} strokeWidth={1.5} aria-hidden="true" />,
        label: title,
        actionLabel,
        workbench,
        disabled: !extensionCommands.canExecute(entry.commandId, Boolean(workspaceId)),
        opened: workbench ? workbenchOpen : view.location === 'right'
          ? openRightTools.some((id) => id === canonicalRightToolId(view.id))
          : getLeafPanes(usesToolPane(view.id, view.scope) ? paneTree : projectTree).some((leaf) => leaf.tabs.some((tab) => tab.type === 'extension' && tab.viewId === view.id)),
        open: () => { extensionCommands.execute(entry.commandId, Boolean(workspaceId), openExtensionView) },
      }
    }),
  ]
}
