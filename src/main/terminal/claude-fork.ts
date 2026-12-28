// weave:workbench-conversation-fork
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import type { ConversationItem } from '../../shared/conversation-display'
import { forkProblem } from '../../shared/conversation-fork'
import { prepareSessionRecovery } from '../sessions/session-recovery'
import { kernelMessagesFromRecords, parseJsonLine } from '../sessions/transcript-kernel'
import { readTranscriptLines } from '../sessions/transcript-snapshot'
import type { NativeForkResult, NativeForkTarget } from './native-side-chat'
import { runSideChatProcess } from './side-chat-process'

export interface ClaudeForkLaunch {
  binary: string
  cwd: string
  env: NodeJS.ProcessEnv
  configDir: string
  settings: string
}

export async function claudeTranscript(launch: ClaudeForkLaunch, id: string, cwd = launch.cwd) {
  return (await prepareSessionRecovery({ engine: 'claude', providerSessionId: id, cwd },
    { env: { ...launch.env, CLAUDE_CONFIG_DIR: launch.configDir } })).transcriptPath
}

/** Claude's live turn IDs are not transcript UUIDs. A restored turn has an
 * absolute transcript index. For live replies require unambiguous evidence. */
export async function claudeReplyBoundary(path: string, item: ConversationItem): Promise<string> {
  const index = /^history:(\d+)$/.exec(item.turnId)
  const matches = new Set<string>()
  let turn = -1
  let excerpt = ''
  const { dropped } = await readTranscriptLines(path, 0, (await stat(path)).size, line => {
    const row = parseJsonLine(line.toString('utf8'))
    if (!row) return
    for (const message of kernelMessagesFromRecords([row], 'claude')) {
      if (message.role === 'user') { turn++; excerpt = ''; continue }
      if (turn === -1) turn = 0
      if (excerpt.length < 32_000) excerpt = (excerpt ? excerpt + '\n' + message.text : message.text).slice(0, 32_000)
      if ((row.message as { stop_reason?: string })?.stop_reason !== 'end_turn' || row.isApiErrorMessage ||
          typeof row.uuid !== 'string') continue
      const shown = item.text.trim()
      if (!shown) continue
      if (index) {
        if (turn === Number(index[1]) && excerpt.trim() === shown) matches.add(row.uuid)
      } else {
        if (item.receivedAt && message.timestamp && Date.parse(message.timestamp) < item.receivedAt - 5000) continue
        if (message.text === shown || (item.truncated && message.text.startsWith(shown))) matches.add(row.uuid)
      }
    }
  })
  if (matches.size !== 1 || dropped && index) throw forkProblem('pointChanged', 'Claude could not uniquely locate this completed reply.')
  return [...matches][0]
}

export async function forkClaudeReply(launch: ClaudeForkLaunch, parentId: string, item: ConversationItem, target: NativeForkTarget) {
  const boundary = await claudeReplyBoundary(await claudeTranscript(launch, parentId), item)
  return forkClaudeAt(launch, parentId, boundary, target)
}

export async function forkClaudeAt(launch: ClaudeForkLaunch, parentId: string, boundary: string,
  target: NativeForkTarget): Promise<NativeForkResult> {
  const id = randomUUID()
  // An empty print invocation does not persist a fork. Use the native local
  // rename command to materialize it without sending a model turn.
  let named = false
  const input = JSON.stringify({ type: 'user', session_id: '', parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'text', text: '/rename ' + target.name }] } }) + '\n'
  const signal = AbortSignal.timeout(30_000)
  await runSideChatProcess(launch.binary, ['--print', '--input-format', 'stream-json', '--output-format', 'stream-json',
    '--verbose', '--tools', '', '--strict-mcp-config', '--settings', launch.settings, '--resume', parentId,
    '--resume-session-at', boundary, '--fork-session', '--session-id', id], target.cwd, launch.env, signal, frame => {
    if (frame.session_id === id && frame.type === 'system' && frame.subtype === 'session_title_changed') named = true
    if (frame.type === 'result' && frame.is_error) throw new Error('Claude could not create this fork.')
  }, input)
  signal.throwIfAborted()
  if (!named) throw new Error('Claude did not confirm the new session.')
  const transcriptPath = await claudeTranscript(launch, id, target.cwd)
  return { threadId: id, transcriptPath, boundary: await claudeHistoryBoundary(transcriptPath, boundary) }
}

/** Match the absolute ID used by ClaudeConversation.loadResumedHistory so
 * Review never proposes inherited answers as new contributions. */
export async function claudeHistoryBoundary(path: string, expected: string) {
  let copied: unknown
  let turn = -1
  let completed = -1
  await readTranscriptLines(path, 0, (await stat(path)).size, line => {
    const row = parseJsonLine(line.toString('utf8'))
    if (!row) return
    for (const message of kernelMessagesFromRecords([row], 'claude')) {
      if (message.role === 'user') turn++
      else if (turn < 0) turn = 0
    }
    if (row.type === 'assistant' && !row.isSidechain) { copied = row.uuid; completed = turn }
  })
  if (copied !== expected || completed < 0) throw forkProblem('pointChanged', 'Claude did not preserve the selected reply boundary.')
  return 'history:' + completed
}
