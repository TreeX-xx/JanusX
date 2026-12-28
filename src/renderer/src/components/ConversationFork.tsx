// weave:workbench-conversation-fork
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, Input, ScrollArea } from '@janusx/ui'
import { Check, FolderOpen, GitBranch, GitFork, GitPullRequest, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationItem, ConversationSnapshot } from '../../../shared/conversation-display'
import { latestForkReply, supportsConversationFork, type ForkBase, type ForkFamily, type ForkOwner, type ForkPoint } from '../../../shared/conversation-fork'
import { fork, forkError, visitFork } from '@/lib/conversation-fork'
import { discardSideChat, useSideChats } from '@/stores/conversation-side-chat'
import { openForkReview, registerForkTarget, useForkTarget } from '@/stores/conversation-fork'
import { ModalCloseButton } from './ModalCloseButton'
import { ModalFrame } from './shared/ModalFrame'
import { ThemedTooltip } from './ui/ThemedTooltip'
import styles from './ConversationFork.module.css'

interface Selection { point: ForkPoint; text: string; time?: number }
const Start = createContext<((input: Selection) => void) | undefined>(undefined)
const Review = createContext<(() => void) | undefined>(undefined)

export function ConversationForkProvider({ terminalId, snapshot, active, selected, children }: {
  terminalId: string; snapshot?: ConversationSnapshot | null; active: boolean; selected: boolean; children: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const [selection, setSelection] = useState<Selection>()
  const [data, setData] = useState<{ owner: ForkOwner; family?: ForkFamily; error?: string }>()
  const [revision, refresh] = useState(0)
  const threadId = snapshot?.threadId
  const epoch = snapshot?.controlEpoch
  const enabled = active && snapshot?.connection === 'ready' && supportsConversationFork(snapshot.engine) && !!window.electron.terminal.fork
  const owner = useMemo(() => enabled && threadId && epoch != null ? { terminalId, threadId, controlEpoch: epoch } : undefined,
    [enabled, terminalId, threadId, epoch])
  const family = data?.owner === owner ? data?.family : undefined
  const error = data?.owner === owner ? data?.error : undefined
  useLayoutEffect(() => setSelection(undefined), [owner])
  useEffect(() => {
    if (!owner) return
    let stale = false
    let load = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      const id = ++load
      void fork({ action: 'family', owner }).then(next => {
        if (!stale && load === id) setData({ owner, family: next })
      }).catch(reason => {
        if (!stale && load === id) setData({ owner, error: forkError(reason) })
      })
    }
    refresh()
    const stop = window.electron.session?.onEvent?.(() => {
      if (!timer) timer = setTimeout(() => { timer = undefined; refresh() }, 400)
    })
    return () => { stale = true; clearTimeout(timer); stop?.() }
  }, [owner, revision])
  useLayoutEffect(() => {
    if (!selected || !owner) return
    return registerForkTarget({
      owner, family, error, refresh: () => refresh(n => n + 1),
      async create() {
        // A compact toolbox can cover a parked transcript. Read the live boundary.
        const current = await window.electron.terminal.conversation(terminalId)
        if (useForkTarget.getState().target?.owner !== owner || !current || current.threadId !== owner.threadId ||
            current.controlEpoch !== owner.controlEpoch || current.mode !== 'conversation' || current.connection !== 'ready')
          throw new Error(t('fork.invalid'))
        const reply = latestForkReply(current)
        if (!reply?.turnId) throw new Error(t('fork.needReply'))
        setSelection({ point: { kind: 'reply', turnId: reply.turnId, itemId: reply.id }, text: reply.text, time: reply.receivedAt })
      },
    })
  }, [owner, selected, terminalId, family, error, t])
  const show = useMemo(() => family?.current.fork || family?.children.length ? () => openForkReview(terminalId) : undefined, [family, terminalId])
  return <Start.Provider value={owner ? setSelection : undefined}>
    <Review.Provider value={show}>{children}</Review.Provider>
    {owner && selection && snapshot && <CreateFork owner={owner} selection={selection} engine={snapshot.engine} siblings={family?.children.map(row => row.title) ?? []} onClose={() => setSelection(undefined)} />}
  </Start.Provider>
}

export function ForkReviewButton() {
  const { t } = useTranslation('terminal')
  const open = useContext(Review)
  if (!open) return null
  return <ThemedTooltip placement="bottom" label={t('fork.review')}>
    <Button variant="plain" aria-label={t('fork.review')} onClick={open}><GitPullRequest aria-hidden="true" /></Button>
  </ThemedTooltip>
}

export function ForkReplyButton({ item }: { item: ConversationItem }) {
  const { t } = useTranslation('terminal')
  const start = useContext(Start)
  if (!start || item.type !== 'agentMessage' || item.status !== 'completed' || item.phase === 'commentary' || !item.turnId) return null
  return <Button variant="plain" title={t('fork.fromReply')} aria-label={t('fork.fromReply')}
    onClick={() => start({ point: { kind: 'reply', turnId: item.turnId, itemId: item.id }, text: item.text, time: item.receivedAt })}>
    <GitFork aria-hidden="true" size={14} />
  </Button>
}

export function ForkSideButton({ requestId, text, disabled }: { requestId: string; text: string; disabled: boolean }) {
  const { t } = useTranslation('terminal')
  const start = useContext(Start)
  if (!start) return null
  const label = t('fork.fromSide')
  const reason = disabled ? t('fork.draftBusy') : undefined
  return <ThemedTooltip placement="bottom" label={reason ?? label}>
    <Button variant="plain" className={styles.promote} aria-label={label} aria-description={reason} aria-haspopup="dialog"
      disabled={disabled} onClick={() => start({ point: { kind: 'side', requestId }, text })}>
      <GitFork size={16} aria-hidden="true" />
    </Button>
  </ThemedTooltip>
}

