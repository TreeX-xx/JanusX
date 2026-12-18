import type { ConversationItem } from './conversation-display'

export interface ConversationChangedFile {
  path: string
  patches: string[]
  additions: number
  deletions: number
  countsKnown: boolean
}

// Only unified hunks have reliable line semantics across providers.
export function countConversationPatch(diff: string) {
  let additions = 0, deletions = 0
  let inHunk = false, hasHunk = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@ ')) { inHunk = true; hasHunk = true; continue }
    if (line.startsWith('diff ')) { inHunk = false; continue }
    if (!inHunk) continue
    if (line.startsWith('+')) additions++
    if (line.startsWith('-')) deletions++
  }
  return { additions, deletions, hasHunk }
}

// turn-local receipts, not working-tree diff — weave:workbench-conversation-native-chat
export function conversationFileChanges(items: ConversationItem[]) {
  const turns = new Map<string, { files: ConversationChangedFile[]; incomplete: boolean }>()
  for (const item of items) {
    if (item.type !== 'fileChange' || item.status !== 'completed' || !item.files?.length) continue
    let turn = turns.get(item.turnId)
    if (!turn) { turn = { files: [], incomplete: false }; turns.set(item.turnId, turn) }
    turn.incomplete ||= !!item.truncated
    for (const receipt of item.files) {
      let file = turn.files.find(file => file.path === receipt.path)
      if (!file) {
        file = { path: receipt.path, patches: [], additions: 0, deletions: 0, countsKnown: true }
        turn.files.push(file)
      }
      file.patches.push(receipt.diff)
      const { additions, deletions, hasHunk } = countConversationPatch(receipt.diff)
      file.additions += additions
      file.deletions += deletions
      file.countsKnown &&= hasHunk && !item.truncated
    }
  }
  return turns
}
