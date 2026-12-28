// weave:workbench-conversation-fork
import type { ConversationController } from './conversations'
import type { AgentSessionRecord, AgentSessionRegistry } from '../sessions/session-registry'
import type { NativeForkResult, NativeForkTarget, NativeSideChats } from './native-side-chat'
import type { ConversationItem } from '../../shared/conversation-display'
import {
  forkProblem, supportsConversationFork, type ConversationFork, type ForkAnswer, type ForkCheck, type ForkFamily, type ForkLocation,
  type ForkOwner, type ForkPoint, type ForkRequest, type ForkReview, type ForkSession,
} from '../../shared/conversation-fork'
import { createForkWorktree, forkBase, mergeFork, readForkDiff, reviewForkGit } from '../git/fork-review'
import { sameRuntimePath } from '../../shared/runtime/path-identity'
import { prepareSessionRecovery } from '../sessions/session-recovery'
import { readForkQuotes } from './fork-quotes'
import { parseRuntimeResource } from '../../shared/workspace-runtime'

type ForkReply = (threadId: string, item: ConversationItem, target: NativeForkTarget) => Promise<NativeForkResult>
type Opened = { sessionId: string; terminalId: string }
interface Lifecycle {
  launch(parent: AgentSessionRecord, cwd: string, child: NativeForkResult, link: ConversationFork, answer?: string): Promise<Opened>
  resume(record: AgentSessionRecord): Promise<Opened>
}
type Row = AgentSessionRecord
const node = (row: Row) => row.forkNodeId ?? row.id
const label = (row: Row) => (row.fork?.name || row.title || row.firstPrompt || row.engine).slice(0, 100)
const valid = (s: unknown, max = 256): s is string =>
  typeof s === 'string' && s.length <= max && !!s.trim() && [...s].every(c => c.charCodeAt(0) >= 32)
const sha = (value: unknown) => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)

export function validateForkRequest(value: unknown): ForkRequest {
  const input = value as ForkRequest
  const owner = input?.owner
  if (!valid(owner?.terminalId) || !valid(owner.threadId) || !Number.isSafeInteger(owner.controlEpoch))
    throw new Error('Invalid fork owner.')
  switch (input.action) {
    case 'family': return input
    case 'create':
    case 'prepare': {
      const point = input.point
      if (point?.kind === 'side' ? !valid(point.requestId) :
          point?.kind !== 'reply' || !valid(point.turnId) || !valid(point.itemId, 512)) throw new Error('Invalid fork point.')
      if (input.action === 'create' && (!valid(input.name, 100) ||
          (input.worktree !== undefined && (!valid(input.worktree?.branch) || !sha(input.worktree?.head)))))
        throw new Error('Invalid fork name or base.')
      return input
    }
    case 'diff':
    case 'merge':
    case 'abort':
      if (!sha(input.revision?.head) || !sha(input.revision?.target)) throw new Error('Invalid revision.')
      if (input.action === 'diff' && (typeof input.path !== 'string' || input.path.length > 8192 ||
          !input.path || input.path.includes('\0') || typeof input.pending !== 'boolean')) throw new Error('Invalid review file.')
      break
    case 'review':
    case 'open':
    case 'mainline': break
    default: throw new Error('Invalid fork action.')
  }
  if (!valid(input.sessionId)) throw new Error('Invalid session.')
  return input
}

function contributions(row: Row, controller?: ConversationController) {
  const checks: ForkCheck[] = []
  const answers = new Map<string, ForkAnswer>()
  const state = controller?.state
  const add = (id: string, text: string, preview = false) => {
    answers.set(id, { id, text: text.slice(0, 32_000), ...(preview || text.length > 32_000 ? { excerpt: true } : {}) })
  }
  const boundary = row.fork?.boundary
  if (state && state.threadId === row.providerSessionId) {
    for (const item of state.items) {
      if (item.turnId === boundary) { answers.clear(); checks.length = 0; continue }
      if (item.type === 'commandExecution' && item.turnId !== state.turnId) {
        const evidence = verificationOutput(item)
        if (evidence) checks.push(evidence)
      }
      if (item.type !== 'agentMessage' || item.status !== 'completed' || item.phase === 'commentary' ||
          item.turnId === state.turnId || state.unsuccessfulTurns?.ids.includes(item.turnId) || !item.text.trim()) continue
      add(item.turnId, item.text, item.truncated)
    }
  }
  if (!answers.size) for (const turn of row.turns) {
    if (turn.kind === 'done' && turn.excerpt) add(turn.id, turn.excerpt, true)
  }
  // The promoted answer precedes subsequent work and may not be a visible native turn.
  const recent = [...answers.values()].reverse()
  if (row.forkAnswer && !recent.some(answer => answer.text === row.forkAnswer?.slice(0, 32_000))) {
    add('side', row.forkAnswer)
    recent.push(answers.get('side')!)
  }
  return { answers: recent.slice(0, 20), checks: checks.slice(-6).reverse() }
}

