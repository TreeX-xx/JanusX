import { useEffect, useState } from 'react'
import { ArrowRight, Link2, RefreshCw, Server } from 'lucide-react'
import type { DesignScope } from '../../../src/shared/ipc/design'
import { localPageUrl, managedPage, type DesignPageService } from '../../../src/shared/design/targets'
import { designApi, useI18n } from './client'
import { DesignFormHeading } from './DesignActionMark'
import { DesignSelect } from './DesignSelect'
import styles from './DesignPanel.module.css'

function serviceKey(item: DesignPageService) {
  return item.origin + managedPage(item, '/')
}

function serviceLabel({ origin, config, project }: DesignPageService) {
  return project === '.' ? `${origin} · ${config}` : `${origin} · ${config} · ${project}`
}

export function DesignProjectPage({ scope, select, cancel }: { scope: DesignScope; select: (source: string) => void; cancel: () => void }) {
  const { t } = useI18n()
  const [services, setServices] = useState<DesignPageService[]>([])
  const [serviceId, setServiceId] = useState('')
  const [address, setAddress] = useState('')
  const [route, setRoute] = useState('/')
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  const { workspaceId, worktree } = scope
  useEffect(() => {
    let live = true
    designApi.services({ workspaceId, worktree }).then(items => {
      if (live) {
        setServices(items)
        setServiceId(id => items.some(item => serviceKey(item) === id) ? id : '')
        setError('')
      }
    }).catch(reason => { if (live) setError(String(reason)) })
    return () => { live = false }
  }, [workspaceId, worktree, revision])
  const selected = services.find(item => serviceKey(item) === serviceId)
  function open() {
    if (serviceId && !selected) {
      setError(t('common:design.serviceUnavailable'))
      return
    }
    try {
      if (!selected) { select(localPageUrl(address.trim()).href); return }
      const target = managedPage(selected, route.trim())
      const unique = selected.managed && services.filter(item => item.managed && item.project === selected.project && item.config === selected.config).length === 1
      select(unique ? target : new URL(route.trim(), selected.origin).href)
    } catch { setError(t(selected ? 'common:design.invalidRoute' : 'common:design.invalidAddress')) }
  }
  return <div className={styles.formPage}>
    <DesignFormHeading kind="projectPage" />
    <form className={styles.startForm} onSubmit={event => { event.preventDefault(); open() }}>
      <div className={styles.serviceRow}>
        <DesignSelect label={t('common:design.service')} value={serviceId} onChange={value => { setServiceId(value); setError('') }}
          options={[
            { value: '', label: t('common:design.manualAddress'), icon: <Link2 aria-hidden /> },
            ...services.map(item => ({ value: serviceKey(item), label: serviceLabel(item), icon: <Server aria-hidden /> })),
          ]} />
        <button className={styles.icon} title={t('common:design.refreshServices')} aria-label={t('common:design.refreshServices')}
          type="button" onClick={() => refresh(n => n + 1)}><RefreshCw /></button>
      </div>
      <label className={styles.field}>{t(selected ? 'common:design.route' : 'common:design.localAddress')}
        {selected ? <input required value={route} placeholder="/settings" onChange={e => setRoute(e.target.value)} />
          : <input required autoFocus value={address} placeholder="http://localhost:5173/settings" onChange={e => setAddress(e.target.value)} />}
      </label>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <footer className={styles.footer}>
        <button className={styles.secondary} type="button" onClick={cancel}>{t('common:design.cancel')}</button>
        <button className={styles.primary} disabled={!(selected ? route : address).trim()}>{t('common:design.projectPage')}<ArrowRight /></button>
      </footer>
    </form>
  </div>
}
