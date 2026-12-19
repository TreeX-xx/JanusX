// weave:blueprint-documents
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { FileText } from '../WorkbenchIcons'
import { weave, type Original } from './api'
import { extension, type Item } from './model'

const Pdf = lazy(() => import('./Pdf'))
const media = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf']
export const isText = (item: Item) => ['md', 'txt', 'json'].includes(extension(item))
type Media = { data: string; bytes: number }
export function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'
}

// Read only visible cards. A queued read belongs to this mounted, hash-keyed
// preview and is cancelled when the user leaves the page or scrolls past it.
export function AssetPreview({ item, thumbnail = false }: { item: Item; thumbnail?: boolean }) {
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(!thumbnail)
  const [content, setContent] = useState<Media | string>()
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const ext = extension(item)
  const supported = isText(item) || media.includes(ext)
  useEffect(() => {
    if (!thumbnail || !supported) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [thumbnail, supported])
  useEffect(() => {
    if (!visible || !supported || failed) return
    const request = new AbortController()
    const { signal } = request
    const { ref, hash } = item
    const read = isText(item)
      ? weave<Original>({ op: 'read', ref }, signal).then(value => {
        if (value.hash !== hash) throw Error('stale')
        return value.text.slice(0, 450)
      })
      : weave<Media>({ op: 'media', ref, hash }, signal).then(value => {
        if (!value.data) throw Error('unavailable')
        return value
      })
    void read.then(value => { if (!signal.aborted) setContent(value) }).catch(() => { if (!signal.aborted) fail() })
    return () => { request.abort(); setContent(undefined) }
  }, [visible, supported, failed, item.ref, item.hash, fail])
  return <span ref={host} className={thumbnail ? 'wv-thumb' : 'wv-media'} data-extension={ext}>
    {!supported || failed || content === undefined ? <>
      <FileText size={29}/><small>{ext.toUpperCase() || t('文件')}</small>
      {!thumbnail && <small>{!supported || failed ? t('无法在此预览，请在工作区打开。') : t('正在读取原文…')}</small>}
    </> : typeof content === 'string' ? <span className="wv-excerpt">{content}</span> :
      <>
        {ext === 'pdf' ? <Suspense fallback={<FileText size={26}/>}><Pdf data={content.data} thumbnail={thumbnail} fail={fail}/></Suspense> :
          <img alt={item.title} src={'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + content.data} onError={fail}/>}
        {!thumbnail && <small>{sizeLabel(content.bytes)}</small>}
      </>}
  </span>
}
