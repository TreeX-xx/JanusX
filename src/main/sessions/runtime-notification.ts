// Note: runtime messages and quoted text cannot establish personal habits — see .agents/notes/knowledge/requirements/memory-noise-progress-audit.md

/** Match only the complete, known task envelope; mentioning a tag is ordinary text. */
export const TASK_NOTIFICATION = /<task-notification>\s*<task-id>[^<>]+<\/task-id>\s*(?:<tool-use-id>[^<>]+<\/tool-use-id>\s*)?(?:<output-file>[^<>]+<\/output-file>\s*)?<status>(?:completed|failed|killed|cancelled)<\/status>\s*<summary>[^<>]+<\/summary>\s*<\/task-notification>/g

export function isRuntimeNotification(content: string): boolean {
  return content.trim().length > 0 && content.replace(TASK_NOTIFICATION, '').trim().length === 0
}
