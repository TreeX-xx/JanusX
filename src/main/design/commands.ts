// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { z } from 'zod'
import { pageChange, viewportSize } from '../../shared/design/panel'

const source = z.string().min(1).max(8192)
const png = z.string().max(1024).regex(/\.png$/i)

const name = z.string().trim().min(1).max(100)
const revision = z.string().uuid()
const ref = z.string().regex(/^[a-f0-9]{12}-\d{1,4}$/)
const file = z.string().min(1).max(1024)
const props = z.record(z.string().regex(/^(?!(?:constructor|prototype|__proto__|dangerouslySetInnerHTML|ref|key)$)[a-zA-Z][\w-]{0,79}$/),
  z.union([z.string().max(2048), z.number().finite(), z.boolean(), z.null()]))
export const boardSettings = z.object({
  viewport: viewportSize.optional(), theme: z.enum(['light', 'dark']).optional(),
  locale: z.enum(['zh-CN', 'en']).optional(), props: props.optional(), variant: name.optional(),
}).strict()
export type BoardSettings = z.infer<typeof boardSettings>
const archive = [
  z.object({ action: z.literal('pages'), source, change: pageChange.optional() }).strict(),
  z.object({ action: z.literal('create'), output: file.regex(/\.tsx$/i), name }).strict(),
  z.object({ action: z.literal('relink'), source, replacement: source }).strict(),
  z.object({ action: z.literal('archive'), source }).strict(),
  z.object({ action: z.literal('independent'), operation: z.literal('list').or(z.literal('create')), name: name.optional() }).strict(),
  z.object({ action: z.enum(['history', 'assets']), source }).strict(),
  z.object({ action: z.literal('import'), source, asset: file }).strict(),
  z.object({ action: z.literal('checkpoint'), source, name: name.optional() }).strict(),
  z.object({ action: z.literal('restore'), source, revision, expected: revision }).strict(),
  z.object({ action: z.literal('visual'), source, revisions: z.array(revision).min(1).max(2), output: file, viewport: viewportSize.optional() }).strict(),
  z.object({ action: z.literal('diff'), source, from: revision, to: revision }).strict(),
  z.object({ action: z.enum(['fork', 'bundle']), source, output: file, revision: revision.optional() }).strict(),
  z.object({ action: z.literal('boards'), source, name: name.optional(), settings: boardSettings.optional(), remove: z.literal(true).optional() }).strict(),
  z.object({ action: z.literal('batch'), source, output: file, sizes: z.array(viewportSize).min(1).max(8).optional(), full: z.boolean().optional() }).strict(),
] as const
export type LibraryCommand = z.infer<typeof archive[number]>
export const libraryCommand = z.discriminatedUnion('action', archive)
const operations = [
  z.object({ action: z.enum(['snapshot', 'tokens', 'variants', 'reload']) }).strict(),
  z.object({ action: z.enum(['locate', 'measure', 'styles', 'ancestors']), ref: ref.optional(), other: ref.optional() }).strict(),
  z.object({ action: z.enum(['click', 'hover']), ref }).strict(),
  z.object({ action: z.literal('fill'), ref, value: z.string().max(4096) }).strict(),
  z.object({ action: z.literal('press'), ref, key: z.enum(['Enter', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']) }).strict(),
  z.object({ action: z.literal('scroll'), ref: ref.optional(), dy: z.number().int().min(-100000).max(100000) }).strict(),
  z.object({ action: z.literal('wait'), text: z.string().min(1).max(200) }).strict(),
  z.object({ action: z.literal('audit'), check: z.enum(['all', 'layout', 'spacing', 'contrast', 'interaction', 'resources', 'console', 'responsive']) }).strict(),
  z.object({ action: z.literal('apply'), settings: boardSettings, source: source.optional() }).strict(),
] as const
export type Operation = z.infer<typeof operations[number]>

export const designCommand = z.discriminatedUnion('action', [
  ...archive, ...operations,
  z.object({ action: z.literal('capabilities') }).strict(),
  z.object({ action: z.literal('open'), source: source.nullable() }).strict(),
  z.object({ action: z.literal('save'), source, name: z.string().trim().min(1).max(160) }).strict(),
  z.object({ action: z.literal('list') }).strict(),
  z.object({ action: z.literal('sources') }).strict(),
  z.object({ action: z.literal('services') }).strict(),
  z.object({ action: z.literal('current') }).strict(),
  z.object({ action: z.literal('status') }).strict(),
  z.object({ action: z.literal('selection') }).strict(),
  z.object({ action: z.literal('viewport'), viewport: viewportSize.nullable() }).strict(),
  z.object({ action: z.literal('screenshot'), output: png }).strict(),
  z.object({ action: z.literal('export'), output: z.string().max(1024).regex(/\.(png|pdf|html)$/i) }).strict(),
  z.object({ action: z.literal('compare'), baseline: png, output: png.optional() }).strict(),
])
export type DesignCommand = z.infer<typeof designCommand>
export function isLibraryCommand(command: DesignCommand): command is LibraryCommand {
  return libraryCommand.optionsMap.has(command.action)
}
export type CanvasCommand = Exclude<DesignCommand, LibraryCommand | { action: 'capabilities' | 'open' | 'save' | 'list' | 'sources' | 'services' }>
export type ArtifactCommand = Extract<CanvasCommand, { action: 'screenshot' | 'compare' | 'export' }>

// Only explicitly authored, path-free diagnostics may cross the terminal bridge.
export class DesignCommandError extends Error { }
