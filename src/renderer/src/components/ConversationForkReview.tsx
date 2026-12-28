// weave:workbench-conversation-fork
import { useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Button, ScrollArea, Select, Textarea } from '@janusx/ui'
import { ArrowLeft, ArrowUpRight, Check, CornerDownLeft, GitFork, LoaderCircle, Plus, RefreshCw, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ForkReview, ForkSession } from '../../../shared/conversation-fork'
import { fork, forkError, visitFork } from '@/lib/conversation-fork'
import { ToolsFullscreenContext } from '@/lib/tools-motion'
import { selectReviewFork, useForkTarget, type ForkTarget } from '@/stores/conversation-fork'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import { reviewInGit } from '@/stores/project-review'
import { ThemedTooltip } from './ui/ThemedTooltip'
import { ConversationForkGit } from './ConversationForkGit'
import styles from './ConversationFork.module.css'

type Edits = Record<string, string>

export function ConversationForkReview({ active = true }: { active?: boolean }) {
  const { t } = useTranslation('terminal')
  const target = useForkTarget(state => state.target)
  const fullscreen = useContext(ToolsFullscreenContext)
  // This state lives as long as the tool tab. Changing panes must not carry
  // confirmations or actions between owners, or discard a draft under edit.
  const [edits, setEdits] = useState<Edits>({})
  const owner = target?.owner
  return <section className={styles.review} aria-label={t('fork.review')}>
    {fullscreen && <Button className={styles.back} variant="ghost" size="small" onClick={() => useGlobalToolsStore.getState().setCollapsed(true)}>
      <ArrowLeft size={14} />{t('fork.back')}
    </Button>}
    {target ? <ReviewSession key={JSON.stringify(owner)} target={target} active={active} edits={edits} setEdits={setEdits} /> :
      <div className={styles.blank}>
        <GitFork size={23} /><strong>{t('fork.pickSession')}</strong><p className={styles.note}>{t('fork.pickHint')}</p>
      </div>}
  </section>
}

