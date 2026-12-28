// weave:workbench-navigation
import type { Terminal } from '@/types'
import type { AgentSessionSummary } from '../../../shared/ipc/session'
import { sameRuntimePath } from '../../../shared/runtime/path-identity'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'

const generic = /^(?:继续|好的?|开始|你好|分析一个问题|帮我看一下|请帮忙|continue|ok|hello|new (?:chat|session))[.!。！…]*$/i
const nonProse = /^(?:# AGENTS\.md instructions\b|<[^>]*>|~~~|```|\$ |\/\w|https?:\/\/|[{[]|(?:error|exception|traceback|warn|info|debug)\b|at \S+ \(|\d{4}-\d\d-\d\d[T ]|(?:import|const|let|var|function|class|def)\s)/i

/** A temporary label from the first submission only. Never rewrite the stored title. */
export function promptLabel(prompt: string): string | undefined {
  const text = prompt.trim()
  if (!text || nonProse.test(text)) return
  for (const clause of text.split(/[\r\n，,。！？!?；;：:]/)) {
    const phrase = clause.trim().replace(/^请(?:你)?(?=\s|帮|看|分析|检查|优化|修复)/, '')
      .replace(/^\s*(?:帮我|帮忙)?\s*(?:看一下|看看)?\s*/, '')
      .replace(/^please\s+(?:help me\s+)?/i, '').replace(/\s+/g, ' ').trim()
    if (!phrase || generic.test(phrase)) continue
    if (nonProse.test(phrase) || !/\p{L}/u.test(phrase)) return
    const limit = /\p{Script=Han}/u.test(phrase) ? 12 : 32
    const chars = Array.from(phrase)
    return chars.length > limit ? chars.slice(0, limit).join('').trimEnd() + '…' : phrase
  }
}

export function sidebarSessionLabel(terminal: Pick<Terminal, 'name' | 'preset'>, engine: string,
  session?: Pick<AgentSessionSummary, 'title' | 'firstPrompt'>): string {
  const { name, label } = getTerminalPresetMeta(terminal.preset)
  const defaults = [name, label, engine, terminal.preset, terminal.preset + ' terminal'].map(value => value.toLowerCase())
  const custom = terminal.name?.trim()
  if (custom && !defaults.includes(custom.toLowerCase())) return custom
  const title = session?.title?.trim()
  if (title && !defaults.includes(title.toLowerCase()) && !generic.test(title)) return title
  return (terminal.preset !== 'shell' && promptLabel(session?.firstPrompt ?? '')) || engine
}

/** Apply the sidebar's manual order to live rows only. New sessions follow in opening order. */
export function orderedSidebarSessions(terminals: Terminal[], order?: string[]): Terminal[] {
  if (!order) return terminals
  const remaining = new Map(terminals.map(terminal => [terminal.id, terminal]))
  const rows: Terminal[] = []
  for (const id of order) {
    const terminal = remaining.get(id)
    if (terminal) rows.push(terminal)
    remaining.delete(id)
  }
  return rows.concat([...remaining.values()])
}

// weave:workbench-conversation-fork
export type ForkGuide = 'space' | 'line' | 'join' | 'end'
type SidebarSession = Pick<AgentSessionSummary, 'id' | 'forkNodeId' | 'providerSessionId' | 'cwd' | 'fork'>

/** Connect only contiguous families in the user's order. Beyond two indents,
 *  or when the parent is elsewhere, the row names its source instead. */
export function sidebarForkGuides(rows: readonly (SidebarSession | undefined)[]): ForkGuide[][] {
  const guides = rows.map((): ForkGuide[] => [])
  const path: number[] = []
  rows.forEach((row, i) => {
    const link = row?.fork
    while (path.length) {
      const parent = rows[path[path.length - 1]]
      if (parent && link && !link.checkout && link.parentId === (parent.forkNodeId ?? parent.id) &&
        link.parentThreadId === parent.providerSessionId && sameRuntimePath(link.parentCwd, parent.cwd)) break
      path.pop()
    }
    if (path.length > 2) path.length = 0
    if (path.length) {
      const column = path.length - 1
      guides[i] = [...Array<ForkGuide>(column).fill('space'), 'end']
      // A later sibling extends the line through the previous sibling's children.
      for (let j = i - 1; j > path[column]; j--) {
        if (guides[j][column] === 'end') {
          guides[j][column] = 'join'
          break
        }
        guides[j][column] = 'line'
      }
    }
    path.push(i)
  })
  return guides
}
