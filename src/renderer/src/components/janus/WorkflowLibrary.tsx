// weave:agent-superagent-orchestration
import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, Bookmark, ChevronRight, CornerDownLeft, Folder, GitFork, Layers3, MessageSquare, Pencil, Plus, RotateCcw, Search, Trash2, Workflow } from 'lucide-react'
import { Button, Input, ScrollArea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import { projectWorkflowOrigin, type ProjectWorkflowDefinition, type ProjectWorkflowSelection, type ProjectWorkflowSummary } from '../../../../shared/project-workflow'
import type { SuperAgentWorkflow, WorkflowKnowledge } from '../../../../shared/superagent-workflow'
import { useProjectWorkflowData } from './ProjectWorkflowControls'
import { WorkflowPreview } from './WorkflowPreview'
import { workflowForm, type WorkflowForm } from './workflowForm'
import { WorkflowEditor, type EditorDraft } from './WorkflowEditor'
import { useWorkflowDraft } from './WorkflowDrafts'
import type { BoardGroup } from './workerBoard'
import boardState from './BoardState.module.css'
import styles from './WorkflowLibrary.module.css'

type LibraryProps = {
  conversationId: string
  workspaceId: string; project: string; groups: BoardGroup[]; current?: SuperAgentWorkflow; source?: SuperAgentWorkflow
  select(value: ProjectWorkflowSelection): void; fill(text: string): void; show(id: string): void
}

export function WorkflowEvidence({ workspaceId, refs, pinned }: { workspaceId: string; refs: string[]; pinned?: WorkflowKnowledge[] }) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<WorkflowKnowledge[]>(), [error, setError] = useState('')
  const query = JSON.stringify(refs)
  useEffect(() => {
    if (!open || pinned) return
    let active = true
    setData(undefined); setError('')
    void window.electron.superAgent!.projectWorkflowSources(workspaceId, JSON.parse(query)).then(rows => {
      if (active) setData(rows)
    }).catch(err => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [workspaceId, open, query, pinned])
  const rows = pinned ?? data
  return <div className={styles.evidence} data-workflow-evidence="">
    <Button variant="plain" aria-expanded={open} aria-label={t('orchestration.showWeave')} onClick={() => setOpen(!open)}>
      {refs.map(ref => ref.replace(/^weave:/, '')).join(' · ')}<ChevronRight size={12} /></Button>
    {open && (error ? <p role="alert">{error}</p> : !rows ? <small role="status">{t('projectWorkflow.loading')}</small>
      : rows.map(row => <section key={row.ref}><b>{row.ref}</b> <small title={row.version}>{row.version.slice(0, 12)}</small><pre>{row.text}</pre></section>))}
  </div>
}

function Details({ row, workspaceId, groups, show, edit, select, fill, deleted }: Pick<LibraryProps, 'workspaceId' | 'groups' | 'show' | 'select' | 'fill'> & {
  row: ProjectWorkflowSummary; edit(value: ProjectWorkflowDefinition): void; deleted(): void
}) {
  const { t } = useTranslation('janus')
  const read = useCallback((api: SuperAgentAPI) => api.projectWorkflow(workspaceId, row.id, row.version), [workspaceId, row.id, row.version])
  const { data, error } = useProjectWorkflowData(workspaceId, true, read)
  const [confirmation, setConfirmation] = useState<string>(), [busy, setBusy] = useState(false), [issue, setIssue] = useState('')
  if (error || !data) return <p role={error ? 'alert' : 'status'}>{error ?? t('projectWorkflow.loading')}</p>
  const remove = async () => {
    if (!confirmation || busy) return
    setBusy(true)
    try {
      await window.electron.superAgent!.deleteProjectWorkflow({ workspaceId, id: row.id, expectedVersion: row.version, eventId: confirmation, name: row.name })
      deleted()
    } catch (err) { setIssue(/changed|deleted/.test(String(err)) ? t('orchestration.missing') : String(err)) }
    finally { setBusy(false) }
  }
  const current = groups.filter(group => group.flow?.workspaceId === workspaceId && projectWorkflowOrigin(group.flow.key)?.id === row.id
    && !['stopped', 'completed'].includes(group.flow.state))
  const verifier = data.nodes.find(node => node.role === 'test')?.workerBackend
  const example = t('orchestration.exampleText', { name: row.name })
  return <div className={styles.details} data-workflow-details={row.id}>
    <header className={styles.bar}>
      <h2>{data.name}</h2><small>v{data.version}</small><span className={styles.spacer} />
      <Button variant="plain" disabled={busy} onClick={() => edit(data)} aria-label={t('orchestration.edit')} data-workflow-edit="">
        <Pencil size={13} /><span>{t('orchestration.edit')}</span></Button>
      <Button variant="plain" disabled={busy} onClick={() => setConfirmation(confirmation ? undefined : crypto.randomUUID())} data-workflow-delete=""
        aria-expanded={!!confirmation} aria-label={t('orchestration.delete')} title={t('orchestration.delete')}><Trash2 size={13} /></Button>
      <i className={styles.divider} />
      <Button variant="primary" className={styles.primary} disabled={busy || !!confirmation} data-workflow-use=""
        onClick={() => select({ workspaceId, action: 'run', id: data.id, name: data.name, version: data.version })}>
        {t('orchestration.use')}<ArrowDown size={13} /></Button>
    </header>
    {confirmation && <div className={styles.confirm} role="group" aria-label={t('orchestration.delete')} onKeyDown={e => {
      if (!busy && e.key === 'Escape') { e.stopPropagation(); setConfirmation(undefined) }
    }}>
      <span>{t('orchestration.confirmDelete', { name: data.name, version: data.version })}</span>
      <Button variant="plain" autoFocus disabled={busy} onClick={() => setConfirmation(undefined)}>{t('orchestration.cancel')}</Button>
      <Button variant="plain" data-confirm-delete="" disabled={busy} onClick={() => void remove()}>{t('orchestration.confirm')}</Button>
    </div>}
    {issue && <p role="alert">{issue}</p>}
    <p className={styles.description}>{data.description || data.nodes.map(node => node.label).join(' → ')}</p>
    <div className={styles.diagram}><WorkflowPreview nodes={data.nodes} decisions={data.decisions} /></div>
    <dl>
      {data.weaveRefs?.length ? <><dt><GitFork size={13} />{t('orchestration.weave')}</dt><dd>
        <WorkflowEvidence workspaceId={workspaceId} refs={data.weaveRefs} /></dd></> : null}
      <dt><RotateCcw size={13} />{t('orchestration.repair')}</dt>
      <dd>{data.maxRepairRounds ? t('orchestration.repairOnce', { engine: verifier === 'claude' ? 'Claude' : verifier === 'codex' ? 'Codex' : t('orchestration.default') }) : t('orchestration.noRepair')}</dd>
      <dt><Layers3 size={13} />{t('orchestration.active')}</dt>
      <dd>{current.length ? current.map(group => <Button key={group.id} variant="plain" onClick={() => show(group.id)}>
        {group.flow!.goal} <small>v{projectWorkflowOrigin(group.flow!.key)!.version}</small><ChevronRight size={12} /></Button>) : <small>{t('orchestration.noRuns')}</small>}</dd>
      <dt><MessageSquare size={13} />{t('orchestration.example')}</dt>
      <dd><Button variant="plain" data-workflow-example="" onClick={() => fill(example)}>{example}<CornerDownLeft size={13} /></Button></dd>
    </dl>
    <details className={styles.rules}>
      <summary>{t('orchestration.showSteps')}</summary>
      {data.nodes.map(node => <div key={node.key}><strong>{node.label}</strong>
        {node.dependencies.length > 0 && <small>{t('workflow.after', { names: node.dependencies.map(key => data.nodes.find(parent => parent.key === key)?.label).join(' · ') })}</small>}
        <p>{node.goal}</p></div>)}
      {data.decisions?.map(gate => <div key={gate.key}><strong>{gate.question}</strong><p>{gate.options.map(row => row.label).join(' · ')}</p></div>)}
    </details>
  </div>
}

export function WorkflowLibrary(props: LibraryProps) {
  const { workspaceId, project, current, source } = props
  const { t } = useTranslation('janus')
  const [version, setVersion] = useState(0)
  const scope = JSON.stringify([props.conversationId, workspaceId, source?.id])
  const [query, setQuery] = useWorkflowDraft(scope + '/search', '')
  const [selected, setSelected] = useWorkflowDraft<string | undefined>(scope + '/selected', undefined)
  const [drafts, setDrafts] = useWorkflowDraft<EditorDraft[]>(scope + '/drafts', [])
  const [editing, setEditing] = useWorkflowDraft<string | undefined>(scope + '/editing', undefined)
  const draft = drafts.find(row => row.key === editing)
  const edit = useCallback((form: WorkflowForm) => {
    const references = form.weaveRefs?.join(' ') ?? ''
    const key = JSON.stringify([form.id, form.sourceWorkflowId])
    const initial = { form, references, weave: !!references }
    setDrafts(rows => rows.some(row => row.key === key) ? rows :
      [...rows, { ...initial, key, original: JSON.stringify(initial), eventId: crypto.randomUUID() }])
    setEditing(key)
  }, [setDrafts, setEditing])
  const read = useCallback((api: SuperAgentAPI) => api.projectWorkflows(workspaceId), [workspaceId])
  const { data, error } = useProjectWorkflowData(workspaceId, !!workspaceId, read, version)
  const [copy, setCopy] = useState(drafts.length ? undefined : source)
  const [preparing, setPreparing] = useState(!!copy)
  useEffect(() => {
    if (!copy) return
    let active = true
    const origin = projectWorkflowOrigin(copy.key)
    const load = async () => {
      const rules = origin && await window.electron.superAgent!.projectWorkflow(workspaceId, origin.id, origin.version).catch(() => undefined)
      if (active) { edit(workflowForm(t, copy, rules)); setPreparing(false); setCopy(undefined) }
    }
    void load()
    return () => { active = false }
  }, [copy, workspaceId, t, edit])
  const term = query.trim().normalize('NFKC').toLowerCase()
  const filtered = data?.filter(row => (row.name + ' ' + (row.description ?? '')).normalize('NFKC').toLowerCase().includes(term)) ?? []
  const chosen = filtered.find(row => row.id === selected) ?? filtered[0]
  const refresh = (row?: ProjectWorkflowDefinition) => {
    setVersion(i => i + 1); setSelected(row?.id); setQuery('')
    if (draft) setDrafts(rows => rows.filter(row => row.eventId !== draft.eventId))
  }
  const create = () => edit(workflowForm(t))
  if (!workspaceId) return <div className={boardState.center}>{t('orchestration.pickProject')}</div>
  if (preparing) return <div className={boardState.center}>{t('projectWorkflow.loading')}</div>
  if (draft) return <WorkflowEditor workspaceId={workspaceId} draft={draft}
    update={value => setDrafts(rows => rows.map(row => row.key === value.key ? value : row))}
    back={() => setEditing(undefined)} discard={() => setDrafts(rows => rows.filter(row => row.key !== draft.key))} saved={refresh} />
  const empty = !error && data?.length === 0
  const add = <Button variant={empty ? 'primary' : 'plain'} className={empty ? styles.primary : styles.add} data-workflow-new="" onClick={create}>
    <Plus size={15} />{t('orchestration.add')}
  </Button>
  return <div className={styles.library} data-workflow-library="">
    <header className={styles.bar}>
      <strong>{t('orchestration.library')}</strong>{data && !empty && <small className={styles.badge}>{data.length}</small>}
      <i className={styles.divider} /><span className={styles.project} title={project}><Folder size={13} />{project}</span>
      <span className={styles.spacer} />
      {current?.workspaceId === workspaceId && !current.unsupportedDecision && <Button variant="plain" onClick={() => { setPreparing(true); setCopy(current) }}>
        <Bookmark size={14} />{t('orchestration.saveRun')}</Button>}
      {!empty && add}
    </header>
    {drafts.map(row => <Button key={row.key} variant="plain" data-workflow-resume="" className={styles.resume}
      onClick={() => setEditing(row.key)}>{t('orchestration.resumeEdit')} · {row.form.name || t('orchestration.add')}</Button>)}
    {error || !data ? <div className={boardState.center} role={error ? 'alert' : 'status'}>{error ?? t('projectWorkflow.loading')}</div>
      : empty ? <div className={boardState.empty} data-workflow-empty="">
        <div className={boardState.intro}>
          <Workflow aria-hidden="true" size={34} strokeWidth={1.4} />
          <h2>{t('orchestration.empty')}</h2>
          <p>{t('orchestration.emptyHint')}</p>
          {add}
        </div>
      </div> : <div className={styles.content}>
        <aside>
          <label><Search size={13} /><Input type="search" aria-label={t('orchestration.search')} value={query} placeholder={t('orchestration.search')} onChange={event => setQuery(event.target.value)} /></label>
          <ScrollArea className={styles.list}>
            {filtered.map(row => {
              const Icon = row.hasDecision ? GitFork : Workflow
              return <Button variant="plain" key={row.id} data-workflow-row={row.id} onClick={() => setSelected(row.id)} aria-pressed={row.id === chosen?.id}>
                <Icon size={15} /><span><b>{row.name}</b><small>{row.steps ? t('orchestration.steps', { count: row.steps }) + ' · ' : ''}{t(row.hasDecision ? 'orchestration.ask' : 'orchestration.direct')}</small></span>
              </Button>
            })}
          </ScrollArea>
        </aside>
        {chosen ? <ScrollArea key={chosen.id + '/' + chosen.version} className={styles.detailScroll}>
          <Details {...props} row={chosen} edit={edit} deleted={refresh} /></ScrollArea>
          : <div className={boardState.center}>{t('projectWorkflow.noMatches')}</div>}
      </div>}
  </div>
}
