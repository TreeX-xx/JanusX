// weave:workbench-conversation-fork
import { CodexManagedTransport, type CodexRpc } from './codex-managed-transport'
import { codexLoopbackEnv, resolveCodexServerBinary } from './codex-conversation'
import { quoteHeader, quoteLimit } from './fork-quotes'
import { forkProblem, type ForkExchange } from '../../shared/conversation-fork'
import type { NativeLaunch } from './native-conversation'
import type { NativeForkResult, NativeForkTarget } from './native-side-chat'

type Client = Pick<CodexManagedTransport, 'call'>

/** The TUI must not switch threads when a fork is being prepared. */
export async function forkCodexReply(launch: NativeLaunch, parentId: string, turnId: string, target: NativeForkTarget, itemId: string) {
  const transport = new CodexManagedTransport(message => {
    if (message.id != null && message.method)
      transport.send({ id: message.id, error: { code: -32601, message: 'Interaction unavailable during fork.' } })
  }, () => {})
  try {
    await transport.start({ ...launch, command: resolveCodexServerBinary(launch.command),
      args: launch.args.filter(arg => arg !== '--no-daemon'), env: codexLoopbackEnv(launch.env) })
    return await persistCodexFork(transport, parentId, turnId, target, undefined, itemId)
  } finally {
    await transport.stop()
  }
}

/** An ephemeral thread cannot be resumed. Only on promotion, fork its original
 * boundary and add completed exchanges as quoted context, never replay a turn. */
export async function persistCodexFork(client: Client, parentId: string, boundary: string | undefined,
  target: NativeForkTarget, exchanges?: readonly ForkExchange[], itemId?: string): Promise<NativeForkResult> {
  if (!boundary && !exchanges?.length) throw new Error('Missing Codex fork boundary.')
  const reference = exchanges?.length ? JSON.stringify(exchanges) : undefined
  if (reference && reference.length + quoteHeader(parentId).length > quoteLimit) throw forkProblem('largeSide', 'This side conversation is too large to transfer intact.')
  // No override of the user's normal tools, sandbox or approvals from the temporary read-only session.
  const options = { cwd: target.cwd, ephemeral: false }
  const { thread } = boundary ? await client.call('thread/fork', {
    ...options, threadId: parentId, lastTurnId: boundary, excludeTurns: true, deferGoalContinuation: true,
  }) : await client.call('thread/start', options)
  const id = thread?.id
  if (typeof id !== 'string' || !id || id === parentId || thread.ephemeral || thread.attachedToThreadId)
    throw new Error('Codex did not confirm an independent persistent fork.')
  try {
    let sourceExcerpt: string | undefined
    if (boundary) {
      // Older servers may accept lastTurnId but ignore it. Never open an overlong copy.
      const { data } = await client.call('thread/turns/list', { threadId: id, limit: 1 })
      const last: CodexRpc | undefined = data?.[0]
      const reply = itemId && last?.items?.find((item: CodexRpc) =>
        item.type === 'agentMessage' && item.phase !== 'commentary' && boundary + ':' + item.id === itemId)
      if (last?.id !== boundary || last.status !== 'completed' || (itemId && !reply))
        throw forkProblem('pointChanged', 'Codex could not confirm the selected completed turn.')
      if (typeof reply?.text === 'string') sourceExcerpt = reply.text.slice(0, 240)
    }
    if (reference) {
      await client.call('thread/inject_items', { threadId: id, items: [
        { type: 'message', role: 'user', content: [{ type: 'input_text', text: quoteHeader(id) + reference }] },
      ] })
    }
    await client.call('thread/name/set', { threadId: id, name: target.name }).catch(() => {})
    return { threadId: id, transcriptPath: thread.path ?? undefined, boundary, sourceExcerpt, quoted: Boolean(reference) }
  } catch (error) {
    await client.call('thread/unsubscribe', { threadId: id }).catch(() => {})
    await client.call('thread/archive', { threadId: id }).catch(() => {})
    throw error
  }
}
