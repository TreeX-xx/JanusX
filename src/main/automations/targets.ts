import {
  automationTargets, isReminder, targetKey, type AutomationBaselines, type AutomationCursor,
  type AutomationDefinition, type AutomationInput, type AutomationPreview, type AutomationTarget,
} from '../../shared/automations'
import { range, resolveHead, resolveRepository } from './git'

export interface Deployment extends AutomationTarget { root: string; cursor: AutomationCursor }
// Keep cursor.json readable for existing single-project definitions.
export interface CursorFile extends AutomationCursor { additional?: Deployment[] }

export function deployments(definition: AutomationDefinition, file: CursorFile): Deployment[] {
  const { additional = [], ...cursor } = file
  const { workspaceId, branch, root } = definition
  return [{ workspaceId, branch, root, cursor }, ...additional.map(entry => ({ ...entry }))]
}

export function packCursors([first, ...additional]: Deployment[]): CursorFile {
  return additional.length ? { ...first.cursor, additional } : first.cursor
}

export async function prepareTargets(
  input: AutomationInput, resolveWorkspace: (id: string) => Promise<string | undefined>,
  current: Deployment[], baselines: AutomationBaselines | undefined, anchorOnEnable: (target: AutomationTarget) => boolean,
): Promise<{ preview: AutomationPreview; cursor: CursorFile }> {
  const targets = automationTargets(input)
  const bases = typeof baselines === 'string' ? [baselines] : baselines ?? []
  if (!Array.isArray(bases) || bases.length > targets.length || bases.some(base => typeof base !== 'string')) throw new Error('Invalid target baselines')
  const seen = new Set<string>(), results = [], entries: Deployment[] = []
  for (const [index, target] of targets.entries()) {
    const { workspaceId, branch } = target
    try {
      const previous = current.find(entry => targetKey(entry) === targetKey(target))
      let root = '', head = ''
      if (!isReminder(input)) {
        const registered = await resolveWorkspace(workspaceId)
        if (!registered || registered.includes('://')) throw new Error('A registered local repository is required')
        root = await resolveRepository(registered)
        const key = targetKey({ workspaceId: root, branch })
        if (seen.has(key)) throw new Error('Duplicate repository and branch')
        seen.add(key)
        head = await resolveHead(root, branch)
      }
      const old = previous?.root === root ? previous.cursor : undefined
      const baseline = bases[index]?.trim()
      const reuse = old && !baseline && !(anchorOnEnable(target) && !old.explicitBaseline && !old.lastRunId)
      const preview = root ? await range(root, head, baseline || (reuse && old.commit) || head)
        : { root, head, base: '', files: [], noChanges: false }
      const cursor = reuse ? old : { commit: preview.base, epoch: (previous?.cursor.epoch ?? 0) + 1,
        partialCount: 0, attention: false, explicitBaseline: Boolean(baseline) }
      entries.push({ ...target, root, cursor })
      results.push({ ...target, ...preview })
    } catch (error) {
      if (targets.length === 1) throw error
      throw new Error(`[${index + 1} · ${workspaceId} / ${branch}] ${error instanceof Error ? error.message : error}`)
    }
  }
  const { workspaceId: _workspaceId, branch: _branch, ...first } = results[0]
  return { preview: results.length === 1 ? first : { ...first, targets: results }, cursor: packCursors(entries) }
}
