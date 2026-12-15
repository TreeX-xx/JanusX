// Note: .agents/notes/workbench/files/file-editor-experience.md — WebM playback in both editor hosts.
import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { OpenFile } from '../../../../shared/editor'
import { MAX_REMOTE_BINARY_BYTES } from '../../../../shared/ipc/workspace'
import { parseRuntimeResource } from '../../../../shared/workspace-runtime'
import { useEditorStore } from '@/stores/editor'
import { ViewerActive } from './ViewerToolbar'

type VideoStatus = 'loading' | 'ready' | 'readError' | 'invalid'

export function VideoViewer({ file }: { file: OpenFile }) {
  const { t } = useTranslation('editor')
  const active = useContext(ViewerActive)
  const player = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<VideoStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const { absolutePath, size } = file
  const tooLarge = (size ?? 0) > MAX_REMOTE_BINARY_BYTES && Boolean(parseRuntimeResource(absolutePath))

  useEffect(() => {
    const video = player.current
    if (!video || tooLarge) return
    let disposed = false
    let leaseId: string | undefined
    const close = (id: string) => void window.electron.file.closeVideoPreview(id).catch(() => {})
    setStatus('loading')
    void window.electron.file.openVideoPreview(absolutePath).then(lease => {
      if (disposed) return close(lease.id)
      leaseId = lease.id
      video.src = lease.url
    }).catch(() => { if (!disposed) setStatus('readError') })
    return () => {
      disposed = true
      video.pause()
      video.removeAttribute('src')
      video.load()
      if (leaseId) close(leaseId)
    }
  }, [absolutePath, attempt, tooLarge])

  useEffect(() => {
    if (!active) player.current?.pause()
  }, [active])

  function remember(video: HTMLVideoElement, periodic = false) {
    if (!video.readyState || video.seeking || video.error) return
    const time = video.ended ? 0 : video.currentTime
    const previous = file.viewState?.videoTime ?? 0
    if (time === previous || (periodic && Math.abs(time - previous) < 1)) return
    useEditorStore.getState().updateViewState(file.id, { videoTime: time })
  }

  const message = tooLarge ? t('video.tooLarge', { limit: MAX_REMOTE_BINARY_BYTES / (1024 * 1024) })
    : status === 'ready' ? '' : t(`video.${status}`)
  return <div className="relative grid h-full w-full place-items-center" style={{ background: 'var(--shell-void)' }}>
    <video ref={player} controls playsInline preload="metadata" aria-label={file.name}
      className="absolute inset-0 h-full w-full object-contain" hidden={status !== 'ready'}
      onLoadedMetadata={({ currentTarget: video }) => {
        const time = file.viewState?.videoTime ?? 0
        if (time > 0 && time < video.duration) video.currentTime = time
        setStatus('ready')
      }}
      onTimeUpdate={event => remember(event.currentTarget, true)}
      onPause={event => remember(event.currentTarget)}
      onSeeked={event => remember(event.currentTarget)}
      onEnded={event => remember(event.currentTarget)}
      onError={({ currentTarget: video }) => {
        if (video.error) setStatus(video.error.code === MediaError.MEDIA_ERR_NETWORK ? 'readError' : 'invalid')
      }}
    />
    {message && <div className="flex flex-col items-center gap-3 px-4 text-center text-xs text-[var(--shell-muted)]"
      role={!tooLarge && status === 'loading' ? 'status' : 'alert'}>
      <span>{message}</span>
      {!tooLarge && status !== 'loading' && <Button size="small" onClick={() => setAttempt(value => value + 1)}>{t('video.retry')}</Button>}
    </div>}
  </div>
}
