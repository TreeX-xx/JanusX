// .agents/notes/plugins/integrations/service-integrations.md
export type CodexFigmaStatus = 'ready' | 'missing' | 'login' | 'conflict' | 'unavailable'
export type CodexFigmaAction = 'check' | 'retry' | 'connect'

export interface FigmaCapabilityContext {
  url?: string
  outline?: string
  issue?: string
}

export function findFigmaDesignLink(text: string): string | undefined {
  const match = /https:\/\/(?:www\.)?figma\.com\/(?:design|file|proto)\/[a-z0-9]+(?=[/?#\s)\]}>.,!，。！？）]|$)[^\s)\]}>，。！？）]*/i.exec(text)
  return match?.[0].replace(/[.,!]+$/, '')
}

export function hasFigmaDesignLink(text: string): boolean {
  return Boolean(findFigmaDesignLink(text))
}
