import { fromMarkdown } from 'mdast-util-from-markdown'

// Note: .agents/notes/workbench/long-session-performance.md
const MIN_BLOCK = 384

/** Cache only the current revision. A blank line and a subsequent, complete
 * top-level paragraph or ATX heading prove that earlier blocks have ended.
 * The parser rules out apparent boundaries inside fences, lists, quotes and HTML. */
export function createStreamingMarkdown() {
  let previous = ''
  let blocks: string[] = []
  let offset = 0
  let nextScan = MIN_BLOCK

  return (source: string, streaming: boolean): readonly string[] => {
    if (!source.startsWith(previous) || !streaming && !blocks.length) {
      blocks = []
      offset = 0
      nextScan = MIN_BLOCK
    }
    previous = source
    // Definitions can change a link in any earlier block. Citation directives
    // use document-wide source offsets and may themselves still be incomplete.
    if (/\]\s*:|:codex|\uE200/.test(source) || !streaming && !blocks.length) {
      blocks = []
      offset = 0
      nextScan = MIN_BLOCK
      return [source]
    }
    if (source.length >= nextScan) {
      const tail = source.slice(offset)
      const lastBreak = tail.lastIndexOf('\n')
      if (/\n[ \t]*\r?\n/.test(tail) && lastBreak >= MIN_BLOCK) {
        const complete = tail.slice(0, lastBreak + 1)
        let start = 0
        for (const node of fromMarkdown(complete).children) {
          const pos = node.position?.start
          const at = pos?.offset
          if (at === undefined || pos?.column !== 1 || at - start < MIN_BLOCK) continue
          if (node.type !== 'paragraph' && !(node.type === 'heading' && tail[at] === '#')) continue
          const previousLine = tail.lastIndexOf('\n', at - 2)
          if (tail[at - 1] !== '\n' || previousLine < 0 || !/^[ \t\r]*$/.test(tail.slice(previousLine + 1, at - 1))) continue
          blocks.push(tail.slice(start, at))
          start = at
        }
        offset += start
      }
      nextScan = source.length + Math.max(MIN_BLOCK, Math.floor((source.length - offset) / 2))
    }
    return [...blocks, source.slice(offset)]
  }
}