// Evidence is a local preview of the recorded command and its actual execution
// status. A completed tool call alone cannot establish that a test suite passed.
function verificationOutput(item: ConversationItem): ForkCheck | undefined {
  const status = item.status
  if (status !== 'completed' && status !== 'failed' && status !== 'interrupted') return
  const line = item.text.indexOf('\n')
  const first = item.text.slice(0, line < 0 ? 512 : Math.min(line, 512)).trim()
  const verify = /\b(?:vitest|jest|pytest|playwright|tsc|eslint|typecheck|lint|check|test(?:s|ing)?|dotnet test|ctest|unittest)\b/i
  const command = verify.test(first) ? first : item.activity?.slice(0, 512)
  if (!command || !verify.test(command)) return
  const output = (command === first && line >= 0 ? item.text.slice(line + 1) : item.text === command ? '' : item.text).trim()
  return { command, status, output: output && output.slice(-1600) }
}

export class ConversationForks {
  private readonly providers = new WeakMap<ConversationController, ForkReply>()
  private readonly creating = new Set<ConversationController>()
  private readonly opening = new Map<string, Promise<Opened>>()

  constructor(private registry: AgentSessionRegistry, private conversations: Map<string, ConversationController>,
    private sideChats: NativeSideChats, private lifecycle: Lifecycle) {}

  bind(controller: ConversationController, provider: ForkReply) { this.providers.set(controller, provider) }

  /** The chat session authorizes one project, not the whole terminal registry. */
  bindChat(owner: ForkOwner, workspaceId: string) {
    validateForkRequest({ action: 'family', owner })
    const original = this.resolve(owner)
    const verify = () => {
      const { controller, row } = this.resolve(owner)
      if (!workspaceId || row.workspaceId !== workspaceId || row.external ||
          row !== original.row || controller !== original.controller)
        throw forkProblem('invalid', 'The conversation is not available to this project.')
    }
    verify()
    return verify
  }

  private resolve(owner: ForkOwner) {
    const controller = this.conversations.get(owner.terminalId)
    const row = this.registry.recordForTerminal(owner.terminalId)
    if (!controller || !row || row.archived || row.identityConflict || parseRuntimeResource(row.cwd) ||
        row.providerSessionId !== owner.threadId || controller.state.threadId !== owner.threadId ||
        controller.state.controlEpoch !== owner.controlEpoch || controller.state.connection !== 'ready' ||
        controller.state.mode !== 'conversation' || row.engine !== controller.state.engine ||
        !supportsConversationFork(row.engine) || !this.providers.has(controller)) throw forkProblem('invalid', 'Original conversation is no longer active.')
    return { controller, row }
  }

  private live(row: Row) {
    return row.terminalIds.find(id => {
      const state = this.conversations.get(id)?.state
      if (!state || this.registry.recordForTerminal(id) !== row ||
          state.connection === 'disconnected' || state.connection === 'closed') return false
      // The resume record is already pinned while a new PTY awaits startup trust.
      return state.threadId === row.providerSessionId || (!state.threadId && state.connection === 'starting')
    })
  }

  private session(row: Row): ForkSession {
    return { id: node(row), threadId: row.providerSessionId!, terminalId: this.live(row), lastTurnId: row.turns.at(-1)?.id,
      title: label(row), cwd: row.cwd, fork: row.fork, mainline: row.mainline }
  }

  private running(selected: Row, origin?: Row) {
    return this.registry.forkMembers(selected).some(member => {
      if (node(member) !== node(selected) && (!origin || node(member) !== node(origin))) return false
      return member.terminalIds.some(id => {
        const state = this.conversations.get(id)?.state
        return state && state.threadId === member.providerSessionId && (state.turnId || state.submitting)
      })
    })
  }

