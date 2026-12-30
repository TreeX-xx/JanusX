// weave:agent-superagent-tool-preview — below this width the preview and conversation alternate.
export const SUPERAGENT_PREVIEW_MIN_WIDTH = 760

export function isCompactSuperAgentPreview() {
  return typeof document !== 'undefined' && !!document.querySelector('[data-companion-compact="true"]')
}
