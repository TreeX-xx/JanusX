// weave:workbench-conversation-fork
import type { ConversationSnapshot } from './conversation-display'

// A JanusX fork is a user-owned conversation, independent of any worker hierarchy.
export const supportsConversationFork = (engine: string) =>
  engine === 'codex' || engine === 'claude' || engine === 'opencode'

export function latestForkReply(state: ConversationSnapshot) {
  for (let i = state.items.length - 1; i >= 0; i--) {
    const item = state.items[i]
    if (item.type === 'agentMessage' && item.status === 'completed' && item.phase !== 'commentary' &&
        item.turnId && item.turnId !== state.turnId && !state.unsuccessfulTurns?.ids.includes(item.turnId)) return item
  }
}

// Electron only preserves an exception's message across invoke(). Keep a
// stable reason for translated UI and a useful diagnostic for logs and tests.
export const forkIssues = ['invalid', 'busy', 'pointChanged', 'sideChanged', 'largeSide', 'checkoutChanged',
  'commitChanged', 'largeDiff', 'fileChanged', 'binary', 'blocked', 'overlap', 'rootMissing'] as const
export function forkProblem(reason: typeof forkIssues[number], detail: string) {
  return new Error('[fork/' + reason + '] ' + detail)
}

export interface ForkOwner {
  terminalId: string
  threadId: string
  controlEpoch: number
}

/** Captured by the desktop at send time. The model never supplies a terminal or path. */
export interface ForkChatContext {
  owner: ForkOwner
  selectedId?: string
}

/** Desktop-only presentation for a host-verified question. Never supplied by the model. */
export interface ForkApproval {
  header: string
  question: string
  accept: string
  cancel: string
  refs?: { source: string; head: string; target: string; targetHead: string; directory: string }
}

export const forkChatIntent = /分叉|分支.{0,16}(?:合并|合回|汇合|主线)|(?:合并|合回|汇合).{0,16}(?:分支|原会话|主线)|合回|(?:中止|取消|终止)合并|设为主线|(?:合并|汇合)(?:吧|一下|它)?[\s。！!?？]*$|\b(?:forks?|merge|mainline)\b|conversation_fork_/i

export type ForkPoint =
  | { kind: 'reply'; turnId: string; itemId: string }
  | { kind: 'side'; requestId: string }

export interface ForkBase {
  branch: string
  head: string
  dirty: boolean
}

export interface ForkCheckout {
  repository: string
  sourceIdentity: string
  targetIdentity: string
  target: string
  targetBranch: string
  branch: string
  base: string
}

/** Kept in the local session registry. IDs for lineage stay stable across terminal restores. */
export interface ConversationFork {
  name: string
  parentId: string
  parentThreadId: string
  parentLabel: string
  parentCwd: string
  createdAt: string
  rootId: string
  point: ForkPoint['kind']
  /** Immutable source identity. The copied turn can have a different ID. */
  sourceReply?: { turnId: string; itemId: string; excerpt: string }
  boundary?: string
  quoted?: boolean
  checkout?: ForkCheckout
}

export interface ForkSession {
  id: string
  title: string
  cwd: string
  threadId: string
  terminalId?: string
  lastTurnId?: string
  mainline?: boolean
  fork?: ConversationFork
}

export interface ForkFamily {
  current: ForkSession
  parent?: ForkSession
  children: ForkSession[]
}

export interface ForkFile {
  path: string
  added: number
  removed: number
  binary?: boolean
  pending?: boolean
  untracked?: boolean
}

export interface ForkGitReview {
  base: string
  target: string
  head: string
  files: ForkFile[]
  busy?: boolean
  dirty: boolean
  targetDirty: boolean
  protectedFiles?: string[]
  blocked: boolean
  merged: boolean
  conflicts: string[]
  canAbort: boolean
}

export function forkMergeBlocker(git: ForkGitReview) {
  return git.busy ? 'busy' : git.canAbort ? 'conflict' : git.protectedFiles?.length ? 'overlap' : git.blocked ? 'blocked' :
    git.dirty ? 'sourceDirty' : git.targetDirty ? 'targetDirty' : git.merged ? 'included' : undefined
}

export interface ForkAnswer {
  id: string
  text: string
  excerpt?: boolean
}

export interface ForkExchange { question: string; answer: string }

export interface ForkCheck {
  command: string
  status: 'completed' | 'failed' | 'interrupted'
  output?: string
}

export interface ForkReview {
  origin?: ForkSession
  originalAnswer?: ForkAnswer
  checks: ForkCheck[]
  quotes?: ForkExchange[]
  branch: ForkSession
  answers: ForkAnswer[]
  git?: ForkGitReview
  gitError?: string
}

export interface ForkLocation {
  sessionId: string
  terminalId: string
  threadId: string
  workspaceId: string
  cwd: string
}

export interface ForkRevision { head: string; target: string }

export interface ConversationForkOperations {
  family: { input: object; output: ForkFamily }
  prepare: { input: { point: ForkPoint }; output: { base?: ForkBase; quoted: boolean; cwd: string } }
  create: { input: { point: ForkPoint; name: string; worktree?: { head: string; branch: string } }; output: ForkLocation }
  review: { input: { sessionId: string }; output: ForkReview }
  diff: { input: { sessionId: string; revision: ForkRevision; path: string; pending: boolean }; output: string }
  merge: { input: { sessionId: string; revision: ForkRevision }; output: ForkGitReview }
  abort: { input: { sessionId: string; revision: ForkRevision }; output: ForkGitReview }
  open: { input: { sessionId: string }; output: ForkLocation }
  mainline: { input: { sessionId: string }; output: ForkFamily }
}
export type ForkAction = keyof ConversationForkOperations
export type ForkRequest<K extends ForkAction = ForkAction> = {
  [A in K]: { action: A; owner: ForkOwner } & ConversationForkOperations[A]['input']
}[K]
export type ForkAPI = <K extends ForkAction>(request: { action: K } & ForkRequest<K>) => Promise<ConversationForkOperations[K]['output']>
