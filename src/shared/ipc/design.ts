// weave:plugins-design-design-preview
import type { DesignPageService } from '../design/targets'
import type { CanvasQuery, CanvasSnapshot } from '../design/panel'
import type { FigmaCapabilityContext } from '../codex-figma'

export const DESIGN_CHANNELS = {
  studio: 'design:studio',
  services: 'design:services', location: 'design:location', inspect: 'design:inspect', changed: 'design:changed',
  independentList: 'design:independent-list', independentParent: 'design:independent-parent', independentCreate: 'design:independent-create',
  independentFolder: 'design:independent-folder', independentFile: 'design:independent-file',
  sources: 'design:sources', pick: 'design:pick', create: 'design:create', list: 'design:list', save: 'design:save',
  open: 'design:open', close: 'design:close', reveal: 'design:reveal', requested: 'design:requested',
  pages: 'design:pages', libraryChanged: 'design:library-changed',
  canvas: 'design:canvas', revisions: 'design:revisions',
  thumbnail: 'design:thumbnail', stopped: 'design:stopped', relink: 'design:relink', remove: 'design:remove',
  figmaContext: 'design:figma-context',
  workerPreview: 'design:worker-preview',
} as const

export interface DesignScope { workspaceId: string; worktree: string }
export interface DesignRequest extends DesignScope { terminalId: string; source: string | null }
export interface WorkerPreviewEvent extends DesignScope {
  workId: string
  executionId: string
  conversationId: string
  passive?: boolean
  requestId: string
  title: string
  branch: string
  source: string
}
export type DesignPageLink = { source: string; name: string }
export interface DesignEntry extends DesignPageLink { updated: string; folder?: string; pages?: DesignPageLink[] }
export type PageChange = { operation: 'add' | 'rename'; target: string; name: string } | { operation: 'remove'; target: string }
/** The user's saved components, scoped to a single worktree. */
export interface DesignLibraryAPI {
  relink(scope: DesignScope, source: string): Promise<DesignEntry | null>
  remove(scope: DesignScope, source: string): Promise<void>
  list(scope: DesignScope): Promise<DesignEntry[]>
  save(scope: DesignScope, source: string, name: string): Promise<DesignEntry>
}
export interface DesignRevisions {
  viewport?: {width:number; height:number}
  visual?: { images: string[]; changedRatio?: number }
  restorable: boolean
  versions: Array<{ id: string; turn?: string; name: string; created: string; count: number; thumbnail?: string }>
  boards: string[]
}
export type RevisionAction = { save: string; thumbnail?: string } | { restore: string; expected: string } | { board: string }
  | { preview: string[]; viewport?: { width: number; height: number }; theme?: 'dark' | 'light'; locale?: 'zh-CN' | 'en' }
export interface DesignAPI extends DesignLibraryAPI {
  studio(scope: DesignScope, action: import('../design/studio').StudioAction): Promise<unknown>
  pages(scope: DesignScope, source: string, change: PageChange): Promise<DesignEntry>
  figmaContext(workspaceId: string, worktree: string | undefined, text: string, read: boolean): Promise<FigmaCapabilityContext>
  independentList(): Promise<DesignEntry[]>
  independentParent(choose: boolean): Promise<string | null>
  independentCreate(name: string, parent: string): Promise<DesignEntry>
  independentFolder(original?: string): Promise<DesignEntry | null>
  independentFile(source: string): Promise<string>
  services(scope: DesignScope): Promise<DesignPageService[]>
  location(lease: string): Promise<string | null>
  inspect(lease: string): Promise<void>
  onChanged(callback: (lease: string) => void): () => void
  onStopped(callback: (lease: string) => void): () => void
  thumbnail(owner: string, lease?: string, region?: import('../design/panel').DesignRegion): Promise<string | null>
  onRequested(callback: (request: DesignRequest) => void): () => void
  onLibraryChanged(callback: (scope: DesignScope) => void): () => void
  revisions(scope: DesignScope, source: string, lease: string, action?: RevisionAction): Promise<DesignRevisions>
  onCanvasQuery(callback: (query: CanvasQuery) => Promise<CanvasSnapshot | null>): () => void
  onWorkerPreview(callback: (preview: WorkerPreviewEvent) => void): () => void
  sources(scope: DesignScope): Promise<string[]>
  pick(scope: DesignScope): Promise<string | null>
  create(scope: DesignScope, name: string): Promise<string | null>
  open(scope: DesignScope, source: string, lease: string, terminalId?: string): Promise<string>
  close(lease: string): Promise<void>
  reveal(scope: DesignScope, source: string): Promise<void>
}
