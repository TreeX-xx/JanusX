// Note: .agents/notes/workbench/files/file-editor-experience.md — read-only STL preview.
import { useContext, useEffect, useRef, useState } from 'react'
import { Button } from '@janusx/ui'
import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { OpenFile } from '../../../../shared/editor'
import { ViewerAction, ViewerActive, ViewerToolbar } from './ViewerToolbar'
import { createStlPreviewScene } from './stl-preview-scene'
import type { StlMeshData } from './stl-preview.worker'
import './stl-viewer.css'

type PreviewStatus = 'loading' | 'ready' | 'readError' | 'invalid' | 'graphicsError' | { maxBytes: number }

export default function StlViewer({ file }: { file: OpenFile }) {
  const { t } = useTranslation('editor')
  const active = useContext(ViewerActive)
  const activeRef = useRef(active)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<ReturnType<typeof createStlPreviewScene>>()
  const [status, setStatus] = useState<PreviewStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const { absolutePath, mtime, size } = file

  useEffect(() => {
    activeRef.current = active
    scene.current?.setActive(active)
  }, [active])

  useEffect(() => {
    let disposed = false
    let worker: Worker | undefined
    setStatus('loading')
    void (async () => {
      const result = await window.electron.file.readStl(absolutePath)
      if (disposed) return
      if ('error' in result) {
        setStatus(result.error === 'too-large' ? { maxBytes: result.maxBytes } : 'readError')
        return
      }
      worker = new Worker(new URL('./stl-preview.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<StlMeshData | null>) => {
        worker?.terminate()
        if (disposed) return
        if (!data || !canvas.current) { setStatus('invalid'); return }
        try {
          scene.current = createStlPreviewScene(canvas.current, data, activeRef.current, () => setStatus('graphicsError'))
          setStatus('ready')
        } catch {
          setStatus('graphicsError')
        }
      }
      worker.onerror = () => {
        worker?.terminate()
        if (!disposed) setStatus('invalid')
      }
      worker.postMessage(result.bytes, [result.bytes])
    })().catch(() => { if (!disposed) setStatus('readError') })
    return () => {
      disposed = true
      worker?.terminate()
      scene.current?.dispose()
      scene.current = undefined
    }
  }, [absolutePath, attempt, mtime, size])

  const ready = status === 'ready'
  const message = typeof status === 'object'
    ? t('stl.tooLarge', { limit: status.maxBytes / (1024 * 1024) })
    : ready ? '' : t(`stl.${status}`)
  return <div className="stl-preview">
    <ViewerToolbar>
      <ViewerAction label={t('stl.reset')} disabled={!ready} onClick={() => scene.current?.reset()}>
        <RotateCcw size={15} aria-hidden="true" />
      </ViewerAction>
    </ViewerToolbar>
    <div className="stl-stage">
      <canvas key={`${attempt}:${mtime}:${size}`} ref={canvas} aria-label={t('stl.model')} aria-hidden={!ready} />
      {!ready && <div className="stl-message" role={status === 'loading' ? 'status' : 'alert'}>
        <span>{message}</span>
        {(status === 'readError' || status === 'graphicsError') && <Button size="small" onClick={() => setAttempt(value => value + 1)}>{t('stl.retry')}</Button>}
      </div>}
    </div>
  </div>
}
