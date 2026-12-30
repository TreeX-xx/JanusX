import { AsyncLocalStorage } from 'node:async_hooks'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { writeRecordAtomic } from './persistence'
import type { ManagedWorkerStart } from './workers'

// weave:agent-superagent-environments. Persist the restriction independently of model preferences.
export const analysisRoute = new AsyncLocalStorage<{ workspaceId: string; inputId?: string; workId?: string }>()
// Carried through the normal continue tool so the engine still requires a
// current card, read receipts, and an admitted input before any handoff.
export const implementationRoute = new AsyncLocalStorage<{ workspaceId: string; inputId: string; workId: string; revision: number }>()
const pathFor = (directory: string, id: string) => join(directory, 'worker-access', z.string().uuid().parse(id) + '.json')

export async function isAnalysis(directory: string, workspaceId: string, workId: string) {
  let value
  try { value = JSON.parse(await readFile(pathFor(directory, workId), 'utf8')) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
  if (value.workspaceId !== workspaceId || value.workId !== workId || value.mode !== 'read-only') throw Error('Invalid Worker access record')
  return true
}

export async function restrictAnalysis(directory: string, workspaceId: string, workId: string) {
  await writeRecordAtomic(pathFor(directory, workId), JSON.stringify({ workspaceId, workId, mode: 'read-only' }))
}

// Older coordinators express a read-only assignment solely in its constraints.
export function analysisOnly(context: unknown) {
  const constraints = (context as { constraints?: unknown })?.constraints
  return Array.isArray(constraints) && constraints.some(line => typeof line === 'string'
    && /^(?:仅分析(?:报告)?|只读(?:分析|审查|检查)?|仅做只读分析|read[- ]only(?: analysis| review)?|analysis only)(?:[，。,:：.\s]|$)/i.test(line.trim()))
}

export const analysisInstructions = 'Read-only analysis including uncommitted changes. Inspect and report only. Never edit, request expanded permissions, commit or run write operations. Implementation requires separate work. '
  + 'No Design client or network is available. Never invoke JANUSX_DESIGN_CLIENT. For a requested preview with a supplied janusx-preview: prefix, locate an existing viewable project file and return the prefix plus its worktree-relative path as a labeled report artifact. Report any unavailable screenshot or preview explicitly. Never invent a target or claim a render was verified.'

export const workerDesignInstructions = 'The Worker Design client only accepts a single preview target or supplied preview reference. Do not use list, sources, screenshot or other terminal subcommands. Find files in the checkout. A successful open request does not verify rendering or produce a screenshot.'

// weave:agent-superagent-worker-results
export const workerReplyInstructions = 'report_work is an internal handoff to SuperAgent. Keep the structured evidence concise and accurate. After reporting, always finish with a complete, standalone answer for the user in their language. Lead with the outcome or the exact question, include useful links, material changes, failed or unrun checks and limitations. Do not show the report payload, IDs, or just say that a report was submitted.'

export function analysisStart(options: ManagedWorkerStart): ManagedWorkerStart & { readOnly: true } {
  const env = { ...options.env }
  for (const key of ['JANUSX_DESIGN_CLIENT', 'JANUSX_HOOK_DESIGN_TOKEN', 'JANUSX_HOOK_TERMINAL_ID', 'JANUSX_HOOK_PORT']) delete env[key]
  options = { ...options, env }
  if (options.worker?.backend === 'claude') return { ...options, readOnly: true }
  // Drop the writable profile at process start AND at thread/start or resume.
  const args: string[] = []
  for (let i = 0; i < options.args.length; i++) {
    const arg = options.args[i]
    if (arg === '-c' && /^(permissions\.|default_permissions=|approval_policy=|features\.network_proxy=)/.test(options.args[i + 1])) { i++; continue }
    args.push(arg)
  }
  // Native image generation saves outside the checkout, independent of the shell sandbox.
  args.push('-c', 'features.image_generation=false',
    '-c', 'permissions.janus-analysis={filesystem={":root"="read"},network={enabled=false}}',
    '-c', 'default_permissions="janus-analysis"', '-c', 'approval_policy="never"')
  return { ...options, args, readOnly: true, configure: async config => {
    const params = await options.configure(config)
    const bridge = params.config.mcp_servers.janus_worker
    if (!bridge?.enabled) throw Error('Missing managed analysis bridge')
    bridge.enabled_tools = ['read_work', 'read_resource', 'report_work']
    delete bridge.tools.commit_work
    delete bridge.tools.git_work
    const instructions = String(params.developerInstructions).split('\n\n')
      .filter(line => !line.startsWith('Implement and verify the assigned work autonomously:'))
    return { ...params, permissions: 'janus-analysis', approvalPolicy: 'never',
      developerInstructions: [...instructions, analysisInstructions].join('\n\n') }
  } }
}
