import type { ConversationItem } from './conversation-display'
import { browserCompletionTitle } from './codex-browser-completion'
import { groupWorkOutput, summarizeWork } from './work-output'

export function isFinalAnswer(item: ConversationItem) {
  return item.type === 'agentMessage' && item.phase === 'final_answer' && item.status === 'completed' && !!item.text.trim()
}

export function isProgressMessage(item: ConversationItem) {
  return item.type === 'agentMessage' && item.phase === 'commentary' && item.status === 'completed' &&
    !item.images?.length && !browserCompletionTitle(item.text)
}

export function conversationOutputGroups(items: ConversationItem[], activeTurnId: string | null, foldProgress = false) {
  return groupWorkOutput(items,
    item => !item.images?.length && (item.type === 'agentMessage'
      ? foldProgress && isProgressMessage(item)
      : !['userMessage', 'imageGeneration', 'error', 'turnError'].includes(item.type)),
    item => item.turnId,
  ).map(group => {
    // Prefer work still running over a newer operation that already finished.
    const operations = group.items.filter(item => item.type !== 'reasoning' && item.type !== 'agentMessage')
    const latest = group.process ? [...operations].reverse().find(item => item.status === 'inProgress') ?? operations.at(-1) : undefined
    const preview = latest?.activity || (latest?.type === 'commandExecution' ? latest.text.split('\n')[0].replace(/\s+/g, ' ').slice(0, 240)
      : latest?.files?.map(file => file.path).join(', ').slice(0, 240))
    const summary = summarizeWork(group.items)
    for (const item of group.items) if (item.archivedCount) summary.count += item.archivedCount - 1
    // Folding earlier commentary into the work log should not reset an open tool group.
    const key = group.items.find(item => item.type !== 'agentMessage')?.id ?? group.items[0].id
    return { ...group, key,
      activity: preview ? { text: preview, kind: latest?.archivedCount ? undefined : latest?.type, running: latest?.status === 'inProgress',
        startedAt: latest?.status === 'inProgress' ? latest.receivedAt : undefined } : undefined,
      summary,
      settled: group.process && activeTurnId !== group.items[0].turnId && group.items.every(item => item.status === 'completed' && !item.truncated),
    }
  })
}
