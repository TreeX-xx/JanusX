import type { IBuffer, ILinkProvider, Terminal } from '@xterm/xterm'
import { parseRuntimeResource, runtimeResource } from '../../../shared/workspace-runtime'
import { classifyFile } from './file-classification'
import { resolveLocalAssetAbsolutePath } from './local-asset-resolver'

interface OutputPath {
  path: string
  location?: { lineNumber: number; column: number }
}
interface Match extends OutputPath { from: number; to: number }

// Tokenize only the hovered logical row. Never stat files while a PTY streams.
export function terminalPaths(text: string): Match[] {
  const matches: Match[] = []
  // Unquoted absolute paths printed by PowerShell can contain spaces.
  // Stop at the first complete filename, before another drive or a prompt.
  const tokens = /"([^"]+)"|'([^']+)'|\x60([^\x60]+)\x60|[([{]*[a-z]:[\\/][^:"'|<>?*\x60\r\n]*?\.[a-z][\w+-]{0,19}(?::\d+(?::\d+)?)?(?=[)\]},;，。；]|[.:]?(?:\s|$))|[^\s"'|<>\x60]+/giu
  for (const token of text.matchAll(tokens)) {
    const quoted = token[1] ?? token[2] ?? token[3]
    const value = quoted ?? token[0].replace(/^[([{]+/, '').replace(/[)\]},;.:，。；]+$/, '')
    const from = token.index + token[0].indexOf(value)
    const outside = quoted && /^:(\d+)(?::(\d+))?/.exec(text.slice(token.index + token[0].length))
    const suffix = /:(\d+)(?::(\d+))?$/.exec(value)
    const path = suffix ? value.slice(0, suffix.index) : value
    if (!path || /[\u0000-\u001f<>|?*]/.test(path) || /^[\\/]{2}/.test(path)) continue
    const drive = /^[a-z]:[\\/]/i.test(path)
    if ((drive ? path.slice(2) : path).includes(':')) continue
    if (!/(?:\.[a-z][\w+-]{0,19}|(?:^|[\\/])(?:Dockerfile|Makefile|LICENSE|README))$/i.test(path)) continue
    // A standalone filename needs a recognizable suffix. Do not turn host
    // names, email addresses and arbitrary dotted words into file actions.
    if (!/[\\/]/.test(path)) {
      if (/[@=]|^www\./i.test(path)) continue
      const kind = classifyFile(path).semanticKind
      if (kind === 'binary' || (kind === 'document' && !/\.(?:txt|log|pdf)$|^(?:README|LICENSE)$/i.test(path))) continue
    }
    const coordinates = suffix ?? outside
    const location = coordinates ? { lineNumber: Number(coordinates[1]), column: Number(coordinates[2] ?? 1) } : undefined
    if (location && [location.lineNumber, location.column].some(n => !Number.isSafeInteger(n) || n < 1)) continue
    matches.push({ path, from, to: from + value.length, location })
  }
  return matches
}

export function resolveTerminalPath(path: string, cwd: string, workspace: string): string | null {
  const remote = parseRuntimeResource(workspace)
  const directory = parseRuntimeResource(cwd)
  if (remote || directory) {
    if (!remote || !directory || remote.workspaceId !== directory.workspaceId || /^[a-z]:|^\\/i.test(path)) return null
    const target = resolveLocalAssetAbsolutePath(encodePath(path), { documentDir: directory.path })
    const normalized = path.startsWith('/') ? resolveLocalAssetAbsolutePath('file://' + encodePath(path)) : target
    if (!normalized || !normalized.startsWith(remote.path.replace(/\/+$/, '') + '/')) return null
    return runtimeResource(remote.workspaceId, normalized)
  }
  if (/^[a-z]:/i.test(cwd) ? path.startsWith('/') : /^[a-z]:/i.test(path)) return null
  return resolveLocalAssetAbsolutePath(path.startsWith('/') ? 'file://' + encodePath(path) : encodePath(path), { documentDir: cwd })
}

function encodePath(path: string) {
  // PTY output contains literal filesystem names, not URL-encoded links.
  return path.replaceAll('%', '%25').replaceAll('#', '%23')
}

function bufferRow(buffer: IBuffer, row: number) {
  let first = row, last = row
  while (first > 0 && row - first < 16 && buffer.getLine(first)?.isWrapped) first--
  while (last - first < 16 && buffer.getLine(last + 1)?.isWrapped) last++
  if (buffer.getLine(first)?.isWrapped || buffer.getLine(last + 1)?.isWrapped) return
  const cell = buffer.getNullCell()
  const cells: { x: number; y: number; width: number }[] = []
  let text = ''
  for (let y = first; y <= last; y++) {
    const line = buffer.getLine(y)
    if (!line) return
    for (let x = 0; x < line.length; x++) {
      const data = line.getCell(x, cell)
      if (!data || !data.getWidth()) continue
      const chars = data.getChars() || ' '
      // UTF-16 offsets and terminal columns differ for emoji, combining
      // marks and double-width CJK glyphs.
      const point = { x: x + 1, y: y + 1, width: data.getWidth() }
      for (let i = 0; i < chars.length; i++) cells.push(point)
      text += chars
      if (text.length > 8192) return
    }
  }
  return { text, cells }
}

export function terminalFileLinks(term: Terminal, open: (match: OutputPath) => void, prepare?: (path: string) => void): ILinkProvider {
  return {
    provideLinks(line, callback) {
      const row = bufferRow(term.buffer.active, line - 1)
      if (!row) return callback(undefined)
      const links = terminalPaths(row.text).map(({ from, to, path, location }) => {
        const start = row.cells[from], end = row.cells[to - 1]
        return {
          text: row.text.slice(from, to),
          range: { start: { x: start.x, y: start.y }, end: { x: end.x + end.width - 1, y: end.y } },
          hover() {
            if (!term.hasSelection() && term.modes.mouseTrackingMode === 'none') prepare?.(path)
          },
          activate(event: MouseEvent) {
            if (event.button !== 0 || event.shiftKey || event.altKey || term.hasSelection()) return
            if (term.modes.mouseTrackingMode !== 'none' && !event.ctrlKey && !event.metaKey) return
            open({ path, location })
          },
        }
      })
      callback(links.length ? links : undefined)
    },
  }
}
