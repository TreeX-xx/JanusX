/** Insert the user section after project knowledge, falling back to after the persona block. */
export function injectUserMemoryContext<T extends { role: string; content: string }>(
  messages: T[],
  section: string,
): T[] {
  if (!section) return messages
  const message = { role: 'system', content: section } as T
  const projectIndex = messages.findIndex(
    (entry) => entry.role === 'system' && entry.content.includes('janus-knowledge-context'),
  )
  if (projectIndex >= 0) return [...messages.slice(0, projectIndex + 1), message, ...messages.slice(projectIndex + 1)]
  const firstConversationIndex = messages.findIndex((entry) => entry.role !== 'system')
  const insertAt = firstConversationIndex >= 0 ? firstConversationIndex : messages.length
  return [...messages.slice(0, insertAt), message, ...messages.slice(insertAt)]
}
