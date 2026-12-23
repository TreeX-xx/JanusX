import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Monitor } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@janusx/ui'
import { superAgentDesignSessionKey, useDesignSessions } from '@/design/session-state'
import styles from './SuperAgentBoard.module.css'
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
      const preview = entries.find(row => row.target.workspaceId === work.workspaceId && row.target.workId === work.id && row.target.conversationId === conversationId &&
        (!row.executionId || row.executionId === (work.latestExecutionId ?? item.view?.worker?.executionId)))
      if (!capture(sessions, preview)) continue
      if (items.length === 3 && featured.length) return []
      featured.push(item.id)
    }
    return featured
  }))
}

function TilePreview({ item, open }: { item: WorkerPreview; open(): void }) {
  const { t } = useTranslation('terminal')
  const image = usePreviewThumbnail(item)
  // Only show the existing capture from this exact Worker and Design source.
  // No task should start a new page or request an arbitrary image on its own.
  if (!image) return <PreviewAction item={item} open={open} />
  return <Button type="button" variant="plain" className={styles.thumbnail} onClick={open} title={item.label}
    aria-label={t('conversation.capabilities.openPreview') + ' · ' + item.label}>
    <span><Monitor size={13} aria-hidden="true" />{item.label}</span><img loading="lazy" src={image} alt={item.label} />
  </Button>
}

export function WorkerPreviewActions({ workspaceId, workId, resourceId, conversationId, thumbnail, reportOnly, executionId }: {
  thumbnail?: boolean; reportOnly?: boolean
  executionId?: string | null
  workspaceId: string; workId: string; resourceId?: string; conversationId: string
}) {
  const { t } = useTranslation('terminal')
  const saved = useReportPreviews(workspaceId, workId, resourceId, conversationId)
  const livePreview = useLiveWorkerPreviews(s => !reportOnly && s.entries.find(item =>
    item.target.workspaceId === workspaceId && item.target.workId === workId && item.target.conversationId === conversationId &&
    (!item.executionId || item.executionId === executionId)))
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [workspaceId, workId, resourceId, conversationId])
  const items = livePreview && !saved.some(item => item.source === livePreview.source && item.target.worktree === livePreview.target.worktree) ? [livePreview, ...saved] : saved
  if (!items.length) return null
  return <>
    {items.map(item => {
      const Action = thumbnail ? TilePreview : PreviewAction
      return <Action key={item.target.worktree + ':' + item.source} item={item} open={() => setFailed(!openSuperAgentDesign(item.target, item.source))} />
    })}
    {failed && <span role="alert">{t('conversation.capabilities.designUnavailable')}</span>}
  </>
}