function ReviewSession({ target, active, edits, setEdits }: {
  target: ForkTarget; active: boolean; edits: Edits; setEdits: Dispatch<SetStateAction<Edits>>
}) {
  const { t, i18n } = useTranslation('terminal')
  const fullscreen = useContext(ToolsFullscreenContext)
  const { family, owner } = target
  const branches = family?.current.fork ? [family.current, ...family.children] : family?.children ?? []
  const [chosen, choose] = useState(branches[0]?.id)
  const session = branches.find(row => row.id === chosen) ?? branches[0]
  const sessionId = session?.id
  const parent = session === family?.current ? family?.parent : family?.current
  const [result, setResult] = useState<ForkReview>()
  const [code, setCode] = useState(false)
  const [revision, refresh] = useState(0)
  const changed = useForkTarget(s => s.revision)
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const lifetime = useRef<AbortController>()
  const review = active && result?.branch.id === sessionId ? result : undefined
  const { branch, origin, answers = [], originalAnswer, checks = [] } = review ?? {}
  const link = branch?.fork
  const draftKey = (id?: string) => JSON.stringify([sessionId, branch?.threadId, id])
  const manual = edits[draftKey()] != null
  const selected = manual && !answer ? undefined : answers.find(item => item.id === answer) ?? answers[0]
  const key = draftKey(selected?.id)
  const draft = edits[key] ?? selected?.text ?? ''
  const added = useWorkspaceStore(s => {
    if (!origin?.terminalId || !draft) return false
    const text = s.terminals.find(row => row.id === origin.terminalId)?.conversationDraft
    return text === draft || text?.endsWith('\n\n' + draft)
  })
  useLayoutEffect(() => {
    if (active && sessionId) return selectReviewFork(owner, sessionId)
  }, [active, owner, sessionId])
  useLayoutEffect(() => {
    if (!active) return
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [active, sessionId])
  useLayoutEffect(() => {
    setResult(undefined)
    setError('')
  }, [active, owner, sessionId, revision, changed])
  // Ledger events arrive once per completed turn. Keep the editor mounted during
  // these background reads and expire any pending merge for the previous turn.
  useEffect(() => {
    if (!active || !sessionId) return
    let cancelled = false
    void fork({ action: 'review', owner, sessionId }).then(next => {
      if (!cancelled) { setResult(next); setError('') }
    }).catch(reason => { if (!cancelled) { setResult(undefined); setError(forkError(reason)) } })
    return () => { cancelled = true }
  }, [active, owner, sessionId, revision, changed, session?.lastTurnId, parent?.lastTurnId])

  const run = async (action: () => Promise<void>) => {
    if (lock.current || !active) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (reason) { if (lifetime.current && !lifetime.current.signal.aborted) setError(forkError(reason)) }
    finally { lock.current = false; setBusy(false) }
  }
  const navigate = (row: ForkSession, action: 'open' | 'prefer' | 'git' | 'draft', text?: string) => void run(async () => {
    const signal = lifetime.current!.signal
    if (action === 'prefer') {
      await fork({ action: 'mainline', owner, sessionId: row.id })
      signal.throwIfAborted()
      target.refresh()
    }
    const location = await fork({ action: 'open', owner, sessionId: row.id })
    await visitFork(location, t('fork.invalid'), text ? { text, tooLong: t('fork.tooLong') } : undefined, signal)
    if (action === 'git') reviewInGit({ cwd: row.cwd })
    else if (fullscreen) useGlobalToolsStore.getState().setCollapsed(true)
  })
  const relative = (row: ForkSession) => {
    const current = row.id === family?.current.id
    const main = [family?.current, family?.parent, ...branches].find(item => item?.id === row.id)?.mainline
    return <div className={styles.relative}>
      <span className={styles.relativeTitle} title={row.title + ' · ' + row.cwd}>{row.title}</span>
      {current && <small>{t('fork.current')}</small>}
      {main ? <span className={styles.star}><Star size={12} fill="currentColor" />{t('fork.preferred')}</span> :
        <ThemedTooltip placement="bottom" label={t('fork.preferHint')}>
          <Button variant="ghost" size="small" aria-label={t('fork.prefer') + ' · ' + row.title} disabled={busy} onClick={() => navigate(row, 'prefer')}>
            <Star size={13} /><span className={styles.preferLabel}>{t('fork.prefer')}</span>
          </Button>
        </ThemedTooltip>}
      {!current && <Button variant="ghost" size="icon" aria-label={t('fork.open') + ' · ' + row.title} title={t('fork.open')}
        onClick={() => navigate(row, 'open')} disabled={busy}><ArrowUpRight size={15} /></Button>}
    </div>
  }
  const create = <Button variant="ghost" size="small" disabled={busy || !family} aria-haspopup="dialog" onClick={() => void run(target.create)}>
    <Plus size={14} />{t('fork.fromLatest')}
  </Button>
  return <>
    <header className={styles.actions}>
      {sessionId && (branches.length > 1 ? <Select ariaLabel={t('fork.select')} value={sessionId} disabled={busy}
        options={branches.map(row => ({ label: row.title, value: row.id }))}
        onChange={id => { choose(id); setAnswer('') }} /> : create)}
      {branches.length > 1 && <ThemedTooltip placement="bottom" label={t('fork.fromLatest')}>
        <Button variant="ghost" size="icon" disabled={busy} aria-label={t('fork.fromLatest')} aria-haspopup="dialog" onClick={() => void run(target.create)}>
          <Plus size={16} />
        </Button>
      </ThemedTooltip>}
      <Button variant="ghost" size="icon" disabled={busy} title={t('fork.refresh')} aria-label={t('fork.refresh')}
        onClick={() => { target.refresh(); refresh(n => n + 1) }}><RefreshCw size={14} /></Button>
    </header>
    {family && !sessionId && <div className={styles.blank}>
      <GitFork size={23} /><strong>{t('fork.noForks')}</strong><p className={styles.note}>{t('fork.noForksHint')}</p>
      {create}
    </div>}
    {(!family || sessionId) && <ScrollArea className={styles.body}>
      <div className={styles.content}>
        {!review && !error && !target.error && <p role="status" className={styles.note}>{t('fork.loading')}</p>}
        {review && branch && link && <>
          <div className={styles.lineage}>
            <div className={styles.source}>
              <span className={styles.label}>{t('fork.source')}</span>
              {origin ? relative(origin) : <span className={styles.note}>{link.parentLabel} · {t('fork.rootMissing')}</span>}
            </div>
            <div className={styles.source}><GitFork size={15} aria-hidden="true" />{relative(branch)}</div>
            <p className={styles.note}>
              {link.point === 'side' && t('fork.sideOrigin') + ' · '}
              {new Date(link.createdAt).toLocaleString(i18n.language)} · {link.checkout?.branch ?? t('fork.shared')}
            </p>
          </div>
          <div className={styles.tabs} role="group" aria-label={t('fork.review')}>
            <Button variant="plain" aria-pressed={!code} disabled={busy} onClick={() => { setCode(false); setError('') }}>{t('fork.summary')}</Button>
            <Button variant="plain" aria-pressed={code} disabled={busy} onClick={() => { setCode(true); setError('') }}>
              {t('fork.changes')}{review.git && <span>{new Set(review.git.files.map(file => file.path)).size}</span>}
            </Button>
          </div>
          {!code && link.sourceReply?.excerpt && <details className={styles.context}>
            <summary>{t('fork.startingReply')}</summary>
            <ScrollArea as="pre">{link.sourceReply.excerpt}</ScrollArea>
          </details>}
          {!code && link.quoted && <details className={styles.context}>
            <summary>{t('fork.quoteTitle')}{review.quotes?.length ? ' · ' + review.quotes.length : ''}</summary>
            {review.quotes?.length ? <ScrollArea className={styles.quotes}>
              {review.quotes.map((quote, i) => <div key={i}>
                <p>{quote.question}</p><p>{quote.answer}</p>
              </div>)}
            </ScrollArea> : <p className={styles.note}>{t('fork.quoteMissing')}</p>}
          </details>}
          {!!checks.length && <details className={styles.context}>
            <summary>{t('fork.checks')} · {checks.length}</summary>
            <p className={styles.note}>{t('fork.checkHint')}</p>
            {checks.map((check, index) => <div key={index} className={styles.command}>
              <div><code>{check.command}</code>
                <span data-failed={check.status === 'failed'}>{t(`conversation.state.${check.status}`)}</span>
              </div>
              {check.output && <ScrollArea as="pre">{check.output}</ScrollArea>}
            </div>)}
          </details>}
          {code ? <ConversationForkGit key={JSON.stringify([branch.id, session?.lastTurnId, parent?.lastTurnId])} owner={owner} review={review} run={run} busy={busy}
            onChange={git => setResult({ ...review, git })} openGit={row => navigate(row, 'git')}
            requestReview={text => navigate(branch, 'draft', text)} /> : <>
            {originalAnswer && <details className={styles.context}>
              <summary>{t('fork.compare')}{originalAnswer.excerpt && ' · ' + t('fork.excerpt')}</summary>
              <ScrollArea as="pre">{originalAnswer.text}</ScrollArea>
            </details>}
            <div className={styles.editorLabel}>
              <span>{t('fork.draft')}</span>
              {answers.length > (manual ? 0 : 1) && <Select ariaLabel={t('fork.answer')} value={selected?.id ?? ''} disabled={busy}
                onChange={setAnswer} options={[...(manual ? [{ label: t('fork.draft'), value: '' }] : []), ...answers.map((answer, i) => ({
                  label: (i ? '' : t('fork.latest') + ' · ') + answer.text.replace(/\s+/g, ' ').slice(0, 64), value: answer.id,
                }))]} />}
              {selected?.excerpt && <small>{t('fork.excerpt')}</small>}
            </div>
            <Textarea className={styles.draft} aria-label={t('fork.draft')} placeholder={t('fork.empty')}
              value={draft} maxLength={32000} disabled={busy} onChange={e => {
                const value = e.target.value
                setAnswer(selected?.id ?? '')
                setEdits(current => ({ ...current, [key]: value }))
              }} />
            {origin && <p className={styles.note}>{t('fork.draftHint', { name: origin.title })}</p>}
          </>}
        </>}
      </div>
    </ScrollArea>}
    {(error || target.error) && <p role="alert" className={styles.error}>{target.error || error}</p>}
    {review && !code && <footer className={styles.foot}>
      {draft !== (selected?.text ?? '') && <Button variant="ghost" size="small" disabled={busy} onClick={() => setEdits(now => {
        const next = { ...now }
        delete next[key]
        return next
      })}>{t('fork.reset')}</Button>}
      <Button variant="primary" disabled={busy || !origin || !draft.trim() || added} onClick={() => origin && navigate(origin, 'draft', draft)}>
        {busy ? <LoaderCircle size={14} className={styles.spin} /> : added ? <Check size={14} /> : <CornerDownLeft size={14} />}
        {t(added ? 'fork.added' : 'fork.bring')}
      </Button>
    </footer>}
  </>
}
