import { beforeEach, expect, it, vi } from 'vitest'
import { chat } from '../../../src/renderer/src/services/llm'
import { askAboutChange, attachReviewSource, useJanusGitReview, type ReviewSource } from '../../../src/renderer/src/stores/janus-git-review'

vi.mock('../../../src/renderer/src/services/llm', () => ({ chat: vi.fn() }))
vi.mock('../../../src/renderer/src/i18n', () => ({ default: { language: 'en', t: () => 'Empty response' } }))
const source: ReviewSource = { cwd: '/project', path: 'config.ts', staged: true, line: 4, patch: '+value', truncated: false, direction: () => -1, focus: vi.fn() }
const review = () => useJanusGitReview.getState()

beforeEach(() => {
  vi.resetAllMocks()
  useJanusGitReview.setState({ source: null, answer: null, dragging: false, direction: 1 })
})

it('discards a pending answer after a same-path refresh or worktree switch', async () => {
  let resolve!: (value: string) => void
  vi.mocked(chat).mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const detachOriginal = attachReviewSource(source)
  const pending = askAboutChange('Explain change')
  await askAboutChange('Duplicate request')
  expect(chat).toHaveBeenCalledTimes(1)
  const detachNew = attachReviewSource({ ...source, cwd: '/other', patch: '+updated' })
  detachOriginal()
  resolve('Previous change')
  await pending
  expect(review().source?.cwd).toBe('/other')
  expect(review().answer).toBeNull()
  detachNew()
  expect(review().source).toBeNull()
})

it('marks partial patches, surfaces provider errors, and retries with the same source', async () => {
  attachReviewSource({ ...source, patch: 'x'.repeat(32_001) })
  vi.mocked(chat).mockRejectedValueOnce(new Error('Provider unavailable')).mockResolvedValueOnce('A summary')
  await askAboutChange('Summarize')
  expect(review().answer).toMatchObject({ status: 'error', text: 'Provider unavailable' })
  await askAboutChange('Summarize')
  const payload = JSON.parse(vi.mocked(chat).mock.calls[1][0][1].content)
  expect(payload).toMatchObject({ file: source.path, version: 'index', partial: true, diff: 'x'.repeat(32_000) })
  expect(review().answer).toMatchObject({ status: 'answered', text: 'A summary' })
})
