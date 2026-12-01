// Note: .agents/notes/workbench/requirements/design-plugin-live-preview.md
export const DESIGN_CHANNELS = {
  pick: 'design:pick', list: 'design:list', save: 'design:save',
  open: 'design:open', close: 'design:close', reveal: 'design:reveal',
} as const

export interface DesignScope { workspaceId: string; worktree: string }
export interface DesignEntry { source: string; name: string; updated: string }
export interface DesignAPI {
  pick(scope: DesignScope): Promise<string | null>
  list(scope: DesignScope): Promise<DesignEntry[]>
  save(scope: DesignScope, source: string, name: string): Promise<DesignEntry>
  open(scope: DesignScope, source: string, lease: string): Promise<string>
  close(lease: string): Promise<void>
  reveal(scope: DesignScope, source: string): Promise<void>
}
