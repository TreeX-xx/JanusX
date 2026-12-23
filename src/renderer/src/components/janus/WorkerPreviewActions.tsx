import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useTranslation } from 'react-i18next'
import { superAgentDesignSessionKey, useDesignSessions } from '@/design/session-state'
import styles from './PreviewAction.module.css'
import { PreviewAction } from './PreviewAction'
import { openSuperAgentDesign } from '@/design/open-preview'
import { useLiveWorkerPreviews, workerReportPreviews, type WorkerPreview } from '@/design/worker-previews'
import type { BoardItem } from './workerBoard'

// The proposal tile and its option share a read. Never retain results across report versions.
const pending = new Map<string, Promise<WorkerPreview[]>>()
export function useReportPreviews(workspaceId?: string, workId?: string, resourceId?: string, conversationId?: string) {
  const [result, setResult] = useState<{ key: string; items: WorkerPreview[] }>()
  const key = JSON.stringify([workspaceId, workId, resourceId, conversationId])
  useEffect(() => {
    if (!resourceId || !workspaceId || !workId || !conversationId) return
    let live = true
    const request = pending.get(key) ?? workerReportPreviews(workspaceId, workId, resourceId, conversationId)
      .finally(() => pending.delete(key))
    pending.set(key, request)
    void request.then(items => {
      if (live) setResult({ key, items })
    }).catch(() => {})
    return () => { live = false }
  }, [key, workspaceId, workId, resourceId, conversationId])
  return result?.key === key ? result.items : []
}

function capture(sessions: ReturnType<typeof useDesignSessions.getState>['sessions'], item?: WorkerPreview) {
  if (!item) return
  const session = sessions[superAgentDesignSessionKey(item.target)]
  return session?.source === item.source && session.thumbnail?.startsWith('data:image/jpeg;base64,') ? session.thumbnail : undefined
}

export function usePreviewThumbnail(item?: WorkerPreview) {
  return useDesignSessions(state => capture(state.sessions, item))
}

// A pair can display both captures. A three-card layout needs a unique lead.
export function useFeaturedWorkers(items: BoardItem[], conversationId: string) {
  const entries = useLiveWorkerPreviews(state => state.entries)
  return useDesignSessions(useShallow(({ sessions }) => {
    const featured: string[] = []
    if (items.length > 3 || !entries.length) return featured
    for (const item of items) {
      const work = item.view?.detail.work
      if (!work || !['running', 'checking', 'done'].includes(item.state)) continue
      const previews = entries.filter(row => row.target.workspaceId === work.workspaceId && row.target.workId === work.id && row.target.conversationId === conversationId &&
        (!row.executionId || row.executionId === (work.latestExecutionId ?? item.view?.worker?.executionId)))
      if (previews.length !== 1 || !capture(sessions, previews[0])) continue
      if (items.length === 3 && featured.length) return []
      featured.push(item.id)
    }
    return featured
  }))
}

export function WorkerPreviewActions({ workspaceId, workId, resourceId, conversationId, thumbnail, reportOnly, executionId }: {
  thumbnail?: boolean; reportOnly?: boolean
  executionId?: string | null
  workspaceId: string; workId: string; resourceId?: string; conversationId: string
}) {
  const { t } = useTranslation('terminal')
  const saved = useReportPreviews(workspaceId, workId, resourceId, conversationId)
  const live = useLiveWorkerPreviews(useShallow(s => reportOnly ? [] : s.entries.filter(item =>
    item.target.workspaceId === workspaceId && item.target.workId === workId && item.target.conversationId === conversationId &&
    (!item.executionId || item.executionId === executionId))))
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [workspaceId, workId, resourceId, conversationId])
  const items = [...live.filter(entry => !saved.some(item =>
    item.source === entry.source && item.target.worktree === entry.target.worktree)), ...saved]
  // A capture belongs only to its exact source. Multi-result lists keep all rows compact.
  const image = usePreviewThumbnail(thumbnail && items.length === 1 ? items[0] : undefined)
  if (!items.length) return null
  return <div className={styles.list} data-worker-previews="">
    {items.map(item => <PreviewAction key={item.target.worktree + ':' + item.source} item={item} image={image}
      open={() => setFailed(!openSuperAgentDesign(item.target, item.source))} />)}
    {failed && <span role="alert">{t('conversation.capabilities.designUnavailable')}</span>}
  </div>
}
