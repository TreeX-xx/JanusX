// weave:workbench-conversation-fork
import { useEffect, useState } from 'react'
import { Button, ScrollArea } from '@janusx/ui'
import { ArrowRight, Check, ChevronDown, ChevronRight, GitMerge, GitPullRequest, LoaderCircle, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { forkMergeBlocker, type ForkFile, type ForkGitReview, type ForkOwner, type ForkReview, type ForkSession } from '../../../shared/conversation-fork'
import { useIslandStore } from '@/stores/island'
import { fork, forkError } from '@/lib/conversation-fork'
import { useGitStore } from '@/stores/git'
import { getActiveScopePath, refreshScopeFileTree } from '@/features/workspace/actions'
import { DiffCounts } from './shared/DiffCounts'
import styles from './ConversationFork.module.css'

function FileDiff({ owner, sessionId, git, file }: { owner: ForkOwner; sessionId: string; git: ForkGitReview; file: ForkFile }) {
  const { t } = useTranslation('terminal')
  const [error, setError] = useState('')
  const [patch, setPatch] = useState<string>()
  useEffect(() => {
    let stale = false
    void fork({ action: 'diff', owner, sessionId, path: file.path, pending: !!file.pending,
      revision: { head: git.head, target: git.target } }).then(value => {
      if (!stale) setPatch(value)
    }).catch(reason => { if (!stale) setError(forkError(reason)) })
    return () => { stale = true }
  }, [file, git, owner, sessionId])
  if (error) return <p className={styles.error} role="alert">{error}</p>
  if (!patch) return <p className={styles.note}>{t(patch === '' ? 'fork.noDiff' : 'fork.loading')}</p>
  return <ScrollArea className={styles.diff} as="pre" axis="both" aria-label={file.path}>
    {patch.split('\n').map((line, i) => <span key={i} data-change={line.startsWith('+') && !line.startsWith('+++ ') ? 'add' :
      line.startsWith('-') && !line.startsWith('--- ') ? 'remove' : line.startsWith('@@') ? 'range' : undefined}>{line}{'\n'}</span>)}
  </ScrollArea>
}

interface Props {
  owner: ForkOwner
  review: ForkReview
  busy: boolean
  run(action: () => Promise<void>): Promise<void>
  onChange(git: ForkGitReview): void
  openGit(row: ForkSession): void
  requestReview(text: string): void
}

export function ConversationForkGit({ owner, review, busy, run, onChange, openGit, requestReview }: Props) {
  const { t } = useTranslation('terminal')
  const { git, gitError, branch, origin } = review
  const checkout = branch.fork?.checkout
  const [expanded, expand] = useState<ForkFile>()
  const [pending, setPending] = useState<{ action: 'merge' | 'abort'; target: string; head: string }>()
  const [success, setSuccess] = useState('')
  const actions = (target: ForkSession) => <div className={styles.tools}>
    <Button size="small" disabled={busy || !!gitError} onClick={() => {
      const scope = git ? t('fork.gitScope', { base: git.base, head: git.head }) : t('fork.sharedScope')
      requestReview(t('fork.reviewPrompt', { scope }))
    }}><GitPullRequest size={14} />{t('fork.askReview')}</Button>
    <Button size="small" disabled={busy} title={target.cwd} onClick={() => openGit(target)}>{t('fork.git')}</Button>
  </div>
  if (!git || !checkout) return <>
    {checkout ? <p className={styles.error} role="alert">{gitError ? forkError(gitError) : t('fork.failed')}</p> : <p className={styles.note}>{t('fork.noMerge')}</p>}
    {actions(branch)}
  </>
  const confirm = pending?.target === git.target && pending.head === git.head ? pending : undefined
  const request = (action: 'merge' | 'abort') => setPending({ action, target: git.target, head: git.head })
  const change = ({ action, head, target }: NonNullable<typeof pending>) => void run(async () => {
    setSuccess('')
    setPending(undefined)
    const next = await fork({ action, owner, sessionId: branch.id, revision: { target, head } })
    onChange(next)
    expand(undefined)
    if (!next.canAbort) setSuccess(t(action === 'abort' ? 'fork.aborted' : 'fork.success'))
    if (getActiveScopePath() === checkout.target) {
      void useGitStore.getState().fetchStatus(checkout.target).catch(() => {})
      void refreshScopeFileTree(checkout.target).catch(() => {})
    }
  })
  const blocker = forkMergeBlocker(git)
  const blocked = blocker === 'included' && git.head === checkout.base ? 'clean' : blocker
  const aborting = confirm?.action === 'abort'
  return <>
    <div className={styles.range}>
      <code title={git.head}>{checkout.branch} · {git.head.slice(0, 8)}</code>
      <ArrowRight size={14} /><code title={git.target}>{checkout.targetBranch} · {git.target.slice(0, 8)}</code>
    </div>
    {[false, true].map(pending => {
      const files = git.files.filter(file => !!file.pending === pending)
      return files.length > 0 && <div key={String(pending)} className={styles.files}>
        <h3>{t(pending ? 'fork.pending' : 'fork.committed')} · {files.length}
          <DiffCounts additions={files.reduce((n, f) => n + f.added, 0)} deletions={files.reduce((n, f) => n + f.removed, 0)} />
        </h3>
        {files.map(file => {
          const active = file === expanded
          const Icon = active ? ChevronDown : ChevronRight
          return <div key={file.path}>
            <Button variant="plain" className={styles.file} disabled={file.binary} aria-expanded={active}
              onClick={() => expand(active ? undefined : file)}>
              <Icon size={13} /><span title={file.path}>{file.path}</span>
              {file.untracked || file.binary ? <small>{t(file.untracked ? 'fork.newFile' : 'fork.binary')}</small>
                : <DiffCounts additions={file.added} deletions={file.removed} />}
            </Button>
            {active && <FileDiff owner={owner} sessionId={branch.id} git={git} file={file} />}
          </div>
        })}
      </div>
    })}
    {success && <div role="status" className={styles.success}><Check size={14} />{success}</div>}
    {blocked && (!success || !git.merged) && <p role="status" className={git.canAbort ? styles.error : styles.note}>{t(`fork.${blocked}`)}</p>}
    {!!git.protectedFiles?.length && <ul className={styles.conflicts}>{git.protectedFiles.map(path => <li key={path}>{path}</li>)}</ul>}
    {git.conflicts.length > 0 && <ul className={styles.conflicts}>{git.conflicts.map(path => <li key={path}>{path}</li>)}</ul>}
    {confirm ? <>
      <p className={styles.confirm}>{aborting ? t('fork.abortHint') : t('fork.confirmHint', {
        head: git.head.slice(0, 10), branch: checkout.targetBranch, target: git.target.slice(0, 10),
      })}</p>
      <div className={styles.tools}>
        <Button disabled={busy} onClick={() => setPending(undefined)}>{t('fork.cancel')}</Button>
        <Button disabled={busy} variant={aborting ? 'danger' : 'primary'} onClick={() => change(confirm)}>{t(aborting ? 'fork.confirmAbort' : 'fork.confirm')}</Button>
      </div>
    </> : <div className={styles.gitActions}>
      {actions((git.canAbort || (git.targetDirty && !git.dirty)) && origin ? origin : branch)}
      <div className={styles.tools}>
        {!git.merged && <Button disabled={busy || !origin} onClick={() =>
          useIslandStore.getState().openChat(t(git.canAbort ? 'fork.janusConflict' : 'fork.janusPrompt', {
            source: checkout.branch, target: checkout.targetBranch,
          }))}><Sparkles size={14} />{t('fork.askJanus')}</Button>}
        {git.canAbort ? <Button variant="danger" disabled={busy || git.busy} onClick={() => request('abort')}>{t('fork.abort')}</Button> :
          <Button variant="primary" disabled={!!blocked || !origin || busy} onClick={() => request('merge')}>
            {busy ? <LoaderCircle className={styles.spin} size={14} /> : <GitMerge size={14} />}{t('fork.merge')}
          </Button>}
      </div>
    </div>}
  </>
}
