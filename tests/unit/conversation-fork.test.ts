// weave:workbench-conversation-fork
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConversationItem } from '../../src/shared/conversation-display'
import type { ForkFamily, ForkLocation, ForkOwner, ForkReview } from '../../src/shared/conversation-fork'
import { AgentSessionRegistry, type AgentSessionRecord } from '../../src/main/sessions/session-registry'
import { ConversationForks, validateForkRequest } from '../../src/main/terminal/conversation-fork'
import type { ConversationController } from '../../src/main/terminal/conversations'
import { NativeSideChats, type NativeForkResult } from '../../src/main/terminal/native-side-chat'
import { forkChatTools, forkConfirmation } from '../../src/main/llm/fork-tools'

vi.mock('electron', () => ({ app: {} }))

const dirs: string[] = []
const registries: AgentSessionRegistry[] = []
afterEach(async () => {
  for (const db of registries.splice(0)) await db.flush()
  for (const path of dirs.splice(0)) await rm(path, { recursive: true, force: true })
})
const owner: ForkOwner = { terminalId: 'original', threadId: 'thread', controlEpoch: 1 }
const point = { kind: 'reply', turnId: 'first', itemId: 'first:answer' } as const
const create = { action: 'create', point, owner, name: 'Test path' } as const
const reply = (turnId: string, text = turnId): ConversationItem =>
  ({ type: 'agentMessage', status: 'completed', id: turnId + ':answer', turnId, text })

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'janus-fork-test-'))
  dirs.push(root)
  const cwd = join(root, 'repo')
  await mkdir(cwd)
  const registry = new AgentSessionRegistry(root)
  registries.push(registry)
  await registry.load()
  const controllers = new Map<string, ConversationController>()
  const sides = new NativeSideChats()
  const origin = { cwd, workspaceId: 'workspace', engine: 'codex', preset: 'codex' }
  const source = registry.createSession({ ...origin, terminalId: owner.terminalId, providerSessionId: owner.threadId })
  registry.notePrompt(owner.terminalId, 'Original task')
  registry.recordTurnEnd(owner.terminalId, 'done', 'source-checkpoint', 'original')
  const copy = vi.fn(async (_id: string, item: ConversationItem): Promise<NativeForkResult> =>
    ({ threadId: 'child-' + controllers.size, boundary: item.turnId }))
  const attach = (id: string, threadId: string) => {
    const controller = { state: { id, threadId, connection: 'ready', engine: 'codex', mode: 'conversation',
      turnId: null, controlEpoch: 1, items: [reply('first'), reply('second')], approvals: [] } } as unknown as ConversationController
    controllers.set(id, controller)
    service.bind(controller, copy)
    return controller
  }
  const lifecycle: ConstructorParameters<typeof ConversationForks>[3] = {
    async launch(parent, cwd, child, link, answer) {
      const terminalId = 'terminal-' + child.threadId
      expect(parent.engine).toBe('codex')
      const record = registry.createSession({ ...origin, cwd, terminalId, providerSessionId: child.threadId, fork: link, forkAnswer: answer })
      attach(terminalId, child.threadId).state.items = [reply('first')]
      return { terminalId, sessionId: record.id }
    },
    async resume(record: AgentSessionRecord) {
      const terminalId = 'restored-' + record.id
      const next = registry.createSession({ ...origin, terminalId, providerSessionId: record.providerSessionId, historyFrom: record.id })
      attach(terminalId, record.providerSessionId!)
      return { sessionId: next.id, terminalId }
    },
  }
  const service = new ConversationForks(registry, controllers, sides, lifecycle)
  const parent = attach(owner.terminalId, owner.threadId)
  const execute = (action: string, sessionId?: string, from = owner) => service.execute({ action, sessionId, owner: from })
  return { root, cwd, service, controllers, registry, parent, source, copy, sides, lifecycle, execute,
    family: (from = owner) => execute('family', undefined, from) as Promise<ForkFamily>,
    review: (id: string, from = owner) => execute('review', id, from) as Promise<ForkReview>,
    create: () => service.execute(create) as Promise<ForkLocation> }
}

