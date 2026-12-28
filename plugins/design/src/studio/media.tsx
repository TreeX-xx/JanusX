import { useCallback, useEffect, useRef, useState } from 'react'
import { call, usePanel } from '../client'
import type { Picture, Draft } from './ImageLibrary'
import type { ComposeRequest, PhotoRecord, StudioAction } from '../../../../src/shared/design/studio'
import './image-library.css'
import './studio.css'
import './canvas.css'
import './integration.css'

export const studio = <T,>(action: StudioAction) => call<T>('studio', action)
export type Media = ReturnType<typeof useMedia>
export function toPicture(item: PhotoRecord): Picture {
  const date = new Date(item.created)
  const day = new Date()
  const today = day.toDateString()
  day.setDate(day.getDate() - 1)
  const group =
    date.toDateString() === today
      ? '今天'
      : date.toDateString() === day.toDateString()
        ? '昨天'
        : date.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: day.getFullYear() === date.getFullYear() ? undefined : 'numeric',
          })
  return {
    id: item.id,
    src: item.src,
    name: item.name,
    day: group,
    time: date.toTimeString().slice(0, 5),
    format: item.format.toUpperCase(),
    width: item.width,
    height: item.height,
    favorite: item.favorite,
    asset: item.asset,
    session: item.origin?.session,
    engine: item.origin?.engine,
    prompt: item.origin?.prompt.replace(/^\[Design image\][^\n]*\n/, ''),
  }
}
export function FullImage({ picture }: { picture: Picture }) {
  const [image, setImage] = useState<{ id: string; src: string }>()
  useEffect(() => {
    let live = true
    void studio<string>({ type: 'photo', id: picture.id })
      .then((src) => {
        if (live) setImage({ id: picture.id, src })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [picture.id])
  return <img src={image?.id === picture.id ? image.src : picture.src} alt={picture.name} draggable={false} />
}
export function useMedia(active: boolean) {
  const [records, setRecords] = useState<PhotoRecord[]>([])
  const [notice, setNotice] = useState('')
  const canUse = usePanel((s) => s.context?.allowHistory !== false && !!s.context?.studio)
  const file = useRef<HTMLInputElement>(null)
  const complete = useRef<(p: Picture) => void>()
  const error = useCallback((e: unknown) => setNotice((e instanceof Error ? e.message : String(e)).slice(0, 180)), [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3800)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!active || !canUse) return
    let version = 0
    const reload = () => {
      const id = ++version
      void studio<PhotoRecord[]>({ type: 'list' })
        .then((list) => {
          if (version === id) setRecords(list)
        })
        .catch(error)
    }
    reload()
    window.addEventListener('janusx:media', reload)
    return () => {
      version++
      window.removeEventListener('janusx:media', reload)
    }
  }, [active, canUse, error])
  function readFile(f: File, done: (pic: Picture) => void) {
    if (!['image/png', 'image/webp', 'image/jpeg'].includes(f.type) || f.size > 8 * 1024 * 1024) {
      error('请使用 8 MB 以内的 PNG、JPEG 或 WebP 图片')
      return
    }
    const reader = new FileReader()
    reader.onerror = () => error('图片读取失败')
    reader.onload = () =>
      void studio<PhotoRecord>({ type: 'import', name: f.name.slice(0, 256) || 'Image', data: String(reader.result) })
        .then((record) => {
          setRecords((old) => [record, ...old.filter((p) => p.id !== record.id)])
          done(toPicture(record))
        })
        .catch(error)
    reader.readAsDataURL(f)
  }
  const input = (
    <input
      type="file"
      accept="image/png,image/webp,image/jpeg"
      hidden
      ref={file}
      onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f && complete.current) readFile(f, complete.current)
      }}
    />
  )
  function onImport(done: (pic: Picture) => void) {
    complete.current = done
    file.current?.click()
  }
  async function compose(draft: Draft) {
    const request: ComposeRequest = { text: draft.text, count: draft.count, ratio: draft.ratio, reference: draft.reference?.id }
    try {
      const target = await call<{ terminal: string; thread: string }>('composeImage', request)
      setNotice('已加入当前 Codex 会话，完成后图片会出现在图库中')
      return target
    } catch (e) {
      error(e)
      return undefined
    }
  }
  const link = async (id: string, source: string) => {
    if (id !== 'alpine') await studio({ type: 'link', id, source })
  }
  const render = (pic: Picture) => <img alt={pic.name} src={pic.src} draggable={false} />
  return {
    records,
    photos: records.map(toPicture),
    render,
    readFile,
    input,
    onImport,
    notice,
    setNotice,
    error,
    link,
    compose,
    canUse,
  }
}
