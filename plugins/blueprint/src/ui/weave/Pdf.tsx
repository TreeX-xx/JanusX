// weave:blueprint-documents
import { Button } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
// The sandbox prohibits external workers. Load PDF.js' own in-process handler
// in this lazy chunk, without changing the plugin's CSP or fetching remote URLs.
import 'pdfjs-dist/build/pdf.worker.mjs'
import { ArrowLeft, ArrowRight } from '../WorkbenchIcons'
import { t } from '../i18n'

export default function Pdf({ data, thumbnail, fail }: { data: string; thumbnail: boolean; fail(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy>()
  const [number, setNumber] = useState(1)
  useEffect(() => {
    let live = true
    const task = getDocument({ data: Uint8Array.from(atob(data), c => c.charCodeAt(0)), useWorkerFetch: false,
      disableFontFace: true, useWasm: false, maxImageSize: 16_000_000 })
    void task.promise.then(pdf => { if (live) setDoc(pdf) }).catch(() => { if (live) fail() })
    return () => { live = false; void task.destroy().catch(() => {}) }
  }, [data, fail])
  useEffect(() => {
    if (!doc) return
    let live = true
    let cancel: (() => void) | undefined
    void doc.getPage(number).then(async page => {
      const el = canvas.current
      if (!el || !live) return
      const unit = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: (thumbnail ? 440 : 1200) / Math.max(unit.width, unit.height) })
      el.width = Math.ceil(viewport.width)
      el.height = Math.ceil(viewport.height)
      const render = page.render({ canvas: el, viewport })
      cancel = () => render.cancel()
      await render.promise
      page.cleanup()
    }).catch(() => { if (live) fail() })
    return () => { live = false; cancel?.() }
  }, [doc, number, fail, thumbnail])
  return <>
    <canvas ref={canvas} aria-label={t('第 {0} 页', { 0: number })}/>
    {!thumbnail && doc && doc.numPages > 1 && <div className="wv-pages">
      <Button variant="plain" title={t('上一页')} disabled={number === 1} onClick={() => setNumber(number - 1)}><ArrowLeft/></Button>
      <small>{number} / {doc.numPages}</small>
      <Button variant="plain" title={t('下一页')} disabled={number === doc.numPages} onClick={() => setNumber(number + 1)}><ArrowRight/></Button>
    </div>}
  </>
}
