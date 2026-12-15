// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import type { WebFrameMain } from 'electron'
import { z } from 'zod'
import { readFile, realpath, stat } from 'node:fs/promises'
import { inside } from './files'
import { isAbsolute, join, relative, sep } from 'node:path'
import { designAsset } from './plugin'
import { DesignCommandError, type Operation } from './commands'
import type { DesignElement } from '../../shared/design/panel'

const installed = new WeakMap<WebFrameMain, Buffer>()

/** The signed plugin supplies fixed operations. Neither selectors nor executable code come from the client. */
export async function operate(frame: WebFrameMain, command: Operation, root: string, selection?: DesignElement) {
  const script = designAsset('runtime/agent.mjs', false)
  if (!script) throw new DesignCommandError('Update the Design plugin to enable canvas operations.')
  const invoke = '(' + JSON.stringify(command) + ',' + JSON.stringify(selection ?? null) + ')'
  // Reuse the interpreter only inside this document. A navigation drops both it and its element refs.
  const cached = installed.get(frame) === script && (frame.parent !== null || command.action !== 'apply')
  let raw = cached ? await frame.executeJavaScript('window.__janusDesignAgent?.' + invoke) : undefined
  if (raw == null) {
    const install = 'window.__janusDesignAgent = (' + script.toString().replace('export function designAgent', 'function designAgent') + ')()'
    raw = await frame.executeJavaScript('(' + install + ')' + invoke)
    installed.set(frame, script)
  }
  const result = z.record(z.unknown()).parse(raw)
  if (JSON.stringify(result).length > 512 * 1024) throw new DesignCommandError('Invalid preview reply.')
  if (result.failure) throw new DesignCommandError(result.failure === 'stale' ? 'Select an element or run snapshot again.'
    : result.failure === 'blocked' ? 'Element is disabled, covered or incompatible with this action.' : 'Unsupported by this preview.')
  if (command.action === 'locate') {
    const local = (file: unknown) => {
      if (typeof file !== 'string' || !file) return
      const rel = isAbsolute(file) ? relative(root, file) : file
      if (isAbsolute(rel) || rel.split(/[\\/]/).some(part => part.startsWith('.') || part === 'node_modules')) return
      return rel.split(sep).join('/')
    }
    const location = z.object({ file: z.string(), line: z.number().optional() }).optional().parse(result.location)
    const file = local(location?.file)
    let line
    // JSX development locations may point at transformed output. Only report a
    // line when the element's literal attribute occurs once in the original.
    if (file && /\.(?:jsx|tsx|vue)$/i.test(file)) {
      const path = join(root, file)
      if (inside(root, path) && await realpath(path).catch(() => '') === path && (await stat(path)).size < 2_000_000) {
        const lines = (await readFile(path, 'utf8')).split('\n')
        const hints = [result.aria, ...(Array.isArray(result.classes) ? result.classes : [])]
        for (const hint of hints.slice(0, 8)) {
          if (typeof hint !== 'string' || !hint || /['"\n]/.test(hint)) continue
          const found = lines.map((s, i) => (s.includes('"' + hint + '"') || s.includes("'" + hint + "'")) ? i + 1 : 0).filter(Boolean)
          if (found.length === 1) { line = found[0]; break }
        }
      }
    }
    return { components: result.components, classes: result.classes, location: file ? { file, line, generatedLine: location?.line } : null,
      styles: Array.isArray(result.styles) ? result.styles.map(local).filter(Boolean) : [] }
  }
  return result
}
