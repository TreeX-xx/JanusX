import { designApi } from './client'
import { useEffect, useState } from 'react'
import type { DesignScope } from '../../../src/shared/ipc/design'

export function useDesignService({ workspaceId, worktree }: DesignScope, source: string) {
  const [preview, setPreview] = useState({ source: '', url: '', lease: '', error: '', disconnected: false })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!source) return
    const api = designApi
    const lease = crypto.randomUUID()
    let live = true
    setPreview({ source, url: '', lease, error: '', disconnected: false })
    const unsubscribe = api.onStopped(stopped => {
      if (stopped === lease && live) setPreview(p => ({ ...p, disconnected: true }))
    })
    api.open({ workspaceId, worktree }, source, lease).then(url => {
      if (live) setPreview(p => ({ ...p, url }))
    }).catch(e => {
      if (live) setPreview(p => ({ ...p, error: String(e.message ?? e) }))
    })
    return () => { live = false; unsubscribe(); void api.close(lease).catch(() => {}) }
  }, [workspaceId, worktree, source, attempt])
  return { preview, restart: () => setAttempt(n => n + 1) }
}
