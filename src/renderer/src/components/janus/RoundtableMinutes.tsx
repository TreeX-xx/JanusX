import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { MarkdownContent } from '../chat/ChatContent'
import { RoundtableWorkspaces } from './RoundtableWorkspaces'
import { minutesMarkdown, minutesNeedRevision, projectRoundtableMinutes } from '../../../../shared/roundtable/minutes'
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
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const pendingFocus = useRef<string | null>(null)
  const reader = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (reader.current) reader.current.scrollTop = Number(saved(scrollKey)) || 0
  }, [scrollKey])
  const documentCopy = projectRoundtableMinutes(state)
  const ended = state.phase === 'ended'
  const final = ended && !minutesNeedRevision(state)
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
  const exportText = async (action: 'copy' | 'save' | 'record') => {
    if (!state.sessionId || exporting || (action !== 'record' && !documentCopy)) return
    setExporting(true)
    try {
      if (action === 'record') {
        const filename = buildRoundtableFilename({ ...state, userInput: meetingTopic(state) }).replace(/\.md$/, '-record.md')
        const raw = await fetchRoundtableMarkdown(state.sessionId)
        setNotice(await saveMarkdownViaDialog(filename, ended ? raw : withDraftWatermark(raw, state.roundNumber)))
      } else if (documentCopy) {
        const markdown = minutesMarkdown(documentCopy)
        if (action === 'copy') {
          await copyTextToClipboard(markdown)
          setNotice('copied')
        } else {
          const filename = buildRoundtableFilename({ userInput: documentCopy.title, roundNumber: documentCopy.roundNumber, phase: final ? 'ended' : 'awaiting-user' })
          setNotice(await saveMarkdownViaDialog(filename, markdown))
        }
      }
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
    <header>
      <div className="rt-meeting-meta">
        <small>{t('room.minutesTitle')} · {t(final ? 'room.final' : 'room.draft')}
          {documentCopy && documentCopy.roundNumber < state.roundNumber && ' · ' + t('room.throughRound', { count: documentCopy.roundNumber })}</small>
        <RoundtableWorkspaces resources={state.workspaceResources} />
      </div>
      <h2 dir="auto">{documentCopy?.title || meetingTopic(state)}</h2>
    </header>
    {documentCopy ? <article className="rt-document" aria-label={t('room.documentBody')} dir="auto">
      <MarkdownContent content={documentCopy.body} variant="conversation" />
    </article> : <p className="rt-document-empty" role="status">{t(ended ? 'room.noDocument' : 'room.preparingDocument')}</p>}
    <footer>
      <button disabled={exporting || !documentCopy} onClick={() => void exportText('copy')}>{t('room.copyDocument')}</button>
      <button disabled={exporting || !documentCopy} onClick={() => void exportText('save')}>{t('room.saveDocument')}</button>
      <button disabled={busy || state.phase === 'running'} onClick={final ? onNewTopic : onFinish}>{t(final ? 'room.newTopic' : ended ? 'room.reviseDocument' : 'room.finish')}</button>
      {notice && <span role="status">{t('roundtable.export.' + notice)}</span>}
    </footer>
    <details className="rt-minute-evidence" onToggle={event => setSourcesOpen(event.currentTarget.open)}><summary>{t('room.documentSources')}</summary>
    {sourcesOpen && <><div className="rt-minute-sheet">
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
    <div className="rt-evidence-actions">
      {state.sessionId && facts.length > 0 && <button aria-expanded={notes} onClick={() => setNotes(!notes)}>{t('room.notes')}</button>}
      <button disabled={exporting || state.phase === 'running'} onClick={() => void exportText('record')}>{t('room.exportRecord')}</button>
    </div>
    {notes && state.sessionId && <Suspense fallback={<p role="status">{t('room.loading')}</p>}><RoundtableArtifactCard sessionId={state.sessionId} facts={state.facts} roundNumber={state.roundNumber} cwd={state.workspaceResources[0]?.workspacePath ?? null} /></Suspense>}
    </>}
    </details>
  </div>
}
