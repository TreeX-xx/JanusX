import { useEffect, useRef, useState } from 'react'
import type { HtmlPreviewLease } from '../../../../shared/ipc/workspace'

export function useHtmlPreviewDocument(content: string, workspacePath?: string, documentPath?: string) {
  const contentRef = useRef(content)
  contentRef.current = content
  const [lease, setLease] = useState<(HtmlPreviewLease & { content: string }) | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState<'open' | 'outside' | 'update' | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    setLease(null)
    setError(null)
    if (!workspacePath || !documentPath) return
    let cancelled = false
    let opened: HtmlPreviewLease | null = null
    const initialContent = contentRef.current
    const api = window.electron.file
    void api.openHtmlPreview({ workspacePath, documentPath, content: initialContent }).then(result => {
      opened = result
      if (cancelled) { void api.closeHtmlPreview(result.id).catch(() => {}); return }
      setLease({ ...result, content: initialContent })
    }).catch(cause => {
      if (!cancelled) setError(String(cause).includes('Preview document is outside the workspace') ? 'outside' : 'open')
    })
    return () => {
      cancelled = true
      if (opened) void api.closeHtmlPreview(opened.id).catch(() => {})
    }
  }, [workspacePath, documentPath, attempt])

  useEffect(() => {
    if (!lease || lease.content === content) return
    let cancelled = false
    void window.electron.file.updateHtmlPreview(lease.id, content).then(() => {
      if (cancelled) return
      setLease(current => current?.id === lease.id ? { ...current, content } : current)
      setRevision(value => value + 1)
      setError(null)
    }).catch(() => { if (!cancelled) setError('update') })
    return () => { cancelled = true }
  }, [content, lease])

  function refresh() {
    if (!lease || error) setAttempt(value => value + 1)
    else setRevision(value => value + 1)
  }

  return { refresh, url: lease ? `${lease.url}?janusxRevision=${revision}` : undefined, error, pending: Boolean(workspacePath && documentPath && !lease && !error) }
}
