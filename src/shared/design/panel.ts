import type { DesignScope } from '../ipc/design'
import { z } from 'zod'
export type DesignPage = 'home' | 'preview' | 'create' | 'import' | 'projectPage'
export type PreviewMode = 'design' | 'interaction'
export interface DesignElement { tag: string; label: string; selector: string }
export interface DesignComment { source: string; target: DesignElement; text: string }
const pageTarget = z.string().min(1).max(8192)
export const pageChange = z.union([
  z.object({ operation: z.enum(['add', 'rename']), target: pageTarget, name: z.string().trim().min(1).max(100) }).strict(),
  z.object({ operation: z.literal('remove'), target: pageTarget }).strict(),
])
export const viewportSize = z.object({
  width: z.number().int().min(240).max(3840), height: z.number().int().min(240).max(3840),
}).strict().refine(size => size.width * size.height <= 8_000_000)
export type DesignViewport = z.infer<typeof viewportSize>
export interface DesignSession {
  comments?: DesignComment[]
  source: string; selection?: DesignElement; page: DesignPage; thumbnail?: string; mode?: PreviewMode
  viewport?: DesignViewport
  recent: string[]
}

export interface DesignPanelContext {
  studio?: boolean
  owner: string
  scope: DesignScope
  terminal: boolean
  active: boolean
  session: DesignSession
  mountedSource: string
  libraryRevision: number
  allowHistory?: boolean
  canEditElement?: boolean
  language: string
  theme: string
  tokens: Record<string, string>
}
export interface DesignRegion { x: number; y: number; width: number; height: number }

/** Only the main window can resolve a terminal's panel. Never return the session thumbnail or history. */
export interface CanvasQuery extends DesignScope {
  terminalId: string
  viewport?: DesignViewport | null
  expectedSource?: string
  standalone?: string
  reload?: boolean
  capture?: boolean
  selection?: boolean
}
export interface CanvasSnapshot {
  source: string
  page: DesignPage
  mode: PreviewMode
  active: boolean
  lease?: string
  ready?: boolean
  error?: string
  selection?: DesignElement
  viewport?: DesignViewport
  region?: DesignRegion
}
