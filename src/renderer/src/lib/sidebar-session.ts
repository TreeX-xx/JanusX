// Note: .agents/notes/workbench/terminal-sidebar-states.md
import type { Terminal } from '@/types'
import type { AgentSessionSummary } from '../../../shared/ipc/session'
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

export interface SessionNumber { scope: string; number: number }

/** Retain slots by terminal id, including when a sibling closes or changes status. */
export function numberSessions(scope: string, terminals: Terminal[], previous: ReadonlyMap<string, SessionNumber>,
  result: Map<string, SessionNumber>) {
  let next = 1
  for (const terminal of terminals) {
    const prior = previous.get(terminal.id)
    if (prior?.scope === scope) {
      result.set(terminal.id, prior)
      next = Math.max(next, prior.number + 1)
    }
  }
  for (const terminal of terminals) {
    if (!result.has(terminal.id)) result.set(terminal.id, { scope, number: next++ })
  }
}