  // Return only immediate relations in this registered family. Provider or
  // directory replacement breaks the edge even if the terminal ID survives.
  private relations(row: Row) {
    const nodes = new Map<string, Row>()
    for (const other of this.registry.forkMembers(row)) {
      const prior = nodes.get(node(other))
      if (!prior || this.live(other) || (!this.live(prior) && prior.updatedAt < other.updatedAt)) nodes.set(node(other), other)
    }
    const link = row.fork
    const parent = link && nodes.get(link.parentId)
    const children = [...nodes.values()].filter(other => other.fork?.parentId === node(row) &&
      other.fork.parentThreadId === row.providerSessionId && sameRuntimePath(other.fork.parentCwd, row.cwd))
    return { current: row, children, parent: parent && link && parent.providerSessionId === link.parentThreadId &&
      sameRuntimePath(parent.cwd, link.parentCwd) ? parent : undefined }
  }

  private family(row: Row): ForkFamily {
    const { current, parent, children } = this.relations(row)
    return { current: this.session(current), parent: parent && this.session(parent), children: children.map(child => this.session(child)) }
  }

  private related(owner: Row, id: string) {
    const { current, parent, children } = this.relations(owner)
    const row = [current, parent, ...children].find(member => member && node(member) === id)
    if (!row || row.archived || row.identityConflict || !row.providerSessionId)
      throw forkProblem('invalid', 'The selected conversation is no longer related to this fork.')
    return row
  }

  private point(controller: ConversationController, point: ForkPoint) {
    if (point.kind === 'side') return { side: this.sideChats.forPromotion(controller, point.requestId) }
    const { state } = controller
    const item = state.items.find(candidate => candidate.id === point.itemId && candidate.turnId === point.turnId)
    // Older paginated Codex replies need not be in the live window. The provider
    // also checks the completed native turn on the actual copy before opening it.
    if (point.turnId === state.turnId || state.unsuccessfulTurns?.ids.includes(point.turnId) ||
        (item ? item.type !== 'agentMessage' || item.status !== 'completed' || item.phase === 'commentary'
          : state.engine !== 'codex' || !controller.readHistory)) throw forkProblem('pointChanged', 'Select a completed reply to fork.')
    return { item: item ?? { id: point.itemId, turnId: point.turnId, type: 'agentMessage', status: 'completed', text: '' } }
  }

  private async create(request: ForkRequest<'create'>): Promise<ForkLocation> {
    const { owner, point, worktree } = request
    const { row, controller } = this.resolve(owner)
    if (this.creating.has(controller)) throw new Error('This conversation is already being forked.')
    const selected = this.point(controller, point)
    const side = selected.side?.acquire()
    this.creating.add(controller)
    let tree: Awaited<ReturnType<typeof createForkWorktree>> | undefined
    let child: NativeForkResult | undefined
    let launched = false
    const verify = () => {
      const current = this.resolve(owner)
      if (current.controller !== controller || current.row !== row || (side && !side.current()))
        throw forkProblem('invalid', 'Conversation changed while preparing the fork.')
    }
    try {
      const name = request.name.trim()
      if (worktree) tree = await createForkWorktree(row.cwd, worktree, name)
      verify()
      const target = { cwd: tree?.cwd ?? row.cwd, name }
      child = side ? await side.promote(target) : await this.providers.get(controller)!(owner.threadId, selected.item!, target)
      if (!valid(child.threadId) || child.threadId === owner.threadId) throw new Error('The provider did not create an independent session.')
      verify()
      const link: ConversationFork = {
        parentId: node(row), parentThreadId: owner.threadId, parentLabel: label(row), parentCwd: row.cwd,
        rootId: row.fork?.rootId ?? node(row), point: point.kind, name, createdAt: new Date().toISOString(),
        sourceReply: point.kind === 'reply' ? { turnId: point.turnId, itemId: point.itemId,
          excerpt: (child.sourceExcerpt || selected.item?.text || '').trim().slice(0, 240) } : undefined,
        boundary: child.boundary, quoted: child.quoted, checkout: tree?.checkout,
      }
      const result = await this.lifecycle.launch(row, target.cwd, child, link, side?.answer)
      launched = true
      const family = this.registry.forkMembers(row)
      const root = family.find(member => node(member) === link.rootId)
      if (root && !family.some(member => member.mainline)) this.registry.preferFork(row, root)
      return { ...result, threadId: child.threadId, workspaceId: row.workspaceId, cwd: target.cwd }
    } catch (error) {
      if (launched) throw error
      await child?.rollback?.().catch(reason => console.error('[fork] copy cleanup failed', reason))
      await tree?.rollback().catch(reason => console.error('[fork] retained checkout', tree?.cwd, reason))
      throw error
    } finally {
      this.creating.delete(controller)
      await side?.release(launched).catch(error => console.error('[fork] side cleanup failed', error))
    }
  }

