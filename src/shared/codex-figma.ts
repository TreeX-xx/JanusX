// .agents/notes/workbench/service-integrations.md
export type CodexFigmaStatus = 'ready' | 'missing' | 'login' | 'conflict' | 'unavailable'
export type CodexFigmaAction = 'check' | 'retry' | 'connect'

export function hasFigmaDesignLink(text: string): boolean {
  return /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/[a-z0-9]+(?=[/?#\s)\]}>.,!，。！？）]|$)/i.test(text)
}
