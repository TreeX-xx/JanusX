import type { MarkdownView } from '@janus-agent/harness-core'

import type { NoteSource } from '../shared/graph-opening'
export type { NoteSource } from '../shared/graph-opening'
export type NoteBodySource = { uri: string; body: string; view: MarkdownView }
export function noteBody(source: NoteSource, uri: string): NoteBodySource {
  return { uri, body: source.note.body, view: source.view }
}
