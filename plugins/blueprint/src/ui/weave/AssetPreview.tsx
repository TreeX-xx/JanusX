// weave:blueprint-documents
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { FileText } from '../WorkbenchIcons'
import { weave, type Original } from './api'
import { extension, type Item } from './model'
import { assetSummary, type AssetSummary } from './asset-summary'

const Pdf = lazy(() => import('./Pdf'))
const media = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'pdf']
export const isText = (item: Item) => ['md', 'txt', 'json'].includes(extension(item))
type Media = { data: string; bytes: number }
export function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  return bytes < 1024 * 1024 ? (bytes / 1024).toFixed(1) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB'
}

// Read visible cards only. Retain small text summaries until the hash changes,
// but release off-screen media and cancel outstanding requests on scroll.
function usePreview(item: Item, thumbnail: boolean) {
  const host = useRef<HTMLElement>(null)
  const [visible, setVisible] = useState(!thumbnail)
  const [content, setContent] = useState<Media | AssetSummary>()
  const [failed, setFailed] = useState(false)
  const fail = useCallback(() => setFailed(true), [])
  const ext = extension(item)
  const text = isText(item)
  const supported = text || media.includes(ext)
  const summarized = text && !!content
  useEffect(() => {
    if (!thumbnail || !supported || summarized) return
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(host.current!)
    return () => observer.disconnect()
  }, [thumbnail, supported, summarized])
  useEffect(() => {
    if (!visible || !supported || failed || summarized) return
    const request = new AbortController()
    const { signal } = request
    const { ref, hash } = item
    const read = text
      ? weave<Original>({ op: 'read', ref }, signal).then(value => {
        if (value.hash !== hash) throw Error('stale')
        return assetSummary(value.text, ext)
      })
      : weave<Media>({ op: 'media', ref, hash }, signal).then(value => {
        if (!value.data) throw Error('unavailable')
        return value
      })
    void read.then(value => { if (!signal.aborted) setContent(value) }).catch(() => { if (!signal.aborted) fail() })
    return () => { request.abort(); if (!text) setContent(undefined) }
  }, [visible, supported, failed, item.ref, item.hash, fail, ext, text, summarized])
  return { host, content, failed, fail, supported, ext }
}

export function TextPreview({ item }: { item: Item }) {
  const { host, content, failed } = usePreview(item, true)
  const summary = content && 'text' in content ? content : undefined
  const title = summary?.title && summary.title !== item.title ? summary.title : undefined
  return <>
    <strong ref={host}>{title ?? item.title}</strong>
    {title && <small>{item.title}</small>}
    <span className="wv-abstract">{failed ? t('无法在此预览，请在工作区打开。') : summary?.text}</span>
  </>
}

export function AssetPreview({ item, thumbnail = false }: { item: Item; thumbnail?: boolean }) {
  const { host, content, failed, fail, supported, ext } = usePreview(item, thumbnail)
  return <span ref={host} className={thumbnail ? 'wv-thumb' : 'wv-media'} data-extension={ext}>
    {!supported || failed || content === undefined ? <>
      <FileText size={29}/><small>{ext.toUpperCase() || t('文件')}</small>
      {!thumbnail && <small>{!supported || failed ? t('无法在此预览，请在工作区打开。') : t('正在读取原文…')}</small>}
    </> : 'text' in content ? <span className="wv-excerpt">{content.title && <b>{content.title}</b>}{content.text}</span> :
      <>
        {ext === 'pdf' ? <Suspense fallback={<FileText size={26}/>}><Pdf data={content.data} thumbnail={thumbnail} fail={fail}/></Suspense> :
          <img alt={item.title} src={'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + content.data} onError={fail}/>}
        {!thumbnail && <small>{sizeLabel(content.bytes)}</small>}
      </>}
  </span>
}
