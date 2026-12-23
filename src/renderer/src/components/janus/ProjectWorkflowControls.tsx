import { Button, Input, ScrollArea } from '@janusx/ui'
import { useCallback, useEffect, useState } from 'react'
import { ChevronRight, GitFork } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import type { ProjectWorkflowSelection } from '../../../../shared/project-workflow'
import menu from '../AgentSessionPane.module.css'
import styles from './ProjectWorkflowControls.module.css'

type Select = (selection: ProjectWorkflowSelection) => void

export function useProjectWorkflowData<T>(workspaceId: string, open: boolean, read: (api: SuperAgentAPI) => Promise<T>, revision = 0) {
  const { t } = useTranslation('janus')
  const [result, setResult] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    if (!open) return
    const api = window.electron?.superAgent
    if (!api) { setResult({ error: t('projectWorkflow.unavailable') }); return }
    let generation = 0
    const refresh = async () => {
      const current = ++generation
      try {
        const data = await read(api)
        if (generation === current) setResult({ data })
      } catch (error) { if (generation === current) setResult({ error: String(error) }) }
    }
    setResult({})
    void refresh()
    const unsubscribe = api.onProjectWorkflowsChanged?.(change => { if (change.workspaceId === workspaceId) void refresh() })
    return () => { ++generation; unsubscribe?.() }
  }, [workspaceId, open, read, revision, t])
  return result
}

export function ProjectWorkflowRules({ workspaceId, id, version, onSelect }: {
  workspaceId: string; id: string; version: number; onSelect?: Select
}) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false)
  const read = useCallback(async (api: SuperAgentAPI) => {
    const pinned = await api.projectWorkflow(workspaceId, id, version)
    const latest = await api.projectWorkflow(workspaceId, id).catch(() => undefined)
    return { pinned, latest }
  }, [workspaceId, id, version])
  const { data, error } = useProjectWorkflowData(workspaceId, open, read)
  return <div className={styles.rules}>
    <Button variant="plain" type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{t('projectWorkflow.rules')}</Button>
    {open && (error ? <p role="alert">{error}</p> : data ? <>
      <ol>{data.pinned.nodes.map(node => <li key={node.key}>
        <strong>{node.label}</strong>{node.workerBackend && <small> · {node.workerBackend === 'claude' ? 'Claude Code' : 'Codex'}</small>}
        {node.dependencies.length > 0 && <small> · {t('workflow.after', { names: node.dependencies.map(key => data.pinned.nodes.find(row => row.key === key)?.label).join(', ') })}</small>}
        <p>{node.goal}</p>
      </li>)}</ol>
      <p>{t('projectWorkflow.repairLimit', { count: data.pinned.maxRepairRounds })}</p>
      {onSelect && data.latest && <Button variant="plain" type="button" onClick={() => onSelect({ action: 'edit', workspaceId, id, name: data.latest!.name, version: data.latest!.version })}>{t('projectWorkflow.editVersion', { version: data.latest.version })}</Button>}
    </> : <p role="status">{t('projectWorkflow.loading')}</p>)}
  </div>
}

export function ProjectWorkflowMenu({ workspaceId, onSelect }: { workspaceId: string; onSelect: Select }) {
  const { t } = useTranslation('janus')
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const read = useCallback((api: SuperAgentAPI) => api.projectWorkflows(workspaceId), [workspaceId])
  const { data: rows, error } = useProjectWorkflowData(workspaceId, open, read)
  const term = query.trim().normalize('NFKC').toLowerCase()
  const matches = rows?.filter(row => row.name.normalize('NFKC').toLowerCase().includes(term))
  return <>
    <Button variant="plain" type="button" className={menu.commandOption} aria-expanded={open} onClick={() => setOpen(!open)}>
      <GitFork size={16} /><strong>{t('projectWorkflow.library')}</strong><ChevronRight size={14} /></Button>
    {open && <ScrollArea className={styles.library}>
      {rows && rows.length > 1 && <Input type="search" className={styles.search} aria-label={t('projectWorkflow.search')} placeholder={t('projectWorkflow.search')} value={query} onChange={event => setQuery(event.target.value)} />}
      {error ? <p role="alert">{error}</p> : !rows ? <p role="status">{t('projectWorkflow.loading')}</p> : !rows.length ? <p>{t('projectWorkflow.empty')}</p> : !matches?.length ? <p>{t('projectWorkflow.noMatches')}</p> :
        matches.map(row => <div key={row.id} className={styles.definition}>
          <Button variant="plain" type="button" className={styles.pick} onClick={() => onSelect({ workspaceId, action: 'run', id: row.id, name: row.name, version: row.version })}><strong>{row.name}</strong><small>{t('projectWorkflow.version', { version: row.version })}</small></Button>
          <ProjectWorkflowRules workspaceId={workspaceId} id={row.id} version={row.version} onSelect={onSelect} />
        </div>)}
    </ScrollArea>}
  </>
}
