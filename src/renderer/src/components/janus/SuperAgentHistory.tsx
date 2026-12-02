import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, FileText, History, MessageSquareText } from 'lucide-react'
import { ScrollArea, Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { SuperAgentWorkDetail, SuperAgentSnapshot } from '../../../../shared/superagent'
import type { SuperAgentAPI } from '../../../../shared/ipc/superagent'
import styles from './SuperAgentHistory.module.css'

/** Reads only committed records. Key this component by workspace when changing its scope. */
export function SuperAgentHistory({ workspaceId, onBack }: { workspaceId: string; onBack: () => void }) {
  const { t, i18n } = useTranslation('janus')
  const api = window.electron.superAgent
  const [records, setRecords] = useState<SuperAgentSnapshot>()
  const [workId, setWorkId] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    if (!api) return
    api.snapshot(workspaceId)
      .then(value => { if (current) setRecords(value) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId])

  const loadError = api ? error : t('superagent.historyUnavailable')
  const back = <Button type="button" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />{t('superagent.backToChat')}</Button>
  return <ScrollArea as="section" className={styles.history} aria-label={t('superagent.history')}>
    {api && records?.works.length ? <div className={styles.list}>
      <header className={styles.header}><h2>{t('superagent.history')}</h2>{back}</header>
      {records.works.map(work => <div className={styles.work} key={work.id}>
        <button className={styles.workButton} type="button" aria-expanded={workId === work.id}
          onClick={() => setWorkId(workId === work.id ? '' : work.id)}>
          <span>{work.title}</span>
          <time>{new Date(work.updatedAt).toLocaleDateString(i18n.language)}</time>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {workId === work.id && <WorkDetails api={api} workspaceId={workspaceId} workId={work.id} />}
      </div>)}
    </div> : <div className={styles.state}>
      <span className={styles.mark} aria-hidden="true"><History size={26} strokeWidth={1.5} /></span>
      {loadError ? <p role="alert">{loadError}</p> : records ? <>
        <h2>{t('superagent.emptyHistory')}</h2>
        <p>{t('superagent.historyHint')}</p>
      </> : <p role="status">{t('common:status.loading')}</p>}
      {(records || loadError) && back}
    </div>}
  </ScrollArea>
}

function WorkDetails({ api, workspaceId, workId }: { api: SuperAgentAPI; workspaceId: string; workId: string }) {
  const { t, i18n } = useTranslation('janus')
  const [detail, setDetail] = useState<SuperAgentWorkDetail>()
  const [resourceId, setResourceId] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.workDetail(workspaceId, workId)
      .then(value => { if (current) setDetail(value) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId, workId])

  return <div className={styles.detail}>
    {error ? <p role="alert">{error}</p> : !detail ? <p role="status">{t('common:status.loading')}</p> : <>
      {detail.work.goal && <p>{detail.work.goal}</p>}
      {detail.resources.map(row => <div key={row.id}>
        <button className={styles.resource} type="button" aria-expanded={resourceId === row.id}
          onClick={() => setResourceId(resourceId === row.id ? '' : row.id)}>
          {row.kind === 'input' ? <MessageSquareText size={15} aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
          <span>{t(row.kind === 'input' ? 'superagent.historyInput' : 'superagent.historyReport')}</span>
          <time>{new Date(row.createdAt).toLocaleString(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time>
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        {resourceId === row.id && <ResourceText api={api} workspaceId={workspaceId} resourceId={row.id} />}
      </div>)}
    </>}
  </div>
}

function ResourceText({ api, workspaceId, resourceId }: { api: SuperAgentAPI; workspaceId: string; resourceId: string }) {
  const { t } = useTranslation('janus')
  const [body, setBody] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api.readResource(workspaceId, resourceId)
      .then(value => { if (current) setBody(value.text) })
      .catch(reason => { if (current) setError(String(reason)) })
    return () => { current = false }
  }, [api, workspaceId, resourceId])
  if (error) return <p role="alert">{error}</p>
  if (body === undefined) return <p role="status">{t('common:status.loading')}</p>
  return <pre className={styles.text}>{body}</pre>
}
