// The agent runtime identifies each trusted root by a distinct workspace ID.
const worktreePrefix = 'run-worktree:'

export function runWorktreeId(workspaceId: string, path: string): string {
  return worktreePrefix + workspaceId + ':' + path
}

export function parseRunWorktreeId(id: string) {
  if (!id.startsWith(worktreePrefix)) return null
  const separator = id.indexOf(':', worktreePrefix.length)
  if (separator < 0) return null
  return { workspaceId: id.slice(worktreePrefix.length, separator), path: id.slice(separator + 1) }
}
