import {
  automationTargets, isReminder, targetKey, type AutomationBaselines,
  type AutomationDefinition, type AutomationInput, type AutomationPreview, type AutomationTarget,
} from '../../shared/automations'
import { folderRange, resolveFolder, type FolderCursor } from './folder'
import { range, resolveHead, resolveRepository } from './git'

export interface Deployment extends AutomationTarget { root: string; cursor: FolderCursor }
// Keep cursor.json readable for existing single-project definitions.
export interface CursorFile extends FolderCursor { additional?: Deployment[] }

export function deployments(definition: AutomationDefinition, file: CursorFile): Deployment[] {
  const { additional = [], ...cursor } = file
  const { workspaceId, source, branch, root } = definition
  return [{ workspaceId, source, branch, root, cursor }, ...additional.map(entry => ({ ...entry }))]
}

export function packCursors([first, ...additional]: Deployment[]): CursorFile {
  return additional.length ? { ...first.cursor, additional } : first.cursor
}

export async function prepareTargets(
  input: AutomationInput, resolveWorkspace: (id: string) => Promise<string | undefined>,
  current: Deployment[], baselines: AutomationBaselines | undefined, anchorOnEnable: (target: AutomationTarget) => boolean, previewFiles: boolean,
): Promise<{ preview: AutomationPreview; cursor: CursorFile }> {
  const targets = automationTargets(input)
  const bases = typeof baselines === 'string' ? [baselines] : baselines ?? []
  if (!Array.isArray(bases) || bases.length > targets.length || bases.some(base => typeof base !== 'string')) throw new Error('Invalid target baselines')
  const seen = new Set<string>(), results = [], entries: Deployment[] = []
  for (const [index, target] of targets.entries()) {
    const { workspaceId, branch } = target
    const folder = target.source === 'folder'
    try {
      const previous = current.find(entry => targetKey(entry) === targetKey(target))
      let root = '', head = ''
      if (!isReminder(input)) {
        const registered = await resolveWorkspace(workspaceId)
        if (!registered || registered.includes('://')) throw new Error('A registered local workspace is required')
        root = folder ? await resolveFolder(registered) : await resolveRepository(registered)
        const key = targetKey({ ...target, workspaceId: root })
        if (seen.has(key)) throw new Error('Duplicate review target')
        seen.add(key)
        if (!folder) head = await resolveHead(root, branch)
      }
      const old = previous?.root === root ? previous.cursor : undefined
      const baseline = bases[index]?.trim()
      if (folder && baseline && baseline !== 'reset') throw new Error('Folders do not accept a Git baseline')
      const reuse = old && !baseline && !(!folder && anchorOnEnable(target) && !old.explicitBaseline && !old.lastRunId)
      const initial = { root, head, base: '', files: [], noChanges: false }
      const preview = folder && previewFiles
        ? (await folderRange(root, reuse ? old : { commit: '', epoch: 0, partialCount: 0, attention: false }, new AbortController().signal)).preview
        : root && !folder ? await range(root, head, baseline || (reuse && old.commit) || head) : initial
      const cursor = reuse ? old : { commit: preview.base, epoch: (previous?.cursor.epoch ?? 0) + 1,
        partialCount: 0, attention: false, explicitBaseline: !folder && Boolean(baseline) }
      entries.push({ ...target, root, cursor })
      results.push({ ...target, ...preview })
    } catch (error) {
      if (targets.length === 1) throw error
      throw new Error(`[${index + 1} · ${workspaceId} / ${branch || 'folder'}] ${error instanceof Error ? error.message : error}`)
    }
  }
  const { workspaceId: _workspaceId, branch: _branch, ...first } = results[0]
  return { preview: results.length === 1 ? first : { ...first, targets: results }, cursor: packCursors(entries) }
}
