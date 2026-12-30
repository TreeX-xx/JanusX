// weave:agent-superagent-worker-results
import { useEffect, useState } from 'react'
import { parseWorkerReport, type WorkerReportDocument } from '@janus-agent/janus-agent/superagent/contracts/worker-report'

// Preview and verification warnings often mount together. Share the read but
// keep no payload cache after it settles or across workspace changes.
const pending = new Map<string, Promise<string>>()

export async function workerEvidenceText(workspaceId: string, resourceId: string) {
  const key = JSON.stringify([workspaceId, resourceId])
  const current = pending.get(key)
  if (current) return current
  const request = window.electron.superAgent!.readResource(workspaceId, resourceId)
    .then(row => row.text).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}

export function useWorkerDocument(workspaceId?: string, resourceId?: string, kind?: string) {
  const [saved, setSaved] = useState<{ key: string; doc: WorkerReportDocument }>()
  const key = JSON.stringify([workspaceId, resourceId])
  useEffect(() => {
    if (!resourceId || !workspaceId || !window.electron.superAgent?.readResource) return
    let current = true
    void workerEvidenceText(workspaceId, resourceId).then(text => {
      const doc = parseWorkerReport(text)
      if (current && doc) setSaved({ key, doc })
    }).catch(() => { /* The native reply remains readable without evidence. */ })
    return () => { current = false }
  }, [key, workspaceId, resourceId])
  return saved?.key === key && saved.doc.kind === kind ? saved.doc : undefined
}
