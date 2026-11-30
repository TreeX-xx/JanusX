import { createReadStream } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { parseJsonLine } from './transcript-kernel'

export function codexTitleIndexPath(store: string): string {
  return join(dirname(store), 'session_index.jsonl')
}

export async function readCodexThreadTitles(indexPath: string): Promise<Map<string, string>> {
  const titles = new Map<string, string>()
  const source = createReadStream(indexPath, { encoding: 'utf8' })
  const lines = createInterface({ input: source, crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      const row = parseJsonLine(line)
      if (typeof row?.id !== 'string' || typeof row.thread_name !== 'string') continue
      const title = row.thread_name.trim()
      if (title) titles.set(row.id, title)
    }
  } finally {
    lines.close()
    source.destroy()
  }
  return titles
}