describe('native fork lifecycle', () => {
  it('keeps checkpoints, failed turns, pending prompts and parent answers out of the child', async () => {
    const f = await setup()
    f.parent.state.turnId = 'second'
    const child = await f.create()
    const fork = f.registry.getSession(child.sessionId)!
    expect(fork.fork).toMatchObject({ rootId: f.source.id, parentId: f.source.id, boundary: 'first', point: 'reply',
      sourceReply: { turnId: 'first', itemId: 'first:answer', excerpt: 'first' } })
    expect(fork).toMatchObject({ firstPrompt: '', lastPrompt: '', turns: [], checkpointIds: [] })
    expect(f.source.turns).toHaveLength(1)
    expect((await f.family()).current.mainline).toBe(true)
    expect((await f.review(child.sessionId)).answers).toEqual([])
    const active = f.controllers.get(child.terminalId)!
    active.state.items.unshift({ ...reply('first'), type: 'commandExecution', text: 'npm test\nINHERITED' })
    active.state.items.push({ ...reply('done'), type: 'commandExecution', text: 'npm test\n23 passed' },
      { ...reply('done'), type: 'commandExecution', text: 'git status\nclean' }, reply('done', 'good'), reply('error'), reply('pending'))
    active.state.turnId = 'pending'
    active.state.unsuccessfulTurns = { threadId: child.threadId, ids: ['error'] }
    const review = await f.review(child.sessionId)
    expect(review.answers).toEqual([{ id: 'done', text: 'good' }])
    expect(review.originalAnswer?.text).toBe('first')
    expect(review.checks).toEqual([{ command: 'npm test', status: 'completed', output: '23 passed' }])
    expect(f.parent.state.turnId).toBe('second')
    await expect(f.service.execute({ ...create, point: { ...point, turnId: 'second', itemId: 'second:answer' } })).rejects.toThrow(/completed/)
    expect(f.copy).toHaveBeenCalledOnce()
  })

  it('preserves independent, stable lineage and the preferred main line across closing, resuming and registry reload', async () => {
    const f = await setup()
    const one = await f.create(), two = await f.create()
    const childOwner = { terminalId: one.terminalId, threadId: one.threadId, controlEpoch: 1 }
    await f.execute('mainline', one.sessionId)
    const nested = await f.service.execute({ ...create, owner: childOwner }) as ForkLocation
    expect((await f.family()).children.map(child => child.id)).toEqual([one.sessionId, two.sessionId])
    const group = await f.family(childOwner)
    expect(group.current.mainline).toBe(true)
    expect(group.parent?.id).toBe(f.source.id)
    expect(group.children.map(child => child.id)).toEqual([nested.sessionId])
    await expect(f.execute('open', nested.sessionId)).rejects.toThrow(/related/)
    await expect(f.execute('open', two.sessionId, childOwner)).rejects.toThrow(/related/)
    f.registry.notePrompt(one.terminalId, 'child prompt')
    f.registry.recordTurnEnd(one.terminalId, 'done', undefined, 'child result')
    f.registry.detachTerminal(one.terminalId)
    f.controllers.delete(one.terminalId)
    expect((await f.review(one.sessionId)).answers).toMatchObject([{ text: 'child result', excerpt: true }])
    const resume = vi.spyOn(f.lifecycle, 'resume')
    const [a, b] = await Promise.all([f.execute('open', one.sessionId), f.execute('open', one.sessionId)]) as ForkLocation[]
    expect(a.terminalId).toBe(b.terminalId)
    expect(resume).toHaveBeenCalledOnce()
    const resumed = { ...childOwner, terminalId: a.terminalId }
    const recent = f.registry.recentSessions({ workspaceIds: ['workspace'], terminalIds: [a.terminalId],
      historicalTerminalIds: [], sessionIds: [], hiddenSessionIds: [] })
    expect(recent.sessions.find(row => row.id === recent.bindings[a.terminalId])?.forkNodeId).toBe(one.sessionId)
    expect((await f.family(resumed)).children[0].id).toBe(nested.sessionId)
    expect((await f.family()).children.filter(child => child.id === one.sessionId)).toHaveLength(1)
    await f.registry.flush()
    const db = new AgentSessionRegistry(f.root)
    registries.push(db)
    await db.load()
    const restored = db.getSession(a.sessionId)!
    expect(restored).toMatchObject({ mainline: true, forkNodeId: one.sessionId, fork: { parentId: f.source.id, name: create.name } })
    expect(db.listSessions().some(row => row.fork?.parentId === f.source.id && row.mainline)).toBe(true)
    expect(db.getSession(f.source.id)?.mainline).toBeFalsy()
  })

  it('leaves promoted side answers retryable on failure and consumes only the pinned successful request', async () => {
    const f = await setup()
    const rollback = vi.fn(async () => {})
    const promote = vi.fn(async () => ({ threadId: 'promoted', boundary: 'first', quoted: true, rollback }))
    const dispose = vi.fn(async () => {})
    f.sides.bind(f.parent, async () => ({ ask: async () => 'side answer', dispose, promote }))
    const side = { ...create, point: { kind: 'side', requestId: 'side-1' } }
    await f.sides.command(f.parent, { type: 'ask', requestId: 'side-1', owner, text: 'question' }, () => {})
    await expect(f.service.execute({ ...side, point: { ...side.point, requestId: 'old' } })).rejects.toThrow(/changed/)
    vi.spyOn(f.lifecycle, 'launch').mockRejectedValueOnce(new Error('launch failed'))
    await expect(f.service.execute(side)).rejects.toThrow('launch failed')
    expect(rollback).toHaveBeenCalledOnce()
    expect(dispose).not.toHaveBeenCalled()
    const result = await f.service.execute(side) as ForkLocation
    expect((await f.review(result.sessionId)).answers).toEqual([{ id: 'side', text: 'side answer' }])
    f.controllers.get(result.terminalId)!.state.items.push(reply('follow-up'))
    expect((await f.review(result.sessionId)).answers.map(a => a.text)).toEqual(['follow-up', 'side answer'])
    expect(dispose).toHaveBeenCalledOnce()
    await expect(f.service.execute(side)).rejects.toThrow(/changed/)
    expect(promote).toHaveBeenCalledTimes(2)
  })

  it('pins the control epoch, rejects duplicate clicks and releases failed native copies', async () => {
    const f = await setup()
    const pending = Promise.withResolvers<NativeForkResult>()
    const rollback = vi.fn(async () => {})
    f.copy.mockReturnValueOnce(pending.promise)
    const work = f.create()
    await expect(f.create()).rejects.toThrow(/already/)
    f.parent.state.controlEpoch++
    pending.resolve({ threadId: 'new-id', rollback })
    await expect(work).rejects.toThrow(/active/)
    expect(rollback).toHaveBeenCalledOnce()
    expect(f.registry.listSessions()).toHaveLength(1)
    await expect(f.create()).rejects.toThrow(/active/)
    f.parent.state.controlEpoch--
    await expect(f.create()).resolves.toMatchObject({ threadId: 'child-1' })
  })

  it('reuses a pinned starting session and resumes only after it disconnects', async () => {
    const f = await setup()
    const branch = await f.create()
    const pending = f.controllers.get(branch.terminalId)!.state
    const resume = vi.spyOn(f.lifecycle, 'resume')
    pending.connection = 'starting'
    pending.threadId = null
    await expect(f.execute('open', branch.sessionId)).resolves.toMatchObject({ terminalId: branch.terminalId })
    expect(resume).not.toHaveBeenCalled()
    pending.connection = 'disconnected'
    pending.threadId = branch.threadId
    const reopened = await f.execute('open', branch.sessionId) as ForkLocation
    expect(reopened.terminalId).not.toBe(branch.terminalId)
    expect(reopened.threadId).toBe(branch.threadId)
    expect(resume).toHaveBeenCalledOnce()
  })

  it('does not move existing relations to a replacement /new session on the same terminal', async () => {
    const f = await setup()
    const branch = await f.create()
    const childOwner = { terminalId: branch.terminalId, threadId: branch.threadId, controlEpoch: 1 }
    f.registry.noteProviderSession(owner.terminalId, 'other')
    f.parent.state.threadId = 'other'
    expect((await f.family({ ...owner, threadId: 'other' })).children).toEqual([])
    expect((await f.family(childOwner)).parent?.threadId).toBe(owner.threadId)
    await expect(f.execute('open', branch.sessionId, { ...owner, threadId: 'other' })).rejects.toThrow(/related/)
    const restored = await f.execute('open', f.source.id, childOwner) as ForkLocation
    expect(restored.threadId).toBe(owner.threadId)
    expect(restored.terminalId).not.toBe(owner.terminalId)
  })

  it('rejects invalid requests, unrelated sessions and forged replies before invoking the provider', async () => {
    const f = await setup()
    for (const value of [null, {}, { ...create, name: '\n' }, { ...create, worktree: { head: 'HEAD', branch: 'other' } },
      { ...create, point: { kind: 'reply' } }, { owner, action: 'merge', revision: { head: 'a'.repeat(40) } }])
      expect(() => validateForkRequest(value)).toThrow()
    await expect(f.service.execute({ ...create, point: { ...point, itemId: 'unknown' } })).rejects.toThrow(/completed/)
    await expect(f.execute('open', 'missing')).rejects.toThrow(/related/)
    f.parent.state.items[0].phase = 'commentary'
    await expect(f.create()).rejects.toThrow(/completed/)
    expect(f.copy).not.toHaveBeenCalled()
  })
})

