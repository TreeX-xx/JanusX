// rail plus singleton tools with shared icon taxonomy — see weave:workbench-sidebar
import type { RightToolDefinition, RightToolId } from './types'
import type { ExperimentalFeatures } from '../../../shared/ipc/experimental'
import { extensionRegistry } from '@/extensions/registry'
import { BUILTIN_RIGHT_EXTENSIONS, builtinRightViewId, repositoryExtension } from '@/extensions/builtins'
import type { TypedI18nKey } from '@/i18n/types'

const toolLayouts = [...BUILTIN_RIGHT_EXTENSIONS, repositoryExtension]

// Compatibility catalog also retains widths while a built-in is disabled.
export const RIGHT_TOOL_REGISTRY: readonly RightToolDefinition[] = [
  ...toolLayouts.map(({ tool }) => tool),
].sort((a, b) => a.order - b.order)
export const RIGHT_TOOL_IDS: readonly RightToolId[] = RIGHT_TOOL_REGISTRY.map(({ id }) => id)

export function canonicalRightToolId(id: unknown): unknown {
  if (id === 'extension:janusx.repository/panel') return 'repository'
  if (id === 'persona' || id === 'review' || id === 'assist') return 'extension:official.personal-profile/memories'
  return toolLayouts.find((extension) => builtinRightViewId(extension) === id)?.tool.id ?? id
}

export function getRightToolView(toolId: RightToolId) {
  const builtin = toolLayouts.find(({ tool }) => tool.id === toolId)
  return extensionRegistry.getView(builtin ? builtinRightViewId(builtin) : toolId)
}

export function isRightToolEnabled(toolId: RightToolId, features: Pick<ExperimentalFeatures, 'knowledge' | 'persona'>): boolean {
  const id = canonicalRightToolId(toolId)
  const tool = getRightToolDefinitions().find((item) => item.id === id)
  return Boolean(tool && (!tool.feature || features[tool.feature]))
}

export function isRightToolId(value: unknown): value is RightToolId {
  return typeof value === 'string' && getRightToolDefinitions().some(({ id }) => id === value)
}

export function getRightToolDefinitions(): readonly RightToolDefinition[] {
  return extensionRegistry.getSnapshot()
    .filter(view => view.location === 'right' || BUILTIN_RIGHT_EXTENSIONS.some(item => builtinRightViewId(item) === view.id))
    .map((view): RightToolDefinition => {
      const builtin = toolLayouts.find((extension) => builtinRightViewId(extension) === view.id)
      return builtin ? { ...builtin.tool, iconComponent: view.icon ?? builtin.tool.iconComponent } : {
        id: view.id, title: view.title, iconComponent: view.icon, order: view.order ?? 100,
        instancePolicy: 'single', mountPolicy: 'while-open',
      }
    }).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export function rightToolLabel(
  tool: RightToolDefinition,
  translate: (key: TypedI18nKey) => string,
  kind: 'title' | 'shortTitle' | 'ariaLabel' = 'title',
): string {
  const key = kind === 'shortTitle' ? tool.shortTitleKey ?? tool.titleKey : kind === 'ariaLabel' ? tool.ariaLabelKey : tool.titleKey
  return key ? translate(key) : tool.title ?? tool.id
}
