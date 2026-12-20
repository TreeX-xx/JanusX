import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@janusx/ui'
import { superAgentDesignSessionKey, useDesignSessions } from '@/design/session-state'
import styles from './SuperAgentBoard.module.css'
import { PreviewAction } from './PreviewAction'
import { openSuperAgentDesign } from '@/design/open-preview'
import { useLiveWorkerPreviews, workerReportPreviews, type WorkerPreview } from '@/design/worker-previews'

function TilePreview({ item, open }: { item: WorkerPreview; open(): void }) {
  const { t } = useTranslation('terminal')
  const key = superAgentDesignSessionKey(item.target)
  const image = useDesignSessions(state => {
    const session = state.sessions[key]
    return session?.source === item.source ? session.thumbnail : undefined
  })
  // Only show the existing capture from this exact Worker and Design source.
  // No task should start a new page or request an arbitrary image on its own.
  if (!image?.startsWith('data:image/jpeg;base64,')) return <PreviewAction item={item} open={open} />
  return <Button type="button" variant="plain" className={styles.thumbnail} onClick={open}
    aria-label={t('conversation.capabilities.openPreview') + ' · ' + item.label}>
    <span>{item.label}</span><img loading="lazy" src={image} alt={item.label} />
  </Button>
}

export function WorkerPreviewActions({ workspaceId, workId, resourceId, conversationId, thumbnail }: {
  thumbnail?: boolean
  workspaceId: string; workId: string; resourceId?: string; conversationId: string
}) {
  const { t } = useTranslation('terminal')
  const [result, setResult] = useState<{ resource: string; items: WorkerPreview[] }>()
  const livePreview = useLiveWorkerPreviews(s => s.entries.find(item => item.target.workspaceId === workspaceId && item.target.workId === workId))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!resourceId) return
    let live = true
    setFailed(false)
    void workerReportPreviews(workspaceId, workId, resourceId, conversationId).then(items => {
      if (live) setResult({ resource: resourceId, items })
    }).catch(() => {})
    return () => { live = false }
  }, [workspaceId, workId, resourceId, conversationId])
  const saved = result?.resource === resourceId ? result?.items ?? [] : []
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
