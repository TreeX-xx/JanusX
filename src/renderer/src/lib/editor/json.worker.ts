import { jsonErrors, jsonFormatEdits, type JsonToken } from './json'
import type { BatchOptions } from './edit-batch'

type JsonJob = {
  source: string
  comments: boolean
  visible?: readonly { from: number; to: number }[]
} | {
  source: string
  format: { range?: { offset: number; length: number }; options: BatchOptions }
}

// For exceptionally long lines a single string token can take hundreds of
// milliseconds to parse. Reuse this scan to color just the visible ranges.
self.onmessage = ({ data }: MessageEvent<JsonJob>) => {
  if ('format' in data) {
    self.postMessage(jsonFormatEdits(data.source, data.format.range, data.format.options))
    return
  }
  const { source, comments, visible } = data
  const tokens: JsonToken[] = []
  let index = 0
  const errors = jsonErrors(source, comments, visible && ((from, length, style) => {
    if (tokens.length >= 8192) return
    while (visible[index] && visible[index].to <= from) index++
    if (visible[index]?.from < from + length) tokens.push({ from, to: from + length, style })
  }))
  self.postMessage({ errors, tokens })
}
