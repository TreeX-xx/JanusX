// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { realpath } from 'node:fs/promises'
import type { DesignScope } from '../../shared/ipc/design'
import { isStandalone } from '../../shared/design/standalone'
import { isProjectPage, localPageUrl, readManagedPage } from '../../shared/design/targets'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import { listWorktrees } from '../git/worktrees'
import type { ResolveWorkspaceRoot } from '../office/office-workspace-guard'
import { designAvailable } from './plugin'
import { designSource } from './preview'

/** The desktop panel and the terminal client must agree on the registered checkout. */
export async function designWorktree(workspaceRoot: ResolveWorkspaceRoot, scope: DesignScope) {
  if (!designAvailable(scope.workspaceId)) throw new Error('PLUGIN_DISABLED')
  const base = await workspaceRoot(scope.workspaceId)
  if (!base || parseRuntimeResource(base)) throw new Error('Choose a local workspace.')
  const root = await realpath(scope.worktree)
  if (root === await realpath(base)) return root
  const trees = await listWorktrees(scope.workspaceId, base)
  const paths = await Promise.all(trees.filter(tree => !tree.prunable).map(tree => realpath(tree.path).catch(() => '')))
  if (!paths.includes(root)) throw new Error('Worktree is no longer registered.')
  return root
}

export async function projectDesignSource(root: string, source: string) {
  if (isProjectPage(source)) return readManagedPage(source) ? source : localPageUrl(source).href
  const file = await designSource(root, source)
  if (isStandalone(file) || isProjectPage(file)) throw new Error('Invalid project design file.')
  return file
}
