// weave:workbench-skills-mcp
export const LOCAL_INTEGRATION_CLIENTS = ['claude', 'codex', 'agy', 'opencode', 'janus'] as const
export type LocalIntegrationClient = typeof LOCAL_INTEGRATION_CLIENTS[number]
export type LocalIntegrationKind = 'skill' | 'mcp'
export const INTEGRATION_MODES = ['inherit', 'exclude', 'only'] as const
export interface IntegrationRule { mode: typeof INTEGRATION_MODES[number]; ids: string[] }
export interface IntegrationPolicy { skill: IntegrationRule; mcp: IntegrationRule; revision: string }
export interface IntegrationRuleChange { query: LocalIntegrationQuery; kind: LocalIntegrationKind; rule: IntegrationRule; expectedRevision: string }
export function allowsIntegration(rule: IntegrationRule, id: string): boolean {
  return rule.mode === 'inherit' || rule.ids.includes(id) === (rule.mode === 'only')
}
export function integrationRestricted(entry: LocalIntegrationEntry): boolean {
  return entry.state === 'disabled' || entry.state === 'invalid'
}
export function changeIntegrationMode(rule: IntegrationRule, mode: IntegrationRule['mode'], candidates: LocalIntegrationEntry[]): IntegrationRule {
  // An enabled switch always means allowed, even when changing from an exclusion to an inclusion list.
  if (mode === rule.mode) return rule
  if (mode === 'inherit') return { mode, ids: [] }
  return { mode, ids: candidates.filter(entry => !integrationRestricted(entry) && allowsIntegration(rule, entry.id) === (mode === 'only')).map(entry => entry.id) }
}
export type LocalIntegrationScope = 'user' | 'workspace' | 'private' | 'plugin'
export interface LocalIntegrationQuery { client: LocalIntegrationClient; scope: 'user' | 'workspace'; workspaceId?: string }
export interface LocalIntegrationSource {
  id: string; kind: LocalIntegrationKind; scope: LocalIntegrationScope; path: string
  exists: boolean; writable: boolean; revision: string; issue?: string
}
export interface LocalIntegrationEntry {
  id: string; sourceId: string; kind: LocalIntegrationKind; name: string; description: string; path: string
  scope: LocalIntegrationScope; inherited: boolean; writable: boolean
  state: 'discovered' | 'configured' | 'disabled' | 'invalid' | 'duplicate'; issue?: string
  transport?: 'stdio' | 'http' | 'sse'; pluginId?: string
}
export interface LocalIntegrationCatalog {
  policy?: IntegrationPolicy
  entries: LocalIntegrationEntry[]; sources: LocalIntegrationSource[]; scannedAt: string; workspacePath?: string
  limited: boolean
}
export interface LocalIntegrationDocument { entry: LocalIntegrationEntry; content: string; revision: string }
export interface LocalIntegrationSave {
  query: LocalIntegrationQuery; sourceId: string; entryId?: string; name: string; content: string; expectedRevision: string
}
export interface LocalIntegrationProbe {
  state: 'passed' | 'needs-auth' | 'failed' | 'unsupported'; checkedAt: string; durationMs: number; tools?: number; issue?: string
}
export interface LocalIntegrationRemoval {
  token: string; entry: LocalIntegrationEntry; targetPath: string; method: 'trash' | 'config'
  expiresAt: number; fileCount?: number
}
export interface LocalIntegrationRemovalResult {
  method: 'trash' | 'config'; backupId?: string; backupPath?: string
}
export const LOCAL_INTEGRATION_CHANNELS = {
  setRule: 'local-integrations:set-rule',
  scan: 'local-integrations:scan', read: 'local-integrations:read', save: 'local-integrations:save',
  reveal: 'local-integrations:reveal', probe: 'local-integrations:probe',
  prepareRemoval: 'local-integrations:prepare-removal', remove: 'local-integrations:remove', revealBackup: 'local-integrations:reveal-backup',
} as const
export interface LocalIntegrationsAPI {
  setRule(input: IntegrationRuleChange): Promise<IntegrationPolicy>
  scan(query: LocalIntegrationQuery): Promise<LocalIntegrationCatalog>
  read(query: LocalIntegrationQuery, entryId: string): Promise<LocalIntegrationDocument>
  save(input: LocalIntegrationSave): Promise<LocalIntegrationDocument>
  reveal(query: LocalIntegrationQuery, entryId: string): Promise<void>
  probe(query: LocalIntegrationQuery, entryId: string, expectedRevision: string): Promise<LocalIntegrationProbe>
  prepareRemoval(query: LocalIntegrationQuery, entryId: string, expectedRevision: string): Promise<LocalIntegrationRemoval>
  remove(token: string): Promise<LocalIntegrationRemovalResult>
  revealBackup(backupId: string): Promise<void>
}
