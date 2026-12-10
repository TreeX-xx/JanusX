import automationsIcon from '@/assets/plugins/automations.svg'
import repositoryIcon from '@/assets/plugins/repository.svg'

// Note: .agents/notes/workbench/plugin-contract-v1.md
export const builtinPluginCards = [
  { id: 'janusx.automations', nameKey: 'common:automations.title', locationKey: 'common:navigation.toolbox', icon: automationsIcon },
  { id: 'janusx.repository', nameKey: 'common:rightTool.tool.repository.title', locationKey: 'common:navigation.dock', icon: repositoryIcon },
] as const