  private async open(row: Row): Promise<ForkLocation> {
    const existing = this.live(row)
    const result = existing ? { terminalId: existing, sessionId: row.id } : await this.resume(row)
    return { ...result, threadId: row.providerSessionId!, workspaceId: row.workspaceId, cwd: row.cwd }
  }

  private resume(row: Row) {
    const pending = this.opening.get(row.id)
    if (pending) return pending
    const promise = this.lifecycle.resume(row).finally(() => this.opening.delete(row.id))
    this.opening.set(row.id, promise)
    return promise
  }

  async execute(value: unknown, authorize?: () => void) {
    authorize?.()
    const request = validateForkRequest(value)
    const { controller, row } = this.resolve(request.owner)
    if (request.action === 'family') return this.family(row)
    if (request.action === 'prepare') {
      this.point(controller, request.point)
      return { cwd: row.cwd, base: await forkBase(row.cwd), quoted: request.point.kind === 'side' && row.engine === 'codex' }
    }
    if (request.action === 'create') return this.create(request)
    const selected = this.related(row, request.sessionId)
    if (request.action === 'open') return this.open(selected)
    if (request.action === 'mainline') {
      this.registry.preferFork(row, selected)
      return this.family(row)
    }
    if (!selected.fork || (selected !== row && selected.fork.parentId !== node(row))) throw new Error('Select a fork to review.')
    const { checkout } = selected.fork
    const relation = this.family(selected)
    const live = this.conversations.get(relation.current.terminalId ?? '')
    if (request.action === 'review') {
      const origin = this.relations(selected).parent
      const originalAnswer = origin && contributions(origin, this.conversations.get(relation.parent?.terminalId ?? '')).answers[0]
      const result: ForkReview = { origin: relation.parent, branch: relation.current, originalAnswer, ...contributions(selected, live) }
      if (selected.fork.quoted && selected.engine === 'codex' && selected.providerSessionId) {
        const threadId = selected.providerSessionId
        result.quotes = await prepareSessionRecovery(selected).then(source => readForkQuotes(source.transcriptPath, threadId)).catch(() => [])
        // Keep the same latest answer first; make previous questions available
        // in both the source disclosure and the answer picker.
        for (let i = result.quotes.length - 2; i >= 0 && result.answers.length < 20; i--) {
          const answer = result.quotes[i].answer
          result.answers.push({ id: 'side:' + i, text: answer.slice(0, 32_000), excerpt: answer.length > 32_000 })
        }
      }
      if (checkout) {
        try {
          result.git = await reviewForkGit(selected.cwd, checkout)
          if (this.running(selected, origin)) result.git.busy = true
        }
        catch (error) { result.gitError = (error as Error).message }
      }
      return result
    }
    if (!checkout) throw new Error('This fork shares the original working directory.')
    if (request.action === 'diff') return readForkDiff(selected.cwd, checkout, request.revision, request.path, request.pending)
    // Git inspection is asynchronous. Validate both endpoints again immediately
    // before writing, including any other open view of the same native sessions.
    const verifyOwner = () => {
      authorize?.()
      if (this.resolve(request.owner).row !== row || this.related(row, request.sessionId) !== selected)
        throw forkProblem('invalid', 'The selected conversation changed. Refresh the review.')
      const origin = this.relations(selected).parent
      if (!origin && request.action === 'merge') throw forkProblem('rootMissing', 'The original conversation is unavailable.')
      if (this.running(selected, origin)) throw forkProblem('busy', 'Wait for both conversations to finish before merging.')
    }
    verifyOwner()
    return mergeFork(selected.cwd, checkout, request.revision, request.action === 'abort', verifyOwner)
  }
}
