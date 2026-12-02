import { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { MarkdownContent } from '../chat/ChatContent'
import tabStyles from '../ui/TabStrip.module.css'
import { minutesForDelivery, minutesMarkdown, minutesNeedRevision } from '../../../../shared/roundtable/minutes'
import type { RoundtableFact, RoundtableState } from '../../../../shared/roundtable/events'
import { RoundtableMinutesEvidence } from './RoundtableMinutesEvidence'
import { buildRoundtableFilename, copyTextToClipboard, fetchRoundtableMarkdown, saveMarkdownViaDialog, withDraftWatermark } from './roundtableExport'
import { meetingTopic, save, saved } from './roundtableSession'

const RoundtableArtifactCard = lazy(() => import('./RoundtableArtifactCard').then(module => ({ default: module.RoundtableArtifactCard })))
const tabs = ['document', 'sources'] as const
type MinutesTab = typeof tabs[number]

export function RoundtableMinutes({ scrollKey, state, busy, onAdopt, onSource, onFinish, onNewTopic }: {
  scrollKey: string; state: RoundtableState; busy: boolean; onAdopt(id: string): void; onSource(fact: RoundtableFact): boolean; onFinish(): void; onNewTopic(): void
}) {
  const { t, currentLanguage } = useI18n('janus')
  const id = useId()
  const [tab, setTab] = useState<MinutesTab>('document')
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [notes, setNotes] = useState(false)
  const [unlinked, setUnlinked] = useState<RoundtableFact | null>(null)
  const documentReader = useRef<HTMLDivElement>(null)
  const sourcesReader = useRef<HTMLDivElement>(null)
  const documentCopy = minutesForDelivery(state, currentLanguage)
  const hasDocument = !!documentCopy
  const sourcesKey = scrollKey + '.sources'
  useLayoutEffect(() => {
    const reader = tab === 'document' ? documentReader.current : sourcesReader.current
    if (reader) reader.scrollTop = Number(saved(tab === 'document' ? scrollKey : sourcesKey)) || 0
  }, [tab, scrollKey, sourcesKey, hasDocument])
  const ended = state.phase === 'ended'
  const final = ended && !minutesNeedRevision(state)
  const chooseTab = (next: MinutesTab) => {
    if (next === tab) return
    const reader = tab === 'document' ? documentReader.current : sourcesReader.current
    if (reader) save(tab === 'document' ? scrollKey : sourcesKey, String(reader.scrollTop))
    setTab(next)
    setNotice('')
  }
  const showSource = (fact: RoundtableFact) => {
    const linked = onSource(fact)
    setUnlinked(linked ? null : fact)
    if (!linked) sourcesReader.current?.scrollTo({ top: 0 })
  }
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
  return <div className="rt-paper" aria-label={t('room.minutes')}>
    <header>
      <small>{t('room.minutesTitle')} · {t(final ? 'room.final' : 'room.draft')}
        {documentCopy && documentCopy.roundNumber < state.roundNumber && ' · ' + t('room.throughRound', { count: documentCopy.roundNumber })}</small>
      <div className="rt-minutes-tabs" role="tablist" aria-label={t('room.minutesTitle')} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next = event.key === 'Home' ? 'document' : event.key === 'End' ? 'sources' : tab === 'document' ? 'sources' : 'document'
        chooseTab(next)
        document.getElementById(id + '-tab-' + next)?.focus({ preventScroll: true })
      }}>
        {tabs.map(key => <button key={key} id={id + '-tab-' + key} className={tabStyles.tab} type="button" role="tab"
          aria-selected={tab === key} aria-controls={id + '-panel-' + key} tabIndex={tab === key ? 0 : -1}
          onClick={() => chooseTab(key)}>{t(key === 'document' ? 'room.documentBody' : 'room.documentSources')}</button>)}
      </div>
    </header>
    <div ref={documentReader} className="rt-minute-page" id={id + '-panel-document'} role="tabpanel" tabIndex={0}
      aria-labelledby={id + '-tab-document'} hidden={tab !== 'document'}
      onScroll={event => { if (tab === 'document') save(scrollKey, String(event.currentTarget.scrollTop)) }}>
      <h2 dir="auto">{documentCopy?.title || meetingTopic(state)}</h2>
      {documentCopy ? <article className="rt-document" aria-label={t('room.documentBody')} dir="auto">
        <MarkdownContent content={documentCopy.body} variant="conversation" />
      </article> : <p className="rt-document-empty" role="status">{t(ended ? 'room.noDocument' : 'room.preparingDocument')}</p>}
    </div>
    <div ref={sourcesReader} className="rt-minute-page rt-minute-evidence" id={id + '-panel-sources'} role="tabpanel" tabIndex={0}
      aria-labelledby={id + '-tab-sources'} hidden={tab !== 'sources'}
      onScroll={event => { if (tab === 'sources') save(sourcesKey, String(event.currentTarget.scrollTop)) }}>
      {unlinked && <section className="rt-event-sources" aria-label={t('room.source')}><p>{unlinked.content}</p>
        {unlinked.sourceEventIds.map(eventId => <code key={eventId}>{eventId}</code>)}<button onClick={() => setUnlinked(null)}>{t('room.close')}</button></section>}
      {notes && state.sessionId && <Suspense fallback={<p role="status">{t('room.loading')}</p>}><RoundtableArtifactCard sessionId={state.sessionId} facts={state.facts} roundNumber={state.roundNumber} cwd={state.workspaceResources[0]?.workspacePath ?? null} /></Suspense>}
      {tab === 'sources' && <RoundtableMinutesEvidence state={state} busy={busy} onAdopt={onAdopt} onSource={showSource} />}
    </div>
    <footer>
      {tab === 'document' ? <>
        <button disabled={exporting || !documentCopy} onClick={() => void exportText('copy')}>{t('room.copyDocument')}</button>
        <button disabled={exporting || !documentCopy} onClick={() => void exportText('save')}>{t('room.saveDocument')}</button>
      </> : <>
        {state.sessionId && state.facts.some(fact => fact.status !== 'rejected' || state.adoptions?.some(item => item.factId === fact.id)) &&
          <button aria-expanded={notes} onClick={() => { setNotes(!notes); if (!notes) sourcesReader.current?.scrollTo({ top: 0 }) }}>{t('room.notes')}</button>}
        <button disabled={exporting || state.phase === 'running'} onClick={() => void exportText('record')}>{t('room.exportRecord')}</button>
      </>}
      <button disabled={busy || state.phase === 'running'} onClick={final ? onNewTopic : onFinish}>{t(final ? 'room.newTopic' : ended ? 'room.reviseDocument' : 'room.finish')}</button>
      {notice && <span role="status">{t('roundtable.export.' + notice)}</span>}
    </footer>
  </div>
}
