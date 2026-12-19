// weave:workspace-git — turn metadata scopes the file list, never the Git index.
import { create } from 'zustand'
import { getAbsolutePath } from '@/features/workspace/file-tree'
import { conversationReferenceFileKind } from '../../../shared/conversation-context'
import { setConversationReferences } from './conversation-context'
import { useWorkspaceStore } from './workspace'
import { useRightToolStore } from './right-tools'
import { normalizeGitCwd } from './git'

interface Session {
  id: string
  cwd: string
  turn?: string
  paths: string[]
  canAttach: boolean
}
type Request = { cwd: string; file?: string; staged?: boolean; turn?: string; terminalId?: string }

export const useProjectReview = create<{ session?: Session; request?: Request }>(() => ({}))

export function registerProjectSession(session: Session) {
  useProjectReview.setState({ session })
  return () => {
    if (useProjectReview.getState().session === session) useProjectReview.setState({ session: undefined })
  }
}

export function reviewInGit(request: Request) {
  useProjectReview.setState({ request })
  useRightToolStore.getState().openTool('git')
}

export function turnPaths(cwd: string, files: readonly { path: string }[]) {
  const root = normalizeGitCwd(cwd) + '/'
  return files.flatMap(({ path }) => {
    const normalized = path.replace(/\\/g, '/').replace(/^\.\//, '')
    const relative = normalizeGitCwd(normalized).startsWith(root) ? normalized.slice(root.length) : normalized
    return !relative || /^(?:\/|[\w-]+:)/.test(relative) || relative.split('/').includes('..') ? [] : [relative]
  })
}

export function attachProjectFile(cwd: string, relative: string) {
  const target = useProjectReview.getState().session
  if (!target?.canAttach || target.id !== useWorkspaceStore.getState().activeTerminalId || normalizeGitCwd(cwd) !== normalizeGitCwd(target.cwd)) return
  const path = getAbsolutePath(cwd, relative)
  const name = relative.split('/').pop() || relative
  setConversationReferences(target.id, refs => [...refs, { id: crypto.randomUUID(), path, name, kind: conversationReferenceFileKind(name) }])
}
