// weave:agent-superagent-continuity
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, ScrollArea } from '@janusx/ui'
import { ArrowRight, Check, ChevronDown, GitBranch, Layers, TriangleAlert } from 'lucide-react'
import type { WorkGroup, WorkGroupControl, WorkStep, WorkVersion, WorkMaterial } from '../../../../shared/work-continuity'
import { useSuperAgentWorkspaceIds, useSuperAgentWorkspaces } from '@/lib/superagent-plugin'
import { useSuperAgentPresentation } from './SuperAgentPresentation'
import styles from './WorkContinuity.module.css'

export function useWorkGroups() {
  const projects = useSuperAgentWorkspaceIds(useSuperAgentWorkspaces())
  const [rows, setRows] = useState<WorkGroup[]>([])
  const [error, setError] = useState('')
  const api = window.electron.superAgent
  useEffect(() => {
    if (!api?.workGroups || !projects.length) return
    let disposed = false, version = 0, active = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const update = async () => {
      const pending = ++version
      try {
        const next = await api.workGroups()
        if (!disposed && pending === version) {
          active = next.some(group => group.state === 'running')
          setRows(next)
          setError('')
        }
      } catch (reason) {
        if (!disposed && pending === version) { setRows([]); setError(String(reason)) }
      }
    }
    const refresh = () => {
      if (!timer) timer = setTimeout(() => { timer = undefined; void update() }, 80)
    }
    const stop = api.onWorkGroupsChanged?.(refresh)
    const off = api.onScheduleChanged?.(() => { if (active) refresh() })
    void update()
    return () => { disposed = true; clearTimeout(timer); stop?.(); off?.() }
  }, [api, projects])
  return { groups: rows.filter(g => g.steps.every(n => projects.includes(n.workspaceId)
    && (!n.source || projects.includes(n.source.workspaceId)))), error }
}

export function Version({ value }: { value: WorkVersion }) {
  const { t } = useTranslation('janus')
  return <span className={styles.version} title={value.path + ' · ' + value.head}>
    <GitBranch size={13} aria-hidden="true" />{value.branch} <code>{value.head.slice(0, 8)}</code>
    {value.dirty && <span>{t('continuity.uncommitted')}</span>}
  </span>
}

function Step({ node, project, after }: { node: WorkStep; project: string; after: string[] }) {
  const { t } = useTranslation('janus')
  const ui = useSuperAgentPresentation()
  const result = node.result
  const warning = ['unknown', 'blocked', 'stale'].includes(node.state)
  return <li data-step-state={node.state}>
    <div className={styles.row}>
      <b>{project}</b>
      <span>{t('continuity.action.' + node.action)} · {node.workerBackend === 'claude' ? 'Claude' : 'Codex'}</span>
      <span className={styles.status} data-warning={warning}>
        {node.state === 'done' && <Check size={13} aria-hidden="true" />}
        {warning && <TriangleAlert size={13} aria-hidden="true" />}
        {node.queuePosition ? t('superagent.queue.position', { position: node.queuePosition })
          : node.schedule ? t('superagent.phase.' + node.schedule) : t('continuity.state.' + node.state)}
      </span>
    </div>
    <strong>{node.title}</strong>
    {node.goal !== node.title && <p>{node.goal}</p>}
    {node.source && <div className={styles.meta}>{t('continuity.basedOn')} {node.source.title}</div>}
    {after.length > 0 && <div className={styles.meta}>{t('continuity.requires')} {after.join(' · ')}</div>}
    <Version value={result?.version ?? node.target} />
    <div className={styles.path}>{node.target.path}</div>
    {node.outputs.length > 0 && !result && <div>{t('continuity.outputs')} {node.outputs.join(', ')}</div>}
    {node.background && <SharedHistory value={node.background} />}
    {node.diagnostic && <p className={styles.issue}>{node.diagnostic}</p>}
    {result && <>
      <p>{result.summary}</p>
      {result.checks.map((check, index) => <div key={index} className={styles.meta}>{check}</div>)}
      {result.limitations.map((item, index) => <div key={index} className={styles.issue}>{item}</div>)}
      {result.artifacts.map(file => <div key={file.path} className={styles.meta}>
        <b>{file.path}</b> · {file.bytes} B<div>SHA-256 <code>{file.sha256}</code></div>
      </div>)}
    </>}
    {ui && (node.workId || node.source) && <Button variant="plain" size="small" onClick={() =>
      node.workId ? ui.focusWork(node.workspaceId, node.workId) : ui.focusWork(node.source!.workspaceId, node.source!.workId)}>
      {t('continuity.locate')}<ArrowRight size={13} aria-hidden="true" />
    </Button>}
  </li>
}

