// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { z } from 'zod'
import { viewportSize } from '../../shared/design/panel'

const source = z.string().min(1).max(8192)
const png = z.string().max(1024).regex(/\.png$/i)

export const designCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), source: source.nullable() }).strict(),
  z.object({ action: z.literal('save'), source, name: z.string().trim().min(1).max(160) }).strict(),
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('sources') }).strict(),
  z.object({ action: z.literal('services') }).strict(),
  z.object({ action: z.enum(['current', 'status', 'selection']) }).strict(),
  z.object({ action: z.literal('viewport'), viewport: viewportSize.nullable() }).strict(),
  z.object({ action: z.literal('screenshot'), output: png }).strict(),
  z.object({ action: z.literal('export'), output: z.string().max(1024).regex(/\.(png|pdf)$/i) }).strict(),
  z.object({ action: z.literal('compare'), baseline: png, output: png.optional() }).strict(),
])
export type DesignCommand = z.infer<typeof designCommand>
export type CanvasCommand = Exclude<DesignCommand, { action: 'open' | 'save' | 'list' | 'sources' | 'services' }>
export type ArtifactCommand = Extract<CanvasCommand, { action: 'screenshot' | 'compare' | 'export' }>

// Only explicitly authored, path-free diagnostics may cross the terminal bridge.
export class DesignCommandError extends Error {}
