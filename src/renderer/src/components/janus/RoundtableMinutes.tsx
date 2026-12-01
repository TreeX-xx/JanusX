import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { AgentResultCard, RoundtableFact, RoundtableState } from '../../../../shared/roundtable/events'
import { buildRoundtableFilename, copyTextToClipboard, fetchRoundtableMarkdown, saveMarkdownViaDialog, withDraftWatermark } from './roundtableExport'
import { canAdopt, meetingTopic, roundOf, save, saved } from './roundtableSession'
const RoundtableArtifactCard = lazy(() => import('./RoundtableArtifactCard').then(module => ({ default: module.RoundtableArtifactCard })))

function sectionOf(fact: RoundtableFact, card?: AgentResultCard) {
  if (fact.kind === 'question') return fact.status === 'resolved' ? 'answered' : 'pending'
  if (fact.kind === 'risk' || fact.status === 'concern') return 'risks'
  if (fact.kind === 'action') return 'actions'
  if (fact.status === 'confirmed' && (fact.kind === 'decision' || fact.kind === 'solution')) return 'decisions'
  if (card?.role === 'host') return 'hostRecord'
  if (card?.repliesTo?.length) return 'replies'
  if (fact.kind === 'requirement') return 'requirements'
  if (canAdopt(fact)) return 'proposals'
  return 'evidence'
}

export function RoundtableMinutes({ scrollKey, state, busy, onAdopt, onSource, onFinish, onNewTopic }: {
  scrollKey: string; state: RoundtableState; busy: boolean; onAdopt(id: string): void; onSource(fact: RoundtableFact): void; onFinish(): void; onNewTopic(): void
}) {
  const { t } = useI18n('janus')
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [notes, setNotes] = useState(false)
  const pendingFocus = useRef<string | null>(null)
  const reader = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (reader.current) reader.current.scrollTop = Number(saved(scrollKey)) || 0
  }, [scrollKey])
  const final = state.phase === 'ended'
  const adopted = new Map(state.adoptions?.map(item => [item.factId, item]))
  const sourceCards = new Map(state.cards.map(card => ['fact-' + card.id, card]))
  const facts = state.facts.filter(fact => fact.status !== 'rejected' || adopted.has(fact.id)).map(fact => {
    const decision = adopted.get(fact.id)
    return decision ? { ...fact, content: decision.content, sourceEventIds: decision.sourceEventIds } : fact
  })
  const latest = state.hostDrafts?.at(-1)
  useLayoutEffect(() => {
    const factId = pendingFocus.current
    if (!factId || !state.adoptions?.some(item => item.factId === factId)) return
    pendingFocus.current = null
    const row = document.getElementById('rt-fact-' + factId)
    if (row && (document.activeElement === document.body || row.contains(document.activeElement))) {
      row.scrollIntoView({ block: 'nearest' })
      row.focus({ preventScroll: true })
    }
  }, [state.adoptions])
  const exportRecord = async (copy: boolean) => {
    if (!state.sessionId || exporting) return
    setExporting(true)
    try {
      const raw = await fetchRoundtableMarkdown(state.sessionId)
      const text = final ? raw : withDraftWatermark(raw, state.roundNumber)
      if (copy) { await copyTextToClipboard(text); setNotice('copied') }
      else setNotice(await saveMarkdownViaDialog(buildRoundtableFilename({ ...state, userInput: meetingTopic(state) }), text))
    } catch { setNotice('failed') }
    finally { setExporting(false) }
  }
  const row = (fact: RoundtableFact) => {
    const card = sourceCards.get(fact.id)
    const origin = fact.roundNumber ?? (card && roundOf(card.roundId))
    return <li key={fact.id} id={'rt-fact-' + fact.id} tabIndex={-1}>
      <span dir="auto">{fact.content}</span>
      <div className="rt-row-actions">
        {state.roundNumber > 1 && origin !== undefined && origin > 0 && <small>{t('room.round', { count: origin })}</small>}
        {!!fact.sourceEventIds.length && <button onClick={() => onSource(fact)}>{t('room.source')} <ExternalLink size={11} /></button>}
        {adopted.has(fact.id) ? <small><Check size={13} />{t('room.adopted')}</small>
          : canAdopt(fact) && window.electron.roundtable?.adopt && <button disabled={busy || state.phase === 'running'} onClick={() => {
            pendingFocus.current = fact.id
            onAdopt(fact.id)
          }}>{t('room.adopt')}</button>}
      </div>
    </li>
  }
  return <div className="rt-paper" ref={reader} onScroll={event => save(scrollKey, String(event.currentTarget.scrollTop))} aria-label={t('room.minutes')}>
    <header><small>{t(final ? 'room.final' : 'room.draft')} · {t(state.roundNumber === 1 ? 'room.singleRound' : 'room.totalRounds', { count: state.roundNumber })}</small>
      <h2>{t('room.minutesTitle')}</h2><p dir="auto">{meetingTopic(state)}</p></header>
    <div className="rt-minute-sheet">
    {['adopted', 'proposals', 'pending', 'risks', 'replies', 'decisions', 'actions', 'evidence', 'requirements', 'answered', 'hostRecord'].map(section => {
      const items = facts.filter(fact => (adopted.has(fact.id) ? 'adopted' : sectionOf(fact, sourceCards.get(fact.id))) === section)
      return items.length > 0 && <section key={section}><h3>{t('room.sections.' + section)}</h3><ul>{items.map(row)}</ul></section>
    })}
    {!!latest?.conflicts.length && <section><h3>{t('room.sections.conflicts')}</h3><ul>{latest.conflicts.map(item => <li key={item.id}>
      {item.topic}<div className="rt-row-actions">{item.basis && <small>{t('room.' + item.basis)}</small>}
        {item.factIds.map((id, index) => {
          const fact = facts.find(entry => entry.id === id)
          return fact && <button key={id} onClick={() => onSource(fact)}>{t('room.source')} {index + 1} ↗</button>
        })}
      </div>
    </li>)}</ul></section>}
    {facts.length === 0 && <p>{t('room.noMinutes')}</p>}
    {latest?.conclusion && <details className="rt-synthesis" open={final || undefined}>
      <summary>{t('room.hostSummary')}</summary><p className="rt-conclusion" dir="auto">{latest.conclusion}</p>
    </details>}
    </div>
    <footer>
      <button disabled={busy || state.phase === 'running'} onClick={final ? onNewTopic : onFinish}>{t(final ? 'room.newTopic' : 'room.finish')}</button>
      <button disabled={exporting || state.phase === 'running'} onClick={() => void exportRecord(false)}>{t('roundtable.export.actionTitle')}</button>
      <button disabled={exporting} onClick={() => void exportRecord(true)}>{t('roundtable.export.copy')}</button>
      {state.sessionId && facts.length > 0 && <button aria-expanded={notes} onClick={() => setNotes(!notes)}>{t('room.notes')}</button>}
      {notice && <span role="status">{t('roundtable.export.' + notice)}</span>}
    </footer>
    {notes && state.sessionId && <Suspense fallback={<p role="status">{t('room.loading')}</p>}><RoundtableArtifactCard sessionId={state.sessionId} facts={state.facts} roundNumber={state.roundNumber} cwd={state.workspaceResources[0]?.workspacePath ?? null} /></Suspense>}
  </div>
}
