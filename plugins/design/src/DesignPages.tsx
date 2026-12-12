// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { Button, Input } from '@janusx/ui'
import { Check, FolderOpen, Pencil, Plus, Unlink } from 'lucide-react'
import { useState } from 'react'
import type { DesignEntry, DesignPageLink, DesignScope, PageChange } from '../../../src/shared/ipc/design'
import { designLabel } from '../../../src/shared/design/targets'
import { isStandalone } from '../../../src/shared/design/standalone'
import { designApi, useI18n, useDesignSessions } from './client'
import { invalidateDesignLibrary } from './library-cache'
import { DesignSelect } from './DesignSelect'
import styles from './DesignPanel.module.css'

export function DesignPages({ group, scope, source, entries, owner, select, update }: {
  group: DesignEntry; scope: DesignScope; source: string; entries: DesignEntry[]; owner: string
  select: (source: string) => void; update: (entry: DesignEntry) => void
}) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [draft, setDraft] = useState<DesignPageLink>()
  const [confirm, setConfirm] = useState('')
  const independent = isStandalone(group.source)
  const pages = [group, ...(group.pages ?? [])]
  const candidates = entries.filter(item => !item.pages?.length && !pages.some(page => page.source === item.source)
    && !entries.some(parent => parent.pages?.some(page => page.source === item.source)))
  const rename = !!draft && pages.some(page => page.source === draft.source)
  const current = () => useDesignSessions.getState().sessions[owner]?.source === source
  async function change(action: PageChange) {
    setBusy(true)
    setError(false)
    try {
      const result = await designApi.pages(scope, group.source, action)
      invalidateDesignLibrary(independent ? undefined : scope)
      if (!current()) return
      update(result)
      setConfirm('')
      setDraft(undefined)
      if (action.operation === 'remove' && action.target === source) select(group.source)
      if (action.operation === 'add') select(action.target)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  async function pick() {
    setBusy(true)
    setError(false)
    try {
      const file = await designApi.pick(scope)
      if (file && current()) {
        if (pages.some(page => page.source === file)) { setError(true); return }
        setDraft({ source: file, name: file.split('/').pop()!.replace(/\.[^.]+$/, '').slice(0, 100) })
      }
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  return <section className={styles.history} aria-label={t('common:design.pages')}>
    {pages.map((page, index) => <div key={page.source} className={styles.version}>
      <Button variant="plain" className={styles.pageLink} aria-current={source === page.source ? 'page' : undefined}
        title={independent ? page.name : designLabel(page.source)} disabled={busy} onClick={() => select(page.source)}>
        {page.source === source && <Check />}<span>{page.name}</span>
      </Button>
      {index > 0 && <>
        <Button variant="plain" className={styles.icon} disabled={busy} aria-label={t('common:design.renamePage', { name: page.name })}
          onClick={() => { setConfirm(''); setDraft(page) }}><Pencil /></Button>
        <Button variant="plain" className={confirm === page.source ? styles.secondary : styles.icon}
          disabled={busy} title={t('common:design.unlinkHint')} aria-label={t('common:design.unlinkPage', { name: page.name })}
          onClick={() => confirm === page.source ? void change({ operation: 'remove', target: page.source }) : setConfirm(page.source)}>
          {confirm === page.source ? t('common:design.confirmUnlink') : <Unlink />}</Button>
      </>}
    </div>)}
    {draft ? <form className={styles.saveForm} onSubmit={event => {
      event.preventDefault()
      if (!busy && draft.name.trim()) void change({ operation: rename ? 'rename' : 'add', name: draft.name.trim(), target: draft.source })
    }}>
      {!rename && candidates.some(item => item.source === draft.source) && <DesignSelect label={t('common:design.choosePage')}
        value={draft.source} options={candidates.map(item => ({ value: item.source, label: item.name }))} disabled={busy}
        onChange={value => setDraft(candidates.find(item => item.source === value))} />}
      <Input aria-label={t('common:design.pageName')} maxLength={100} value={draft.name} disabled={busy}
        onChange={event => setDraft({ ...draft, name: event.target.value })} />
      <Button type="submit" variant="primary" size="small" disabled={busy || !draft.name.trim()}>
        {t(rename ? 'common:design.rename' : 'common:design.addPage')}
      </Button>
      <Button variant="plain" type="button" className={styles.secondary} disabled={busy} onClick={() => setDraft(undefined)}>{t('common:design.cancel')}</Button>
    </form> : <div className={styles.pageActions}>
      {!independent && <Button variant="plain" className={styles.secondary} disabled={busy} onClick={() => void pick()}>
        <FolderOpen />{t('common:design.linkFile')}</Button>}
      {candidates.length > 0 && <Button variant="plain" className={styles.secondary} disabled={busy} onClick={() => setDraft(candidates[0])}>
        <Plus />{t('common:design.linkSaved')}</Button>}
      {independent && !candidates.length && t('common:design.noPages')}
    </div>}
    {error && <p role="alert">{t('common:design.pageError')}</p>}
  </section>
}
