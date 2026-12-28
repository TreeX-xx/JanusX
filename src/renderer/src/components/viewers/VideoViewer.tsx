// weave:workbench-files-windows — Video playback in both editor hosts.
import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { OpenFile } from '../../../../shared/editor'
import { MAX_REMOTE_BINARY_BYTES } from '../../../../shared/ipc/workspace'
import { parseRuntimeResource } from '../../../../shared/workspace-runtime'
import { useEditorStore } from '@/stores/editor'
import { ViewerActive } from './ViewerToolbar'

type VideoStatus = 'loading' | 'converting' | 'ready' | 'readError' | 'ffmpegMissing' | 'conversionLimit' | 'invalid'

export function VideoViewer({ file }: { file: OpenFile }) {
  const { t } = useTranslation('editor')
  const active = useContext(ViewerActive)
  const player = useRef<HTMLVideoElement>(null)
  const position = useRef(file.viewState?.videoTime ?? 0)
  const [status, setStatus] = useState<VideoStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const { absolutePath, size } = file
  const tooLarge = (size ?? 0) > MAX_REMOTE_BINARY_BYTES && Boolean(parseRuntimeResource(absolutePath))

  useEffect(() => {
    const video = player.current
    if (!video || tooLarge) return
    let disposed = false
    let leaseId: string | undefined
    let converted = false
    const close = (id: string) => void window.electron.file.closeVideoPreview(id).catch(() => {})
    const fallback = () => {
      if (!leaseId || disposed) return
      if (converted) return setStatus('invalid')
      converted = true
      setStatus('converting')
      video.removeAttribute('src')
      video.load()
      void window.electron.file.convertVideoPreview(leaseId).then(result => {
        if (disposed) return
        if ('error' in result) return setStatus(result.error)
        video.src = result.url
      }).catch(() => { if (!disposed) setStatus('invalid') })
    }
    video.onloadedmetadata = () => {
      // Chromium may accept just the audio track when the video codec is unsupported.
      if (!video.videoWidth || !video.videoHeight) return fallback()
      const time = position.current
      if (time > 0 && time < video.duration) video.currentTime = time
      setStatus('ready')
    }
    video.onerror = () => {
      if (!video.error) return
      if (video.error.code === MediaError.MEDIA_ERR_NETWORK) setStatus('readError')
      else fallback()
    }
    setStatus('loading')
    void window.electron.file.openVideoPreview(absolutePath).then(lease => {
      if (disposed) return close(lease.id)
      leaseId = lease.id
      video.src = lease.url
    }).catch(() => { if (!disposed) setStatus('readError') })
    return () => {
      disposed = true
      video.onloadedmetadata = null
      video.onerror = null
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
    if (!video.readyState || !video.videoWidth || video.seeking || video.error) return
    const time = video.ended ? 0 : video.currentTime
    const previous = position.current
    if (time === previous || (periodic && Math.abs(time - previous) < 1)) return
    position.current = time
    useEditorStore.getState().updateViewState(file.id, { videoTime: time })
  }

  const busy = !tooLarge && (status === 'loading' || status === 'converting')
  const message = tooLarge ? t('video.tooLarge', { limit: MAX_REMOTE_BINARY_BYTES / (1024 * 1024) })
    : status === 'ready' ? '' : t(`video.${status}`)
  return <div className="relative grid h-full w-full place-items-center" style={{ background: 'var(--shell-void)' }}>
    <video ref={player} controls playsInline preload="metadata" aria-label={file.name}
      className="absolute inset-0 h-full w-full object-contain" hidden={status !== 'ready'}
      onTimeUpdate={event => remember(event.currentTarget, true)}
      onPause={event => remember(event.currentTarget)}
      onSeeked={event => remember(event.currentTarget)}
      onEnded={event => remember(event.currentTarget)}
    />
    {message && <div className="flex flex-col items-center gap-3 px-4 text-center text-xs text-[var(--shell-muted)]"
      role={busy ? 'status' : 'alert'}>
      <span>{message}</span>
      {!tooLarge && !busy && <Button size="small" onClick={() => setAttempt(value => value + 1)}>{t('video.retry')}</Button>}
    </div>}
  </div>
}