describe('Janus conversation fork tools', () => {
  function chat(f: Awaited<ReturnType<typeof setup>>, selectedId?: string) {
    const controller = new AbortController()
    const confirm = vi.fn<NonNullable<Parameters<typeof forkChatTools>[0]['confirm']>>().mockResolvedValue(true)
    const authorize = vi.fn()
    const options = { forks: f.service, workspaceId: 'workspace', context: { owner, selectedId },
      signal: controller.signal, confirm, authorize }
    const [read, change] = forkChatTools(options)
    const call = async (tool: typeof read, args: object) => {
      const response = await tool.execute({ id: 'fixture', name: tool.name, arguments: args }, controller.signal)
      if (response.isError) throw new Error(response.content)
      return JSON.parse(response.content)
    }
    return { controller, options, confirm, authorize, read: (args = {}) => call(read, args),
      change: (previewId: string, action = 'merge') => call(change, { previewId, action }) }
  }
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  async function repo() {
    const f = await setup()
    git(f.cwd, 'init', '-q', '-b', 'main')
    git(f.cwd, 'config', 'user.name', 'Janus fixture')
    git(f.cwd, 'config', 'user.email', 'fixture@local')
    await writeFile(join(f.cwd, 'file.txt'), 'Initial\n')
    git(f.cwd, 'add', 'file.txt')
    git(f.cwd, 'commit', '-qm', 'base')
    const head = git(f.cwd, 'rev-parse', 'HEAD')
    const branch = await f.service.execute({ ...create, worktree: { branch: 'main', head } }) as ForkLocation
    const update = async (cwd: string, text: string) => {
      await writeFile(join(cwd, 'file.txt'), text + '\n')
      git(cwd, 'commit', '-qam', text)
    }
    await update(branch.cwd, 'New approach')
    return { f, branch, head, update, tools: chat(f) }
  }

  it('requires a local family, resolves ambiguity, and keeps a shared folder separate from a Git merge', async () => {
    const f = await setup()
    const one = await f.create()
    await f.create()
    const tools = chat(f)
    expect(() => forkChatTools({ ...tools.options, workspaceId: 'other' })).toThrow(/project/)
    expect(forkChatTools({ ...tools.options, confirm: undefined }).map(row => row.name)).toEqual(['conversation_fork_inspect'])
    const choices = await tools.read()
    expect(choices.choices).toHaveLength(2)
    expect(choices.previewId).toBeUndefined()
    await expect(tools.read({ sessionId: 'unrelated' })).rejects.toThrow(/no longer available/)
    await expect(tools.read({ path: '/other' })).rejects.toThrow()
    const selected = chat(f, one.sessionId)
    const preview = await selected.read()
    expect(preview.fork.id).toBe(one.sessionId)
    expect(JSON.stringify(preview)).not.toContain('first:answer')
    expect(await selected.change(preview.previewId)).toMatchObject({ status: 'shared' })
    expect(selected.confirm).not.toHaveBeenCalled()
    await expect(selected.change(preview.previewId, 'prefer_fork')).rejects.toThrow(/again/)
    expect(await selected.change((await selected.read()).previewId, 'prefer_fork')).toMatchObject({ status: 'preferred', gitChanged: false })
    expect((await f.family()).children[0].mainline).toBe(true)
    expect(await selected.change((await selected.read()).previewId, 'prefer_original')).toMatchObject({ status: 'preferred' })
    expect((await f.family()).current.mainline).toBe(true)
    f.parent.state.controlEpoch++
    await expect(selected.read()).rejects.toThrow(/no longer active/)
  })

  it('pins the reviewed pair, rejects old approvals and rechecks permission after confirmation', async () => {
    const { f, branch, head, update, tools: firstTurn } = await repo()
    f.parent.state.turnId = 'working'
    const busy = await firstTurn.read()
    expect(busy.git.blocker).toBe('busy')
    expect(await firstTurn.change(busy.previewId)).toEqual({ status: 'blocked', reason: 'busy' })
    expect(firstTurn.confirm).not.toHaveBeenCalled()
    f.parent.state.turnId = null
    const preview = await firstTurn.read()
    expect(preview.git).toMatchObject({ target: 'main', targetHead: head, fileCount: 1 })
    firstTurn.confirm.mockResolvedValueOnce(false)
    expect(await firstTurn.change(preview.previewId)).toEqual({ status: 'cancelled' })
    await expect(firstTurn.change(preview.previewId)).rejects.toThrow(/again/)
    expect((await firstTurn.read()).previewId).toBeUndefined()
    const tools = chat(f)
    await expect(tools.change(preview.previewId)).rejects.toThrow(/again/)
    expect(git(f.cwd, 'rev-parse', 'HEAD')).toBe(head)
    tools.confirm.mockImplementationOnce(async (action, snapshot) => {
      const prompt = forkConfirmation(action, snapshot, true)
      expect(prompt.accept).toBe('确认合并')
      expect(prompt.refs).toMatchObject({ head: preview.git.head, targetHead: head })
      await update(branch.cwd, 'Changed after inspection')
      return true
    })
    await expect(tools.change((await tools.read()).previewId)).rejects.toThrow(/changed/)
    tools.confirm.mockImplementationOnce(async () => {
      tools.authorize.mockImplementationOnce(() => { throw new Error('plan mode') })
      return true
    })
    await expect(tools.change((await tools.read()).previewId)).rejects.toThrow(/plan mode/)
    expect(git(f.cwd, 'rev-parse', 'HEAD')).toBe(head)
    expect(await tools.change((await tools.read()).previewId)).toMatchObject({ status: 'merged', pushed: false })
    expect(await readFile(join(f.cwd, 'file.txt'), 'utf8')).toBe('Changed after inspection\n')
    expect(await tools.change((await tools.read()).previewId)).toMatchObject({ status: 'blocked', reason: 'included' })
  })

  it('reports conflicts, denies unrelated aborts, and can abort only this operation after a fresh confirmation', async () => {
    const { f, update, tools } = await repo()
    await update(f.cwd, 'Other approach')
    await expect(tools.change((await tools.read()).previewId, 'abort')).rejects.toThrow(/No matching/)
    expect(tools.confirm).not.toHaveBeenCalled()
    expect(await tools.change((await tools.read()).previewId)).toMatchObject({ status: 'conflict', conflicts: ['file.txt'] })
    const conflict = await tools.read()
    expect(conflict.git.canAbort).toBe(true)
    tools.confirm.mockResolvedValueOnce(false)
    expect(await tools.change(conflict.previewId, 'abort')).toEqual({ status: 'cancelled' })
    expect((await tools.read()).git.canAbort).toBe(true)
    const nextTurn = chat(f)
    expect(await nextTurn.change((await nextTurn.read()).previewId, 'abort')).toMatchObject({ status: 'aborted' })
    expect(await readFile(join(f.cwd, 'file.txt'), 'utf8')).toBe('Other approach\n')
    expect(git(f.cwd, 'status', '--porcelain')).toBe('')
  })
})
