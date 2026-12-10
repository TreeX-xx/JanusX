// Note: .agents/notes/workbench/plugin-contract-v1.md
import type { AutomationDraft } from './automations'

export const OPTIONAL_TOOLS = ['official.automations', 'official.repository'] as const
export type OptionalTool = typeof OPTIONAL_TOOLS[number]
export const AUTOMATIONS_VIEW = 'extension:official.automations/panel'
export const REPOSITORY_VIEW = 'extension:official.repository/panel'
export function isOptionalTool(id: unknown): id is OptionalTool {
  return id === 'official.automations' || id === 'official.repository'
}
export function toolCapability(id: OptionalTool) { return 'workbench.' + id.slice(9) + '.v1' }
export function toolPermission(id: OptionalTool) { return 'tools.' + id.slice(9) }
export interface PanelProject { id: string; name: string; path: string; branch: string; base: string }
export interface ToolPanelContext {
  projects: PanelProject[]; activeProjectId: string | null; active: boolean
  locale: string; theme: string; tokens: Record<string, string>
  automation?: { draft: AutomationDraft | null; sequence: number; focus: { definitionId: string; id: string } | null; linked: boolean; superAgent: boolean }
  authorizationRevision?: number
}
