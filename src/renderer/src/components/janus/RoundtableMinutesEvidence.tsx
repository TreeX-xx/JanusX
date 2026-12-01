import { useLayoutEffect, useRef } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { AgentResultCard, RoundtableFact, RoundtableState } from '../../../../shared/roundtable/events'
import { canAdopt, roundOf } from './roundtableSession'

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

export function RoundtableMinutesEvidence({ state, busy, onAdopt, onSource }: {
  state: RoundtableState; busy: boolean; onAdopt(id: string): void; onSource(fact: RoundtableFact): void
}) {
  const { t } = useI18n('janus')
  const pendingFocus = useRef<string | null>(null)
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
  return <div className="rt-minute-sheet">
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
  </div>
}
