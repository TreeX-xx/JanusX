// weave:plugins-design-design-preview
import { z } from 'zod'

const path = z.string().min(1).max(8192)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const photoKey = z.union([hash, z.literal('alpine')])
const media = z
  .string()
  .max(14_000_000)
  .regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/)
const format = z.enum(['png', 'jpeg', 'webp'])
const origin = z
  .object({
    session: z.string().max(256),
    terminal: z.string().max(160),
    thread: z.string().max(256),
    prompt: z.string().max(8000),
    engine: z.string().max(64),
    created: z.number().finite().nonnegative(),
  })
  .strict()
export const photoRecord = z
  .object({
    id: photoKey,
    name: z.string().min(1).max(256),
    created: z.number(),
    format,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    src: media,
    origin: origin.optional(),
    favorite: z.boolean(),
    asset: z.boolean(),
    designs: z.array(path),
  })
  .strict()
export type PhotoRecord = z.infer<typeof photoRecord>
export const parts = ['heading', 'subtitle', 'action', 'brand', 'label', 'category', 'detail', 'fact0', 'fact1', 'fact2'] as const
export type TextPart = (typeof parts)[number]
export const canvasData = z
  .object({
    layout: z.enum(['sheet', 'hero']),
    image: photoKey.nullable(),
    format: format.nullable(),
    text: z.object(Object.fromEntries(parts.map((k) => [k, z.string().max(500)])) as Record<TextPart, z.ZodString>).strict(),
  })
  .strict()
export type CanvasData = z.infer<typeof canvasData>
export interface CanvasState {
  data: CanvasData
  revision: string
}
const lease = z.string().uuid()
const id = photoKey
export const studioAction = z.discriminatedUnion('type', [
  z.object({ type: z.literal('list') }).strict(),
  z.object({ type: z.literal('photo'), id }).strict(),
  z.object({ type: z.literal('reference'), id }).strict(),
  z
    .object({
      type: z.literal('import'),
      name: z.string().trim().min(1).max(256),
      data: media,
      origin: origin.optional(),
      preview: z
        .object({ width: z.number().int().positive(), height: z.number().int().positive(), src: media })
        .strict()
        .optional(),
    })
    .strict(),
  z.object({ type: z.literal('favorite'), id, value: z.boolean() }).strict(),
  z.object({ type: z.literal('link'), id, source: path }).strict(),
  z
    .object({
      type: z.literal('create'),
      name: z.string().trim().min(1).max(100),
      kind: z.enum(['blank', 'image', 'page']),
      image: id.optional(),
      parent: path.optional(),
      folder: path.optional(),
    })
    .strict(),
  z.object({ type: z.literal('read'), lease }).strict(),
  z
    .object({
      type: z.literal('edit'),
      lease,
      revision: hash,
      change: z.union([
        z.object({ field: z.enum(parts), value: z.string().max(500) }).strict(),
        z.object({ field: z.literal('photo'), value: id.nullable() }).strict(),
      ]),
    })
    .strict(),
])
export type StudioAction = z.infer<typeof studioAction>
export type CreateCanvas = Extract<StudioAction, { type: 'create' }>
export type CanvasChange = Extract<StudioAction, { type: 'edit' }>['change']
export const composeRequest = z
  .object({
    text: z.string().trim().min(1).max(8000),
    reference: id.optional(),
    count: z.number().int().min(1).max(4),
    ratio: z
      .string()
      .max(15)
      .regex(/^(?:自动|原始比例|Auto|Original|\d{1,2}:\d{1,2})$/),
  })
  .strict()
export type ComposeRequest = z.infer<typeof composeRequest>
