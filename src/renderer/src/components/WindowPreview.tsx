// weave:workbench-splits
import { useEffect, useState } from 'react'
import { Button, Input } from '@janusx/ui'
import { AppWindow, ArrowLeftRight, CircleAlert, Monitor, Pause, Play, RefreshCw, X } from 'lucide-react'
import type { PreviewError, PreviewSource, PreviewState } from '../../../shared/ipc/window-preview'
import { useI18n } from '@/i18n/useI18n'
import styles from './WindowPreview.module.css'

export default function WindowPreview() {
  const { t } = useI18n('control')
  const api = window.electron.windowPreview!
  const [state, setState] = useState<PreviewState>()
  useEffect(() => {
    const unsubscribe = api.onChange(setState)
    api.act('ready')
    return unsubscribe
  }, [api])
  if (!state) return null
  const { source, paused, near, waiting } = state
  const toggle = paused ? t('preview.resume') : t('preview.pause')
  return <section className={styles.panel} aria-label={t('preview.heading')} data-live={!!source} data-near={near}>
    <div className={styles.bar}>
      <strong title={source?.title}>{source?.app ?? (waiting ? 'Codex Live' : t('preview.select'))}</strong>
      {source && <>
        <Button variant="ghost" size="icon" title={toggle} aria-label={toggle} onClick={() => api.act('toggle')}>
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </Button>
        <Button variant="ghost" size="icon" title={t('preview.change')} aria-label={t('preview.change')}
          onClick={() => api.act('switch')}><ArrowLeftRight size={14} /></Button>
      </>}
      <Button variant="ghost" size="icon" title={t('preview.stop')} aria-label={t('preview.stop')}
        onClick={() => api.act('close')}><X size={15} /></Button>
    </div>
    {source ? <Feed key={source.pid + '-' + source.id} source={source} paused={paused} />
      : waiting ? <div className={styles.stage}>
          <div className={styles.message}>
            {waiting === 'target' ? t('preview.waiting') : t('preview.' + waiting)}
            <Button size="small" onClick={() => api.act('switch')}>{t('preview.select')}</Button>
          </div>
        </div>
      : <Picker select={select => api.act({ select })} />}
  </section>
}

function Picker({ select }: { select(source: PreviewSource): void }) {
  const { t } = useI18n('control')
  const [query, setQuery] = useState('')
  const [request, refresh] = useState({ permission: false })
  const [list, setList] = useState<PreviewSource[] | PreviewError>()
  useEffect(() => {
    let disposed = false
    setList(undefined)
    void window.electron.windowPreview!.list(request.permission)
      .then(value => { if (!disposed) setList(value) })
      .catch(() => { if (!disposed) setList('unavailable') })
    return () => { disposed = true }
  }, [request])
  const filtered = Array.isArray(list) ? list.filter(item =>
    (item.app + ' ' + item.title).toLowerCase().includes(query.trim().toLowerCase())) : []
  return <div className={styles.picker}>
    <p>{t('preview.hint')}</p>
    <div className={styles.filter}>
      <Input value={query} placeholder={t('preview.search')} aria-label={t('preview.search')}
        onChange={event => setQuery(event.target.value)} />
      <Button variant="ghost" size="icon" title={t('preview.refresh')} aria-label={t('preview.refresh')}
        disabled={!list} onClick={() => refresh({ permission: false })}><RefreshCw size={15} /></Button>
    </div>
    {!list ? <p role="status">{t('loading')}</p> : typeof list === 'string'
      ? <div className={styles.message} role="alert">
          <CircleAlert size={20} />{t('preview.' + list)}
          {list === 'permission' && <Button size="small" onClick={() => refresh({ permission: true })}>{t('preview.grant')}</Button>}
        </div>
      : !filtered.length ? <p role="status">{t('preview.empty')}</p>
      : filtered.map(item => <Button key={item.id} variant="ghost" className={styles.item} onClick={() => select(item)}>
          <AppWindow size={18} />
          <span><strong>{item.app}</strong><small title={item.title}>{item.title || '#' + item.id}</small></span>
          {item.display != null && <small><Monitor size={12} /> {item.display}</small>}
        </Button>)}
  </div>
}

function Feed({ source, paused }: { source: PreviewSource; paused: boolean }) {
  const { t } = useI18n('control')
  const [jpeg, setJpeg] = useState('')
  const [error, setError] = useState<PreviewError>()
  const [retry, retryNow] = useState(0)
  useEffect(() => {
    if (paused) return
    const api = window.electron.windowPreview!
    const session = crypto.randomUUID()
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    setError(undefined)
    setJpeg('')
    async function next() {
      const result = await api.frame(session, source.id, source.pid).catch(() => 'unavailable' as const)
      if (disposed) return
      if (typeof result === 'string') {
        setJpeg('')
        setError(result)
        api.stop(session)
        return
      }
      setJpeg(result.jpeg)
      timer = setTimeout(next, 160)
    }
    void next()
    return () => {
      disposed = true
      clearTimeout(timer)
      api.stop(session)
    }
  }, [source.id, source.pid, paused, retry])
  const status = paused ? t('preview.paused') : t('loading')
  return (
    <div className={styles.stage} aria-label={paused ? t('preview.paused') : t('preview.live')}>
      {error ? <div className={styles.message} role="alert">
        <CircleAlert size={20} />{t('preview.' + error)}
        <Button size="small" onClick={() => retryNow(retry + 1)} disabled={paused}>{t('preview.retry')}</Button>
      </div> : jpeg ? <img draggable={false} src={'data:image/jpeg;base64,' + jpeg}
        alt={source.app + ' ' + source.title} /> : <span>{status}</span>}
    </div>
  )
}
