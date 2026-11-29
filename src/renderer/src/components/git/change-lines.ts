export interface ChangeLine {
  kind: 'context' | 'add' | 'del' | 'hunk' | 'info'
  text: string
  oldLine?: number
  newLine?: number
}

export function readPatch(content: string): { lines: ChangeLine[]; binary: boolean } {
  const lines: ChangeLine[] = []
  let oldLine = 0
  let newLine = 0
  let hunk: 'unified' | 'combined' | null = null
  // A trailing newline terminates the last patch record; it is not a context row.
  for (const text of content.replace(/\n$/, '').split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      hunk = 'unified'
      lines.push({ kind: 'hunk', text })
    } else if (text.startsWith('@@@')) {
      hunk = 'combined'
      lines.push({ kind: 'hunk', text })
    } else if (!hunk) {
      if (text.startsWith('Binary files ') || text === 'GIT binary patch') return { lines: [], binary: true }
    } else if (hunk === 'combined') {
      lines.push({ kind: 'info', text })
    } else if (text.startsWith('+')) {
      lines.push({ kind: 'add', text, oldLine, newLine: newLine++ })
    } else if (text.startsWith('-')) {
      lines.push({ kind: 'del', text, oldLine: oldLine++, newLine })
    } else if (text.startsWith(' ')) {
      lines.push({ kind: 'context', text, oldLine: oldLine++, newLine: newLine++ })
    } else {
      lines.push({ kind: 'info', text })
    }
  }
  return { lines, binary: false }
}

export function sourceLines(content: string): ChangeLine[] {
  if (!content) return []
  return content.replace(/\n$/, '').split('\n').map((text, index) => ({ kind: 'context', text, newLine: index + 1 }))
}
