import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { openWorkerDesign } from '@/design/open-preview'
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
  const items = livePreview ? [livePreview, ...saved.filter(item => item.source !== livePreview.source)] : saved
  if (!items.length) return null
  return <>
    {items.map(item => <button key={item.source} type="button" onClick={() => setFailed(!openWorkerDesign(item.target, item.source))}>
      {t('conversation.capabilities.openPreview')} · {item.label}
    </button>)}
    {failed && <span role="alert">{t('conversation.capabilities.designUnavailable')}</span>}
  </>
}