function CreateFork({ owner, selection, engine, siblings, onClose }: {
  owner: ForkOwner; selection: Selection; engine: ConversationSnapshot['engine']; siblings: string[]; onClose(): void
}) {
  const { t, i18n } = useTranslation('terminal')
  const side = selection.point.kind === 'side'
  const [name, setName] = useState(() => {
    const base = t(side ? 'fork.sideName' : 'fork.defaultName')
    if (!siblings.includes(base)) return base
    let suffix = 2
    while (siblings.includes(base + ' ' + suffix)) suffix++
    return base + ' ' + suffix
  })
  const [isolated, setIsolated] = useState(false)
  const [ready, setReady] = useState<{ base?: ForkBase; quoted: boolean; cwd: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, retry] = useState(0)
  const [createdId, setCreatedId] = useState<string>()
  const lock = useRef(false)
  const { point } = selection
  useEffect(() => {
    let active = true
    setError('')
    void fork({ action: 'prepare', owner, point }).then(next => { if (active) setReady(next) })
      .catch(reason => { if (active) setError(forkError(reason)) })
    return () => { active = false }
  }, [owner, point, attempt])
  const base = ready?.base
  const canCreate = ready && name.trim() && (!isolated || base) && !busy
  const submit = async (close: () => void) => {
    if (!canCreate || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    let sessionId = createdId
    try {
      const location = sessionId ? await fork({ action: 'open', owner, sessionId }) :
        await fork({ action: 'create', owner, point, name: name.trim(),
          worktree: isolated && base ? { head: base.head, branch: base.branch } : undefined })
      if (!sessionId && point.kind === 'side') {
        const chat = useSideChats.getState().chats[owner.terminalId]
        if (chat?.owner.threadId === owner.threadId && chat.turns.at(-1)?.id === point.requestId) discardSideChat(owner.terminalId)
      }
      sessionId = location.sessionId
      await visitFork(location, t('fork.invalid'))
      close()
    } catch (reason) {
      // A delayed workspace notification must never cause a second native fork.
      if (sessionId) setCreatedId(sessionId)
      setError(sessionId ? t('fork.createdButHidden') : forkError(reason))
      lock.current = false
      setBusy(false)
    }
  }
  return <ModalFrame panelClassName={styles.panel} label={t('fork.title')} onClose={onClose} dismissable={!busy}>
    {({ requestClose }) => <form className={styles.form} onSubmit={e => { e.preventDefault(); void submit(requestClose) }}>
      <header className={styles.head}><GitFork size={17} /><h2>{t('fork.title')}</h2><ModalCloseButton onClose={() => { if (!busy) requestClose() }} /></header>
      <ScrollArea className={styles.body}>
        <div className={styles.content}>
          <div className={styles.excerpt}>
            <div className={styles.identity}><strong>{t(`provider.${engine}`)}</strong>
              {selection.time && <time>{new Date(selection.time).toLocaleString(i18n.language)}</time>}
              {ready?.cwd && <span title={ready.cwd} dir="auto">{ready.cwd}</span>}
            </div>
            <p>{selection.text.slice(0, 420)}</p>
          </div>
          <p className={styles.note}>{t(side ? 'fork.sideScope' : 'fork.scope')} {ready?.quoted && t('fork.quotes')}</p>
          <label className={styles.field}>{t('fork.name')}
            <Input autoFocus value={name} onFocus={e => e.currentTarget.select()} maxLength={100} disabled={busy || !!createdId} onChange={e => setName(e.target.value)} />
          </label>
          <div className={styles.field} role="group" aria-label={t('fork.location')}>
            {t('fork.location')}
            <div className={styles.choices}>
              {[false, true].map(separate => {
                const Icon = separate ? GitBranch : FolderOpen
                return <Button key={String(separate)} variant="plain" className={styles.choice} aria-pressed={isolated === separate}
                  disabled={busy || !!createdId || (separate && !base)} onClick={() => setIsolated(separate)}>
                  <Icon size={16} aria-hidden="true" />
                  <span><strong>{t(separate ? 'fork.isolated' : 'fork.shared')}</strong>
                    <small>{t(!separate ? 'fork.sharedHint' : !ready ? 'fork.loading' : base ? 'fork.isolatedHint' : 'fork.noBase')}</small>
                    {separate && base && <code>{base.branch} · {base.head.slice(0, 8)}</code>}
                  </span>
                  {isolated === separate && <Check size={15} aria-hidden="true" />}
                </Button>
              })}
            </div>
          </div>
          <p className={styles.note}>{t('fork.snapshot')} {isolated && base?.dirty && <strong>{t('fork.dirtyHint')}</strong>}</p>
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </div>
      </ScrollArea>
      <footer className={styles.foot}>
        <Button variant="ghost" disabled={busy} onClick={requestClose}>{t(createdId ? 'fork.close' : 'fork.cancel')}</Button>
        {!ready && error && !lock.current ? <Button onClick={() => retry(value => value + 1)}>{t('fork.retry')}</Button>
          : <Button type="submit" variant="primary" disabled={!canCreate}>
            {busy && <LoaderCircle className={styles.spin} size={14} />}{t(createdId ? 'fork.open' : busy ? 'fork.creating' : 'fork.create')}
          </Button>}
      </footer>
    </form>}
  </ModalFrame>
}
