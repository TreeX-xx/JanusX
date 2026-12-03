import type { DesignScope } from '../ipc/design'
export type DesignPage = 'home' | 'preview' | 'create' | 'import' | 'projectPage'
export type PreviewMode = 'design' | 'interaction'
export interface DesignElement { tag: string; label: string; selector: string }
export interface DesignSession {
  source: string; selection?: DesignElement; page: DesignPage; thumbnail?: string; mode?: PreviewMode
  recent: string[]
}

export interface DesignPanelContext {
  owner: string
  scope: DesignScope
  terminal: boolean
  active: boolean
  session: DesignSession
  mountedSource: string
  libraryRevision: number
  language: string
  theme: string
  tokens: Record<string, string>
}
export interface DesignRegion { x: number; y: number; width: number; height: number }
