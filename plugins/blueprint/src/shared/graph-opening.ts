import type { MarkdownView, ParsedNote } from '@janus-agent/harness-core'
import type { Blueprint } from './janus/types'

export type NoteSource = { note: ParsedNote; raw: string; relPath: string; sha256: string; matchesSnapshot: boolean; view: MarkdownView }
export interface BlueprintHome { blueprint: Blueprint; sources: Record<string, NoteSource> }
export type GraphPacket = { data: string } | { id: string; parts: number }
