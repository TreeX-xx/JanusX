// weave:agent-superagent-continuity
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, GitBranch } from 'lucide-react'
import { Button, Select, Textarea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import type { SuperAgentWorkDetail } from '../../../../shared/superagent'
import type { WorkGroup, WorkQuery, WorkReview, HistoryAction, HistoryRecipe } from '../../../../shared/work-continuity'
import { GroupCard, Version } from './WorkGroups'
import { useWorkflowDraft } from './WorkflowDrafts'
import { RecordSearch } from './RecordPanel'
import styles from './WorkContinuity.module.css'

export type Collection = 'all' | 'unread' | 'archived'

export function HistoryFilters({ query, change, collection, choose }: {
  query: WorkQuery; change: (query: WorkQuery) => void; collection: Collection; choose(value: Collection): void
}) {
  const { t } = useTranslation('janus')
  const workspaces = useSuperAgentWorkspaces()
  const update = (values: Partial<WorkQuery>) => change({ ...query, ...values, offset: 0 })
  const count = [query.workspaceId, query.status, query.backend, query.since, collection !== 'all'].filter(Boolean).length
  return <div className={styles.filters}>
    <RecordSearch label={t('continuity.search')} value={query.query ?? ''} change={value => update({ query: value })}
      maxLength={500} count={count}>
      <div className={styles.actions}>
        <Select value={query.workspaceId ?? ''} onChange={id => update({ workspaceId: id || undefined })}
          ariaLabel={t('continuity.project')} options={[{ value: '', label: t('continuity.project') },
            ...workspaces.map(p => ({ label: p.label, value: p.id }))]} />
        <Select value={collection === 'all' ? query.status ?? '' : collection} onChange={status => {
          choose(status === 'archived' || status === 'unread' ? status : 'all')
          update({ status: (!status || status === 'archived' || status === 'unread' ? undefined : status) as WorkQuery['status'] })
        }} ariaLabel={t('continuity.status')} options={[{ value: '', label: t('continuity.status') },
            { value: 'unread', label: t('board.unread') }, { value: 'archived', label: t('records.archived') },
            ...['active','attention','ready','open','closed'].map(value => ({ value, label: t('continuity.filter.' + value) }))]} />
        <Select value={query.backend ?? ''} onChange={backend => update({ backend: (backend || undefined) as WorkQuery['backend'] })}
          ariaLabel={t('continuity.backend')} options={[{ value: '', label: t('continuity.backend') },
            { value: 'codex', label: 'Codex' }, { value: 'claude', label: 'Claude' }]} />
        <Select value={query.since ? String(Math.round((Date.now() - query.since) / 86400000)) : ''}
          onChange={days => update({ since: days ? Date.now() - Number(days) * 86400000 : undefined })} ariaLabel={t('continuity.time')}
          options={[{ value: '', label: t('continuity.time') }, ...[7,30,90].map(n => ({ value: String(n), label: t('continuity.days', { count: n }) }))]} />
      </div>
    </RecordSearch>
  </div>
}

export function WorkTimeline({ detail, conversationId, groups, showPlan, latest, renderReply, tools, full }: {
  detail: SuperAgentWorkDetail; conversationId: string; groups: WorkGroup[]; showPlan: (group: WorkGroup) => void
  latest: boolean; full: boolean; renderReply: (review?: WorkReview) => ReactNode; tools: ReactNode
}) {
  const { work, executions } = detail
  const { t, i18n } = useTranslation('janus')
  const [review, setReview] = useState<WorkReview>()
  const draft = JSON.stringify(['history', conversationId, work.workspaceId, work.id])
  const [expanded, expand] = useWorkflowDraft(draft + '/expanded', false)
  const [selection, select] = useWorkflowDraft<HistoryAction['action'] | HistoryRecipe | undefined>(draft + '/action', undefined)
  const recipe = typeof selection === 'object' ? selection : undefined
  const action = typeof selection === 'string' ? selection : recipe?.action
  const language = i18n.language.startsWith('zh') ? 'zh-CN' : 'en'
  const [target, setTarget] = useWorkflowDraft<HistoryAction['target'] | undefined>(draft + '/target', undefined)
  const [instruction, setInstruction] = useWorkflowDraft(draft + '/text', '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [inspectError, setInspectError] = useState('')
  const mounted = useRef(false)
  const api = window.electron.superAgent!
  const { workspaceId, id: workId } = work
  const related = groups.filter(g => g.steps.some(s =>
    (s.workspaceId === workspaceId && s.workId === workId) || (s.source?.workspaceId === workspaceId && s.source.workId === workId)))
  const handoff = related.some(g => g.state === 'running' && g.steps.some(s => s.action === 'handoff'
    && s.source?.workspaceId === workspaceId && s.source.workId === workId && ['dispatching', 'active'].includes(s.state)))
  useEffect(() => {
    if (!api?.inspectHistory) return
    let generation = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    mounted.current = true
    const refresh = () => {
      const version = ++generation
      void api.inspectHistory({ workspaceId, workId }).then(value => {
        if (version !== generation) return
        setInspectError('')
        setReview(value)
        setTarget(previous => previous ?? (value.originalAvailable ? 'original' : 'current'))
      }).catch(reason => { if (version === generation) setInspectError(String(reason)) })
    }
    // Native settlement can release the checkout without changing the work revision.
    const off = api.onScheduleChanged?.(event => {
      if (event.workspaceId !== workspaceId || timer) return
      timer = setTimeout(() => { timer = undefined; refresh() }, 200)
    })
    refresh()
    return () => { generation++; clearTimeout(timer); off?.(); mounted.current = false }
  }, [api, workspaceId, workId, work.revision, handoff, setTarget])
  const nextEngine = (work.workerBackend ?? executions.at(-1)?.backend) === 'claude' ? 'codex' : 'claude'
  const choices: HistoryAction['action'][] = [work.closedAt === null ? 'continue' : 'reopen', 'fix', 'extend', 'handoff']
  const unavailable = (value: HistoryAction['action']) => busy || !!inspectError || review?.source.revision !== work.revision ||
    (!!review?.transferBusy && ['continue', 'reopen', 'handoff'].includes(value))
  const changed = recipe && !review?.recipes?.some(item => item.id === recipe.id && item.version === recipe.version)
  const checkout = recipe ? 'current' : target
  const tooLong = instruction.length > (recipe ? 5000 : 6000)
  const canPreview = !!(action && choices.includes(action) && !unavailable(action) && instruction.trim() && !changed && !tooLong
    && (!recipe || review?.current) && (checkout === 'current' || review?.originalAvailable))
  const request = async () => {
    if (!canPreview || !action || !checkout) return
    setBusy(true); setError('')
    try {
      const group = await api.planHistory({ conversationId, eventId: crypto.randomUUID(), workspaceId, workId, action,
        revision: work.revision, target: checkout, instruction: instruction.trim(), workerBackend: action === 'handoff' ? nextEngine : undefined,
        ...(recipe && { recipe: { id: recipe.id, version: recipe.version, language } }) })
      if (mounted.current) { select(undefined); setInstruction(''); expand(false); showPlan(group) }
    } catch (reason) { if (mounted.current) setError(String(reason)) }
    finally { if (mounted.current) setBusy(false) }
  }
  return <section className={styles.timeline} aria-label={t('continuity.history')}>
    {renderReply(review)}
    {related.length > 0 && (full || expanded) && <details className={styles.evidence}>
      <summary>{t('continuity.related')} · {related.length}</summary>
      {related.map(item => <GroupCard key={item.id} group={item} parent={groups.find(g => g.id === item.parentId)?.title} />)}
    </details>}
    {review && latest && <>
      {(full || expanded) && (review.original || review.current || review.changes.length > 0) && <details className={styles.evidence}>
        <summary>{t('records.compare')}</summary>
        {review.original && <div>{t(review.versionSource === 'environment' ? 'continuity.environment' : 'continuity.previous')} <Version value={review.original} /></div>}
        {review.current && <div>{t('continuity.current')} <Version value={review.current} /></div>}
        {review.original && !review.originalAvailable && <p>{t('continuity.noOriginal')}</p>}
        {!!review.changes.length && <details className={styles.evidence}>
          <summary><GitBranch size={13} aria-hidden="true" /> {t('continuity.changes', { count: review.changes.length })}</summary>
          <pre>{review.changes.join('\n')}</pre>
        </details>}
      </details>}
      {(full || expanded) && review.diagnostic && <p className={styles.issue}>{review.diagnostic}</p>}
      {expanded && review.transferBusy && <p>{t('continuity.busy')}</p>}
    </>}
    <div className={styles.actions}>
      {tools}
      {latest && review && <Button size="small" variant="secondary" data-history-continue="" aria-expanded={expanded}
        onClick={() => expand(!expanded)}><ArrowRight size={13} />{t('records.continue')}</Button>}
    </div>
    {latest && review && expanded && <>
      <div className={styles.actions}>
        {choices.map(value => <Button size="small" variant={value === selection ? 'primary' : 'secondary'} key={value}
          disabled={unavailable(value)}
          aria-pressed={selection === value} onClick={() => { select(value === selection ? undefined : value); setError('') }}>
          {t('continuity.action.' + value)}{value === 'handoff' && ' · ' + (nextEngine === 'claude' ? 'Claude' : 'Codex')}
        </Button>)}
        {review.recipes?.map(item => {
          const selected = recipe?.version === item.version && recipe.id === item.id
          return <Button key={'recipe-' + item.id} data-history-recipe={item.id} size="small"
            variant={selected ? 'primary' : 'secondary'} disabled={unavailable(item.action) || !review.current}
            title={item.description[language]} aria-pressed={selected}
            onClick={() => { select(selected ? undefined : item); setError('') }}>
            {item.label[language]}
          </Button>
        })}
      </div>
      {action && <div className={styles.editor}>
        {recipe ? <span>{recipe.description[language]}</span>
        : <Select value={target ?? 'current'} onChange={next => setTarget(next as HistoryAction['target'])} ariaLabel={t('continuity.checkout')}
          options={[{ value: 'current', label: t('continuity.current') },
            { value: 'original', label: t('continuity.original'), disabled: !review.originalAvailable }]} />}
        <div className={styles.path}>{(checkout === 'current' ? review.current : review.original)?.path}</div>
        <div className={styles.meta}>{t('continuity.workingCopy')}</div>
        <Textarea rows={3} value={instruction} maxLength={6000} disabled={busy} placeholder={t('continuity.instruction')}
          aria-label={t('continuity.instruction')} onChange={event => setInstruction(event.target.value)} />
        {changed && <p className={styles.issue} role="alert">{t('continuity.recipeChanged')}</p>}
        {tooLong && <p className={styles.issue} role="alert">{t('continuity.recipeLength')}</p>}
        <Button size="small" variant="primary" disabled={!canPreview} onClick={() => void request()}>
          {t('continuity.preview')} <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>}
    </>}
    {inspectError && <p className={styles.issue} role="alert">{inspectError}</p>}
    {error && <p className={styles.issue} role="alert">{error}</p>}
  </section>
}
