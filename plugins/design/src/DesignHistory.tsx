// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { Button, Input } from '@janusx/ui'
import { useEffect, useState } from 'react'
import type { DesignRevisions, DesignScope, RevisionAction } from '../../../src/shared/ipc/design'
import { designApi, setDesignSession, useDesignSessions, useI18n } from './client'
import styles from './DesignPanel.module.css'

export function DesignHistory({ owner, scope, source, lease, close }: {
  owner: string; scope: DesignScope; source: string; lease: string; close: () => void
}) {
  const { t, currentLanguage } = useI18n()
  const [data, setData] = useState<DesignRevisions>()
  const [name, setName] = useState('')
  const [restore, setRestore] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  async function refresh(change?: RevisionAction) {
    setBusy(true)
    setError(false)
    try {
      const next = await designApi.revisions(scope, source, lease, change)
      setData(next)
      setRestore('')
      if (change && 'board' in change && useDesignSessions.getState().sessions[owner]?.source === source) {
        setDesignSession(owner, { viewport: next.viewport })
        close()
      }
      if (change && 'save' in change) setName('')
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  useEffect(() => { void refresh() }, [])
  return <section className={styles.history} aria-label={t('common:design.history')}>
    {data?.boards.length ? <div>{data.boards.map(board => <Button variant="plain" className={styles.secondary}
      key={board} disabled={busy} onClick={() => void refresh({ board })}>{board}</Button>)}</div> : null}
    <form className={styles.saveForm} onSubmit={event => { event.preventDefault(); if (!busy && name.trim()) void refresh({ save: name }) }}>
      <Input placeholder={t('common:design.versionName')} aria-label={t('common:design.versionName')}
        value={name} maxLength={100} onChange={event => setName(event.target.value)} />
      <Button type="submit" variant="primary" className={styles.primary} disabled={busy || !name.trim()}>{t('common:design.checkpoint')}</Button>
    </form>
    {error && <p role="alert">{t('common:design.historyError')} <Button variant="plain" className={styles.secondary} onClick={() => void refresh()}>{t('common:design.retry')}</Button></p>}
    {data?.versions.map((version, index) => <div key={version.id} className={styles.version}>
      {version.thumbnail && <img src={version.thumbnail} alt="" width="64" height="40" />}
      <span><strong>{version.name === 'Auto' ? t('common:design.autosave') : version.name}</strong>
        <small>{new Date(version.created).toLocaleString(currentLanguage)}</small></span>
      {index === 0 ? <small>{t('common:design.latest')}</small> : data.restorable &&
        <Button variant="plain" className={styles.secondary} disabled={busy} onClick={() => restore === version.id
          ? void refresh({ restore, expected: data.versions[0].id }) : setRestore(version.id)}>
          {restore === version.id ? t('common:design.confirmRestore') : t('common:design.restore')}</Button>}
    </div>)}
  </section>
}
