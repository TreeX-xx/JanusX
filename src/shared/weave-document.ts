// weave:agent-superagent-project-knowledge
export type WeaveDocumentKind = 'idea' | 'draft' | 'decision' | 'requirement'
export interface WeaveReceipt { title: string; path: string; root: string }

export interface WeaveChange extends WeaveReceipt {
  ref: string
  previous?: string
  stage: 'active' | 'paused' | 'done' | 'cancelled' | 'pass' | 'fail' | WeaveDocumentKind | 'topic'
  detail: string
  document?: { action: 'create' | 'append' | 'replace'; text: string }
}

// Only the host can attach this review to a pending question. The model never receives the preview token.
export interface WeaveApproval extends WeaveChange {
  header: string
  accept: string
  label: string
}

export function isWeaveDocumentPath(path: string) {
  return /^\.weave\/(?:[^/\\:\x00-\x1f]+\/)*[^/\\:\x00-\x1f]+\.md$/.test(path) &&
    !path.split('/').some(part => part === '.' || part === '..' || part === 'assets') && !path.endsWith('/module.md')
}
