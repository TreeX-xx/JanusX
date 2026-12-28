// weave:workbench-conversation-fork
import i18next from 'i18next'
import { forkIssues, type ForkAPI, type ForkLocation } from '../../../shared/conversation-fork'
import { sameRuntimePath } from '../../../shared/runtime/path-identity'
import { findTerminalInState, useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { selectWorkspaceTerminal } from './select-workspace-terminal'

export const fork: ForkAPI = request => window.electron.terminal.fork!(request)

export function forkError(error: unknown) {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method '[^']+': (Error: )?/, '').slice(0, 600)
  const reason = forkIssues.find(key => message.startsWith('[fork/' + key + '] '))
  return reason ? i18next.t(`terminal:fork.${reason}`) : message
}

function terminalFor(location: ForkLocation) {
  const row = findTerminalInState(useWorkspaceStore.getState(), location.terminalId)
  if (row?.workspaceId === location.workspaceId && row.cwd && sameRuntimePath(row.cwd, location.cwd)) return row
}

/** A resumed terminal can arrive before its native conversation has reattached.
 * Re-read the destination and draft after awaiting IPC. Never submit a prompt. */
export async function visitFork(location: ForkLocation, invalid: string, draft?: { text: string; tooLong: string }, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const { terminalId, threadId, workspaceId, cwd } = location
  const workspace = useWorkspaceStore.getState().workspaces.find(entry => entry.id === workspaceId)
  if (!workspace) throw new Error(invalid)
  const trees = useWorktreeStore.getState()
  if (!sameRuntimePath(cwd, workspace.path) && !trees.worktreesByWorkspace[workspaceId]?.some(tree => sameRuntimePath(cwd, tree.path))) {
    await trees.fetchWorktrees(workspaceId, workspace.path)
  }
  const deadline = Date.now() + 12_000
  while (Date.now() < deadline) {
    signal?.throwIfAborted()
    const current = terminalFor(location)
    if (current) {
      if (!draft) break
      const api = window.electron.terminal
      const snapshot = await api.conversation(terminalId)
      signal?.throwIfAborted()
      if (snapshot?.threadId && snapshot.threadId !== threadId) throw new Error(invalid)
      if (snapshot?.connection === 'ready' && snapshot.threadId === threadId && snapshot.id === terminalId) {
        // A user may have switched the original back to the CLI since forking.
        const next = snapshot.mode === 'conversation' ? snapshot :
          await api.conversationCommand(terminalId, { type: 'mode', mode: 'conversation' })
        if (next.mode !== 'conversation' || next.id !== terminalId || next.threadId !== threadId ||
            next.connection !== 'ready' || !next.capabilities.submit || terminalFor(location)?.pid !== current.pid)
          throw new Error(invalid)
        break
      }
      if (snapshot?.connection === 'disconnected' || snapshot?.connection === 'closed') throw new Error(invalid)
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  signal?.throwIfAborted()
  const row = terminalFor(location)
  if (!row || Date.now() >= deadline) throw new Error(invalid)
  if (draft) {
    const next = [row.conversationDraft, draft.text].filter(Boolean).join('\n\n')
    if (next.length > 32_000) throw new Error(draft.tooLong)
    useWorkspaceStore.getState().updateTerminal(terminalId, { conversationDraft: next })
  }
  selectWorkspaceTerminal(row)
}
