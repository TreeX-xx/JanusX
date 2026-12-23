import { diffLines } from 'diff'

type Row = { index: number; value: string; kind: 'add' | 'del' | 'context' | 'gap' }

/** Only unchanged lines may be elided. Group long runs so near-empty files cannot create 65,536 DOM rows. */
export function previewRows(from: string, to: string) {
  const parts = diffLines(from, to, { timeout: 100, maxEditLength: 3000 }) ??
    [{ removed: true, added: false, value: from }, { added: true, removed: false, value: to }]
  let left = 1, right = 1, added = 0, removed = 0
  const rows: Row[] = []
  for (const part of parts) {
    const kind = part.added ? 'add' : part.removed ? 'del' : 'context'
    const lines = part.value.replaceAll('\r\n', '\n').split('\n')
    if (lines.at(-1) === '') lines.pop()
    else if (kind !== 'context') lines[lines.length - 1] += ' ⟵ EOF'
    const index = part.removed ? left : right
    if (!part.added) left += lines.length
    if (!part.removed) right += lines.length
    if (part.added) added += lines.length
    if (part.removed) removed += lines.length
    if (kind === 'context' && lines.length > 10) {
      lines.slice(0, 3).forEach((value, i) => rows.push({ index: index + i, kind, value }))
      rows.push({ index: lines.length - 6, kind: 'gap', value: '' })
      lines.slice(-3).forEach((value, i) => rows.push({ index: index + lines.length - 3 + i, kind, value }))
    } else {
      const size = lines.length > 100 ? 50 : 1
      for (let i = 0; i < lines.length; i += size) {
        const value = lines.slice(i, i + size).map(line =>
          kind === 'context' ? line : line.replace(/[ \t]+$/, spaces => spaces.replaceAll(' ', '·').replaceAll('\t', '→'))).join('\n')
        rows.push({ index: index + i, kind, value })
      }
    }
  }
  return { rows, added, removed }
}
