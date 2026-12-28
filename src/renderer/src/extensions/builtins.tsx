// built-in right-hand views and compatibility — see weave:workbench-sidebar
import { lazy, Suspense, type ComponentType } from 'react'
import { Files, GitBranch, GitPullRequest } from 'lucide-react'
import { AutomationIcon } from '@/components/ui/AutomationIcon'
import { RepositoryIcon } from '@/components/ui/RepositoryIcon'
import type { RightToolDefinition } from '@/right-tools/types'
import { useThemeStore } from '@/stores/theme'
import type { ExtensionDefinition, ExtensionViewProps } from './types'

interface BuiltinRightExtension {
  definition: ExtensionDefinition
  tool: RightToolDefinition
}

function hostRightExtension(
  tool: RightToolDefinition & { title: string },
  load: () => Promise<{ default: ComponentType<{ active?: boolean }> }>,
  extensionId = `janusx.${tool.id}`,
): BuiltinRightExtension {
  // Defer tool imports: stores consult contribution metadata during hydration.
  const projectTool = tool.id === 'files' || tool.id === 'git' || tool.id === 'fork-review'
  const Tool = lazy(load)
  function View({ active }: ExtensionViewProps) {
    return <Suspense fallback={null}><Tool active={active} /></Suspense>
  }
  return {
    tool: { ...tool, preload: () => {
      if (!useThemeStore.getState().preferences.memorySaver) void load().catch(() => {})
    } },
    definition: {
      id: extensionId,
      // Preserve the built-in toolbox IDs, translations and user pin order.
      commands: [],
      views: [{
        id: 'panel', title: tool.title, location: projectTool ? 'workspace' : 'right', scope: projectTool ? 'project' : 'application',
        icon: tool.iconComponent, order: tool.order, component: View,
      }],
    },
  }
}

// The tools retain their existing project/worktree subscriptions and host services.
export const BUILTIN_RIGHT_EXTENSIONS: readonly BuiltinRightExtension[] = [
  hostRightExtension({
    id: 'files', title: 'Files',
    titleKey: 'common:rightTool.tool.files.title',
    shortTitleKey: 'common:rightTool.tool.files.shortTitle',
    ariaLabelKey: 'common:rightTool.tool.files.ariaLabel',
    iconComponent: Files, order: 0, instancePolicy: 'single', mountPolicy: 'while-open',
    panelWidth: { min: 240, default: 320, max: 420 },
  }, () => import('@/components/FileExplorerTool').then(({ FileExplorerTool }) => ({ default: FileExplorerTool }))),
  hostRightExtension({
    id: 'git', title: 'Git',
    titleKey: 'common:rightTool.tool.git.title',
    shortTitleKey: 'common:rightTool.tool.git.shortTitle',
    ariaLabelKey: 'common:rightTool.tool.git.ariaLabel',
    iconComponent: GitBranch, order: 1, instancePolicy: 'single', mountPolicy: 'while-open',
    panelWidth: { min: 340, default: 360, max: 520 },
  }, () => import('@/components/GitPanel').then(({ GitPanel }) => ({ default: GitPanel }))),
  // weave:workbench-conversation-fork
  hostRightExtension({
    id: 'fork-review', title: 'Review forks', titleKey: 'terminal:fork.review',
    iconComponent: GitPullRequest, order: 2, instancePolicy: 'single', mountPolicy: 'while-open',
    panelWidth: { min: 280, default: 380, max: 560 },
  }, () => import('@/components/ConversationForkReview').then(({ ConversationForkReview }) => ({ default: ConversationForkReview }))),
]

export const repositoryExtension = hostRightExtension({
  id: 'repository', title: 'Repository',
  titleKey: 'common:rightTool.tool.repository.title',
  shortTitleKey: 'common:rightTool.tool.repository.shortTitle',
  ariaLabelKey: 'common:rightTool.tool.repository.ariaLabel',
  iconComponent: RepositoryIcon, order: 3, instancePolicy: 'single', mountPolicy: 'while-open',
  panelWidth: { min: 340, default: 380, max: 520 },
}, () => import('@/components/RepositoryPanel').then(({ RepositoryPanel }) => ({ default: RepositoryPanel })), 'official.repository')

// weave:workbench-aux-panels — a schedule owns its project independently of the sidebar.
const Automations = lazy(() => import('@/components/automations/AutomationPanel').then(({ AutomationPanel }) => ({ default: AutomationPanel })))
export const AUTOMATIONS_EXTENSION: ExtensionDefinition = {
  id: 'official.automations',
  views: [{
    id: 'panel', title: 'Automations', icon: AutomationIcon,
    location: 'workspace', launcher: 'tool-menu', scope: 'application', instancePolicy: 'single',
    component: () => <Suspense fallback={null}><Automations /></Suspense>,
  }],
}

export function builtinRightViewId(extension: BuiltinRightExtension): `extension:${string}/${string}` {
  return `extension:${extension.definition.id}/panel`
}
