// weave:workbench-conversation-fork
import { create } from 'zustand'
import type { ForkChatContext, ForkFamily, ForkOwner } from '../../../shared/conversation-fork'
import { findTerminalInState, useWorkspaceStore } from './workspace'
import { useRightToolStore } from './right-tools'
import { selectWorkspaceTerminal } from '@/lib/select-workspace-terminal'

// The project retains its selected conversation when focus moves to the tools.
// Only that pane can publish a target. Never store a transcript in the toolbox.
export interface ForkTarget {
  owner: ForkOwner
  family?: ForkFamily
  error?: string
  refresh(): void
  create(): Promise<void>
}

export const useForkTarget = create<{ target?: ForkTarget; selection?: ForkChatContext; revision: number }>(() => ({ revision: 0 }))

export function registerForkTarget(target: ForkTarget) {
  useForkTarget.setState({ target })
  return () => {
    if (useForkTarget.getState().target === target) useForkTarget.setState({ target: undefined })
  }
}

export function selectReviewFork(owner: ForkOwner, selectedId: string) {
  const selection = { owner, selectedId }
  useForkTarget.setState({ selection })
  return () => {
    if (useForkTarget.getState().selection === selection) useForkTarget.setState({ selection: undefined })
  }
}

export function currentForkContext(workspaceId?: string | null): ForkChatContext | undefined {
  const { target, selection } = useForkTarget.getState()
  const { activeWorkspaceId, activeTerminalId } = useWorkspaceStore.getState()
  if (!workspaceId || workspaceId !== activeWorkspaceId || !target?.family || target.owner.terminalId !== activeTerminalId) return
  const { current, children } = target.family
  if (!current.fork && !children.length) return
  return selection?.owner === target.owner ? selection : { owner: target.owner }
}

export function refreshForkReview(context: ForkChatContext) {
  const { target } = useForkTarget.getState()
  if (target?.owner !== context.owner) return
  target.refresh()
  useForkTarget.setState(state => ({ revision: state.revision + 1 }))
}

export function openForkReview(terminalId: string) {
  const state = useWorkspaceStore.getState()
  const row = findTerminalInState(state, terminalId)
  if (!row) return
  if (state.activeTerminalId !== terminalId || state.activeWorkspaceId !== row.workspaceId) selectWorkspaceTerminal(row)
  useRightToolStore.getState().openTool('fork-review')
}
