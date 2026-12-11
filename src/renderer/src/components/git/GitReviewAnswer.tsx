import { prefersReducedMotion } from '@/lib/motion-preference'
import { useRef, type DragEvent } from 'react'
import { useAnimatedOpen } from '../shared/CardFrame'
import { CornerRightUp, RotateCcw, X } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { askAboutChange, gitReviewDragType, useJanusGitReview } from '@/stores/janus-git-review'
import styles from './GitReviewAnswer.module.css'

export function dragReview(event: DragEvent<HTMLElement>) {
  const { source, answer } = useJanusGitReview.getState()
  if (!source || answer?.status === 'reading') return
  event.dataTransfer.setData(gitReviewDragType, source.path)
  event.dataTransfer.effectAllowed = 'copy'
  useJanusGitReview.setState({ dragging: true, direction: source.direction() })
}

export function endReviewDrag() {
  useJanusGitReview.setState({ dragging: false })
}

function animateHandoff(from: HTMLElement) {
  const face = document.querySelector('.janus-island[data-stage="collapsed"] .janus-companion')
  if (!face || prefersReducedMotion()) return
  const start = from.getBoundingClientRect()
  const end = face.getBoundingClientRect()
  const x = start.left + start.width / 2
  const y = start.top + start.height / 2
  const dx = end.left + end.width / 2 - x
  const dy = end.top + end.height / 2 - y
  const slip = document.createElement('span')
  slip.className = styles.slip
  slip.textContent = '±'
  slip.setAttribute('aria-hidden', 'true')
  slip.style.left = x + 'px'
  slip.style.top = y + 'px'
  document.body.appendChild(slip)
  const animation = slip.animate([
    { transform: 'scale(.85)', opacity: 0 },
    { transform: `translate(${dx * .24}px, ${dy * .5}px)`, opacity: 1, offset: .35 },
    { transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 0 },
  ], { duration: 420, easing: 'cubic-bezier(.22,.7,.35,1)' })
  animation.finished.then(() => slip.remove(), () => slip.remove())
}

export function GitReviewHandoff() {
  const { t } = useI18n('git')
  const source = useJanusGitReview(state => state.source)
  const busy = useJanusGitReview(state => state.answer?.status === 'reading')
  return <button type="button" className={styles.handoff} disabled={!source || busy} draggable={Boolean(source) && !busy}
    title={t('review.drag')} aria-label={t('review.handoff')} onClick={event => {
      animateHandoff(event.currentTarget)
      void askAboutChange(t('review.explain'))
    }} onDragStart={dragReview} onDragEnd={endReviewDrag}>
    <CornerRightUp size={14} /><span>{t('review.handoff')}</span>
  </button>
}

export function GitReviewAnswer({ onLocate }: { onLocate: () => void }) {
  const { t } = useI18n('git')
  const answer = useJanusGitReview(state => state.answer)
  const source = useJanusGitReview(state => state.source)
  const motion = useAnimatedOpen(Boolean(answer), 160)
  const lastAnswer = useRef(answer)
  if (answer) lastAnswer.current = answer
  const record = answer ?? lastAnswer.current
  if (!motion.rendered || !record || !source) return null
  return <aside data-visible={motion.visible && Boolean(answer)} aria-hidden={!answer} {...(!answer ? { inert: '' } : {})} className={styles.answer} aria-label={t('review.answer')} aria-busy={record.status === 'reading'}>
    <header><i aria-hidden="true" /><strong>Janus</strong><span>{record.question}</span>
      <button type="button" aria-label={t('review.dismiss')} onClick={() => useJanusGitReview.setState({ answer: null })}><X size={13} /></button></header>
    <p role={record.status === 'error' ? 'alert' : 'status'}>{record.status === 'reading' ? t('review.reading') : record.text}</p>
    {source.truncated && <small className={styles.partial}>{t('review.partial')}</small>}
    {record.status === 'answered' && <button type="button" className={styles.reference} onClick={onLocate}
      title={t('review.locate')}><span>{source.path.split('/').pop()}:{source.line}</span><CornerRightUp size={12} /></button>}
    {record.status === 'error' && <button type="button" className={styles.retry} onClick={() => void askAboutChange(record.question)}><RotateCcw size={12} />{t('retry')}</button>}
  </aside>
}
