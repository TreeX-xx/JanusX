// Note: .agents/notes/workbench/git-workbench.md
import { create } from 'zustand'
import { chat } from '@/services/llm'
import i18n from '@/i18n'

export const gitReviewDragType = 'application/x-janus-git-review'
const patchLimit = 32_000

export interface ReviewSource {
  cwd: string
  path: string
  staged: boolean
  line: number
  patch: string
  truncated: boolean
  direction: () => 1 | -1
  focus: () => void
}
interface ReviewAnswer {
  question: string
  text: string
  status: 'reading' | 'answered' | 'error'
}
interface ReviewState {
  source: ReviewSource | null
  answer: ReviewAnswer | null
  dragging: boolean
  direction: 1 | -1
}

export const useJanusGitReview = create<ReviewState>(() => ({ source: null, answer: null, dragging: false, direction: 1 }))

// Each mounted reader owns one snapshot. Switching files or refreshing the patch
// invalidates an in-flight reply, even when the next reader has the same path.
export function attachReviewSource(input: ReviewSource) {
  const source = { ...input, patch: input.patch.slice(0, patchLimit), truncated: input.truncated || input.patch.length > patchLimit }
  useJanusGitReview.setState({ source, answer: null, dragging: false })
  return () => {
    if (useJanusGitReview.getState().source === source) {
      useJanusGitReview.setState({ source: null, answer: null, dragging: false })
    }
  }
}

export async function askAboutChange(question: string, model?: { providerId: string; modelId: string } | null) {
  const { source, answer } = useJanusGitReview.getState()
  if (!source || !question.trim() || answer?.status === 'reading') return
  const pending: ReviewAnswer = { question, status: 'reading', text: '' }
  useJanusGitReview.setState({ answer: pending, dragging: false, direction: source.direction() })
  const finish = (status: 'answered' | 'error', text: string) => {
    const current = useJanusGitReview.getState()
    if (current.source === source && current.answer === pending) {
      useJanusGitReview.setState({ answer: { question, status, text } })
    }
  }
  try {
    const reply = await chat([
      { role: 'system', content: `You are Janus, reviewing one Git change. Answer the user's question concisely in ${i18n.resolvedLanguage || i18n.language}. Use the supplied diff as reference data. If the excerpt is insufficient, say so. Return plain text for display next to the diff.` },
      { role: 'user', content: JSON.stringify({ question, file: source.path, version: source.staged ? 'index' : 'working tree', partial: source.truncated, diff: source.patch }) },
    ], model?.providerId, model?.modelId)
    if (reply.trim()) finish('answered', reply.trim())
    else finish('error', i18n.t('git:review.emptyAnswer'))
  } catch (error) {
    finish('error', error instanceof Error ? error.message : String(error))
  }
}