function SharedHistory({ value }: { value: WorkMaterial }) {
  const { t } = useTranslation('janus')
  const rows = [
    ['goal', value.goal && value.goal !== value.instruction?.text ? [value.goal] : []],
    ['instruction', value.instruction ? [value.instruction.text] : []],
    ['supplements', value.recent?.map(r => r.text)],
    ['constraints', value.constraints],
    ['lastReport', value.lastReport ? [value.lastReport] : []],
    ['completed', value.completed],
    ['checks', value.checks?.map(([method, status]) => method + ' · ' + status)],
    ['limitations', value.limitations],
    ['changes', value.currentChanges],
  ] as const
  return <details className={styles.evidence}>
    <summary>{t('continuity.context')}</summary>
    <div className={styles.material}>
      <b>{value.title}</b> {value.version && <code>{value.version.slice(0, 8)}</code>}
      {(value.earlierInputsOmitted || value.instruction?.excerpt || value.recent?.some(row => row.excerpt)) &&
        <p className={styles.meta}>{t('continuity.excerpts')}</p>}
      <dl>{rows.map(([label, content]) => content?.length ? <div key={label}>
        <dt>{t('continuity.material.' + label)}</dt>
        {content.map((item, index) => <dd key={index}>{item}</dd>)}
      </div> : null)}</dl>
      <details>
        <summary>{t('continuity.raw')}</summary>
        <pre>{JSON.stringify(value, null, 2)}</pre>
      </details>
    </div>
  </details>
}

export function GroupCard({ group, parent, initialOpen = false }: { group: WorkGroup; parent?: string; initialOpen?: boolean }) {
  const { t, i18n } = useTranslation('janus')
  const workspaces = useSuperAgentWorkspaces()
  const [busy, setBusy] = useState(false)
  const [verified, setVerified] = useState<number>()
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(initialOpen)
  const act = async (action: WorkGroupControl['action']) => {
    setBusy(true)
    setError('')
    setVerified(undefined)
    try {
      await window.electron.superAgent!.controlWorkGroup({ action, id: group.id, revision: group.revision })
      if (action === 'verify') setVerified(group.revision)
      if (action === 'approve' || action === 'resume') setExpanded(false)
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }
  const proposal = group.state === 'proposed'
  const canResume = group.state === 'interrupted'
  const canCancel = proposal || canResume || group.state === 'running' || group.state === 'blocked'
  const done = group.steps.filter(step => step.state === 'done').length
  const alert = ['blocked', 'stale', 'interrupted'].includes(group.state)
  return <article className={styles.group} data-work-group={group.state}>
    <Button variant="plain" className={styles.summary} aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      <Layers size={15} aria-hidden="true" />
      <span className={styles.title}>{group.title}</span>
      <span className={styles.status} data-warning={alert}>{t('continuity.state.' + group.state)}</span>
      <span className={styles.counter}>{done}/{group.steps.length}</span>
      <ChevronDown size={14} aria-hidden="true" />
    </Button>
    {expanded && <div className={styles.body}>
      <p className={styles.meta}>
        {new Date(group.createdAt).toLocaleString(i18n.language)}
        {parent && ' · ' + t('continuity.basedOn') + ' ' + parent}
      </p>
      <ol>{group.steps.map(node => <Step key={node.key} node={node}
        project={workspaces.find(p => p.id === node.workspaceId)?.label ?? node.workspaceId}
        after={node.dependencies.map(dep => group.steps.find(item => item.key === dep)?.title ?? dep)} />)}</ol>
      {proposal && <p className={styles.meta}>{t(group.steps.some(n => n.dependencies.length)
        ? 'continuity.reviewHint' : 'continuity.singleHint')}</p>}
      {group.state === 'completed' && <>
        <p className={styles.meta}>{t('continuity.deliveredHint')}</p>
        <div className={styles.actions}>
          <Button size="small" disabled={busy} onClick={() => void act('verify')}>{t('continuity.verify')}</Button>
          {verified === group.revision && <span role="status">{t('continuity.verified')}</span>}
        </div>
      </>}
      {group.state === 'running' && <p className={styles.meta}>{t('continuity.cancelHint')}</p>}
      {canResume && <p className={styles.meta}>{t('continuity.restartHint')}</p>}
      {error && <p className={styles.issue} role="alert">{error}</p>}
      {canCancel && <div className={styles.actions}>
        {(proposal || canResume) && <Button size="small" variant="primary" disabled={busy} onClick={() => void act(proposal ? 'approve' : 'resume')}>
          {t(proposal ? 'continuity.approve' : 'continuity.resume')}
        </Button>}
        <Button size="small" disabled={busy} onClick={() => void act('cancel')}>{t(proposal ? 'continuity.dismiss' : 'continuity.cancel')}</Button>
      </div>}
    </div>}
  </article>
}

export function ConversationGroups({ groups, conversationIds }: { groups: WorkGroup[]; conversationIds: string[] }) {
  const { t } = useTranslation('janus')
  const recent = groups.filter(row => conversationIds.includes(row.conversationId) && row.state !== 'cancelled')
  const current = recent.filter((row, index) => index === 0 || !['completed', 'stale'].includes(row.state))
  if (!current.length) return null
  return <ScrollArea axis="y" className={styles.inline} aria-label={t('continuity.groups')}>
    {current.map(group => <GroupCard key={group.id} group={group} parent={groups.find(g => g.id === group.parentId)?.title}
      initialOpen={group.state === 'proposed'} />)}
  </ScrollArea>
}
