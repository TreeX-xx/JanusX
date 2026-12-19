// weave:workbench-browser
import type { PreviewError, PreviewSource } from '../../shared/ipc/window-preview'

type Target = { app: string; title: string; fullTitle?: string }
type Run = { id: string; muted: boolean; revision: number; timer?: ReturnType<typeof setTimeout> }
type Host = {
  list(): Promise<PreviewSource[] | PreviewError>
  show(owner: string, run: string, source?: PreviewSource, error?: PreviewError): void
  close(owner: string, run: string): void
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object') return value as Record<string, unknown>
}

// The first AX row can include the tab group and app suffix missing from the header.
// Never search page text for candidate windows. Conflicting targets invalidate a previous selection.
function targetOf(content: unknown[]): Target | null | undefined {
  let target: Target | undefined
  for (const block of content) {
    const part = record(block)
    if (part?.type !== 'text' || typeof part.text !== 'string') continue
    const header = part.text.slice(0, 16384).trimStart()
      .replace(/^<app_specific_instructions>[\s\S]*?<\/app_specific_instructions>\s*/, '')
    const match = /^Window: "([^\r\n]{1,200})", App: ([^\r\n]{1,160})\.(?:\r?\n|$)/.exec(header)
    if (!match) continue
    const [, title, app] = match
    if (target && (target.app !== app || target.title !== title)) return null
    target = { app, title }
    const row = header.slice(match[0].length).split('\n', 1)[0]
    const full = /^0 (?:标准窗口|standard window) (.{1,200}?), URL: /i.exec(row)?.[1]
    if (full?.startsWith(title + ' - ') && full.endsWith(' - ' + app)) target.fullTitle = full
  }
  return target
}

function matchWindow(windows: PreviewSource[], target: Target) {
  const matches = windows.filter(w => w.app === target.app &&
    (w.title === target.title || w.title === target.title + ' - ' + target.app || w.title === target.fullTitle))
  return matches.length === 1 ? matches[0] : undefined
}

export class CodexLive {
  private readonly runs = new Map<string, Run>()
  constructor(private readonly host: Host) {}

  observe(terminal: string, turn: string, item: unknown) {
    const call = record(item)
    if (!call || (call.type !== 'mcpToolCall' && call.type !== 'McpToolCall') ||
      call.server !== 'cua_repl' || call.tool !== 'js' || call.status !== 'completed') return
    const result = record(call.result)
    if (!Array.isArray(result?.content) || result.isError) return
    const owner = 'terminal:' + terminal
    const id = 'codex:' + turn
    let run = this.runs.get(owner)
    if (run?.id !== id) {
      this.end(terminal)
      run = { id, muted: false, revision: 0 }
      this.runs.set(owner, run)
    }
    if (run.muted || run.timer) return
    const target = targetOf(result.content)
    // Diffs/screenshots can omit the header. Only invalidate on an explicit new
    // selection or conflicting headers. Never infer a window from JS arguments.
    if (target === undefined && run.revision) {
      const code = record(call.arguments)?.code
      if (typeof code !== 'string' || !/\bcua\.(?:getApp|getTab|createBrowserTab)\s*\(/.test(code)) return
    }
    const revision = ++run.revision
    if (!target) return this.host.show(owner, id)
    void this.host.list().catch(() => 'unavailable' as const).then(list => {
      if (this.runs.get(owner) !== run || run.muted || run.revision !== revision) return
      if (typeof list === 'string') this.host.show(owner, id, undefined, list)
      else this.host.show(owner, id, matchWindow(list, target))
    })
  }

  dismiss(owner: string) {
    const run = this.runs.get(owner)
    if (run) run.muted = true
  }

  reset() {
    for (const run of this.runs.values()) clearTimeout(run.timer)
    this.runs.clear()
  }

  end(terminal: string, grace = false) {
    const owner = 'terminal:' + terminal
    const run = this.runs.get(owner)
    if (!run) return
    if (grace) {
      run.timer ??= setTimeout(() => this.end(terminal), 3000)
      return
    }
    clearTimeout(run.timer)
    this.runs.delete(owner)
    this.host.close(owner, run.id)
  }
}

// Only registered when the native macOS preview host is available.
export let codexLive: CodexLive | undefined
export function registerCodexLive(host: Host) {
  codexLive?.reset()
  codexLive = new CodexLive(host)
}
