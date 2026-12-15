import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PreviewAction } from './PreviewAction'
import { openSuperAgentDesign } from '@/design/open-preview'
import { useLiveWorkerPreviews, workerReportPreviews, type WorkerPreview } from '@/design/worker-previews'

export function WorkerPreviewActions({ workspaceId, workId, resourceId, conversationId }: {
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
    {items.map(item => <PreviewAction key={item.target.worktree + ':' + item.source} item={item} open={() => setFailed(!openSuperAgentDesign(item.target, item.source))} />)}
    {failed && <span role="alert">{t('conversation.capabilities.designUnavailable')}</span>}
  </>
}
