// weave:workspace-storage
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, SettingsGroup } from '@janusx/ui'
import { ChevronRight, Copy, Folder, RefreshCw } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import type { WorkspaceDataItem, WorkspaceCleanupCategory } from '../../../shared/ipc/workspace-storage'
import styles from './WorkspaceStoragePanel.module.css'
import { StorageHelp } from './StorageHelp'

let dataRequest: Promise<WorkspaceDataItem[]> | undefined
const data = () => dataRequest ??= window.electron.workspaceStorage!.data().finally(() => { dataRequest = undefined })

export async function refreshWorkspaceDataRecords(): Promise<void> {
  const current = useWorkspaceStore.getState().workspaces
  const updated = await window.electron.workspace.list()
  for (const workspace of current) if (updated.find(item => item.id === workspace.id)?.path !== workspace.path) {
    useWorktreeStore.getState().clearWorkspace(workspace.id)
    if (!updated.some(item => item.id === workspace.id)) useWorkspaceStore.getState().removeWorkspace(workspace.id)
  }
  useWorkspaceStore.getState().setWorkspaces(updated)
  dataRequest = undefined
  window.dispatchEvent(new Event('janusx:workspace-data-changed'))
}

export async function relocateWorkspaceData(item: WorkspaceDataItem, mismatchMessage: string, addLabel: string, cancelLabel: string): Promise<void> {
  const selection = await window.electron.dialog.openDirectory()
  if (selection.canceled || !selection.filePaths[0]) return
  try { await window.electron.workspaceStorage!.relocate(item.id, selection.filePaths[0]) }
  catch (error) {
    if (!String(error).includes('WORKSPACE_IDENTITY_MISMATCH')) throw error
    const result = await window.electron.dialog.showMessageBox({ message: mismatchMessage, buttons: [addLabel, cancelLabel], defaultId: 1, cancelId: 1 })
    if (result.response !== 0) return
    const path = selection.filePaths[0]
    await window.electron.workspace.create({ name: path.split(/[\\/]/).filter(Boolean).pop() ?? path, path })
  }
  await refreshWorkspaceDataRecords()
}

export function WorkspaceDataPanel({ onReady }: { onReady: () => void }) {
  const { t, i18n } = useI18n('storage')
  const [items, setItems] = useState<WorkspaceDataItem[]>([])
  const [error, setError] = useState('')
  const [busyIds, setBusyIds] = useState<string[]>([])
  const locks = useRef(new Set<string>())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [sizes, setSizes] = useState<Record<string, number>>({})
  const [confirm, setConfirm] = useState<{ id: string; category: WorkspaceCleanupCategory | 'detach' }>()
  const refresh = useCallback(async () => {
    try { setItems(await data()); setError('') }
    catch (failure) { setError(String(failure)) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    if (window.electron?.workspaceStorage?.data) void refresh(); else setLoading(false)
    window.addEventListener('janusx:workspace-data-changed', refresh)
    return () => window.removeEventListener('janusx:workspace-data-changed', refresh)
  }, [refresh])
  useEffect(() => { if (!loading) onReady() }, [loading, onReady])
  const action = async (id: string, operation: () => Promise<unknown>) => {
    if (locks.current.has(id)) return
    locks.current.add(id); setBusyIds([...locks.current])
    setErrors(current => ({ ...current, [id]: '' }))
    try { await operation(); dataRequest = undefined; await refresh() }
    catch (failure) { setErrors(current => ({ ...current, [id]: String(failure) })) }
    finally { locks.current.delete(id); setBusyIds([...locks.current]) }
  }
  const matches = (item: WorkspaceDataItem, value: string) => value === 'all' || (value === 'attention' ? ['offline', 'failed', 'purging'].includes(item.status) : !!item.detachedAt)
  const visible = items.filter(item => matches(item, filter))
  const confirmAction = (item: WorkspaceDataItem) => {
    if (confirm?.id !== item.id) return
    const { category } = confirm
    void action(item.id, async () => {
      if (category === 'detach') {
        try {
          for (const id of item.workspaceIds) {
            if (!(await window.electron.workspace.delete(id)).success) throw new Error(t('storage:maintenance.removeFailed'))
          }
          if (!item.id.startsWith('unavailable:')) await window.electron.workspaceStorage!.detach(item.id)
        } finally { await refreshWorkspaceDataRecords() }
      } else await window.electron.workspaceStorage!.cleanup(item.id, category)
      setConfirm(current => current?.id === item.id ? undefined : current)
      setSizes(current => { const next = { ...current }; delete next[item.id]; return next })
    })
  }

  return <details className={styles.workspaceSection} open>
    <summary className={styles.sectionSummary}>
      <h3>{t('storage:maintenance.title')}</h3>
      <ChevronRight size={16} aria-hidden="true" />
    </summary>
    <div className={styles.explanation}>
      <p className={styles.muted}>{t('storage:maintenance.summary')}</p>
      <StorageHelp label={t('storage:retentionPolicy')} paragraphs={[t('storage:maintenance.policy')]} />
    </div>
    <div className={styles.toolbar}>
      <div className={styles.filters} role="group" aria-label={t('storage:maintenance.filterLabel')}>
        {['all', 'attention', 'detached'].map(value => (
          <Button key={value} variant="tab" size="small" aria-pressed={filter === value} onClick={() => setFilter(value)}>
            {t(`storage:maintenance.filter.${value}`)}
            <span>{items.filter(item => matches(item, value)).length}</span>
          </Button>
        ))}
      </div>
      <Button variant="ghost" size="small" disabled={loading} onClick={() => { dataRequest = undefined; void refresh() }}>
        <RefreshCw size={13} aria-hidden="true" />{t('storage:check')}
      </Button>
    </div>
    <SettingsGroup>
      {error && <p role="alert">{error}</p>}
      {loading && <p className={styles.empty} role="status">{t('storage:checking')}</p>}
      {!loading && !error && !visible.length && <p className={styles.empty}>{t(items.length ? 'storage:maintenance.filterEmpty' : 'storage:maintenance.empty')}</p>}
      {visible.map(item => {
        const busy = busyIds.includes(item.id)
        const status = t(`storage:maintenance.status.${item.status}`)
        const canDetach = item.actions.detach && (item.status === 'offline' || !item.workspaceIds.length)
        return <article className={styles.dataItem} key={item.id} aria-label={item.name} aria-busy={busy}>
          <div className={styles.identity}>
            <Folder size={17} strokeWidth={1.6} aria-hidden="true" />
            <div>
              <div className={styles.heading}>
                <strong className={styles.workspaceName} title={item.name}>{item.name}</strong>
                <span className={styles.status} data-status={item.status} title={status} role="status">{status}</span>
              </div>
              <code className={styles.workspacePath} dir="auto">{item.path}</code>
              {item.status === 'offline' && <p className={styles.muted}>{t('storage:maintenance.offlineHelp')}</p>}
              {item.expiresAt && <p className={styles.muted}>{t('storage:maintenance.expires', { date: new Date(item.expiresAt).toLocaleDateString(i18n.language) })}</p>}
            </div>
          </div>
          <div className={styles.actions}>
            {item.actions.relocate && (
              <Button variant={item.status === 'offline' ? 'secondary' : 'ghost'} size="small" disabled={busy} onClick={() => void action(item.id, () => relocateWorkspaceData(item, t('storage:maintenance.mismatch'), t('storage:maintenance.addNew'), t('storage:maintenance.cancel')))}>
                {t('storage:maintenance.relocate')}
              </Button>
            )}
            {item.actions.restore && (
              <Button size="small" disabled={busy} onClick={() => void action(item.id, async () => {
                await window.electron.workspaceStorage!.restore(item.id)
                await refreshWorkspaceDataRecords()
              })}>{t('storage:maintenance.restore')}</Button>
            )}
            {canDetach && <Button variant="ghost" size="small" disabled={busy} onClick={() => setConfirm({ id: item.id, category: 'detach' })}>{t('storage:maintenance.removeRecord')}</Button>}
            {item.actions.purge && <Button variant="danger" size="small" disabled={busy} onClick={() => setConfirm({ id: item.id, category: 'all' })}>{t('storage:maintenance.clearAll')}</Button>}
          </div>
          {item.target && <details className={styles.storageDetails}>
            <summary>{t('storage:maintenance.details')}<ChevronRight size={14} aria-hidden="true" /></summary>
            <div className={styles.storageBody}>
              <div className={styles.location}>
                <span>{t('storage:destinationRoot')}</span>
                <code dir="auto">{item.target}</code>
                <Button variant="ghost" size="small" disabled={busy} onClick={() => void action(item.id, () => navigator.clipboard.writeText(item.target))}>
                  <Copy size={13} aria-hidden="true" />{t('storage:copy')}
                </Button>
              </div>
              <div className={styles.toolbar}>
                <div className={styles.actions}>
                  <Button size="small" disabled={busy} onClick={() => void action(item.id, async () => {
                    const size = await window.electron.workspaceStorage!.measure(item.id)
                    setSizes(current => ({ ...current, [item.id]: size }))
                  })}>{t('storage:maintenance.measure')}</Button>
                  {sizes[item.id] !== undefined && <span role="status">{(sizes[item.id] / 1024 / 1024).toFixed(2)} MiB</span>}
                </div>
                {item.actions.cleanup && <div className={styles.actions}>
                  <Button size="small" disabled={busy} onClick={() => setConfirm({ id: item.id, category: 'logs' })}>{t('storage:maintenance.clearLogs')}</Button>
                  <Button size="small" disabled={busy} onClick={() => setConfirm({ id: item.id, category: 'checkpoints' })}>{t('storage:maintenance.clearSnapshots')}</Button>
                </div>}
              </div>
            </div>
          </details>}
          {(errors[item.id] || item.error) && <p role="alert">{errors[item.id] || item.error}</p>}
          {busy && <p role="status" className={styles.muted}>{t('storage:maintenance.processing')}</p>}
          {confirm?.id === item.id && <div className={styles.confirm} role="group" aria-label={t('storage:maintenance.confirmTitle')}>
            <strong>{item.name} · {t('storage:maintenance.confirmTitle')}</strong>
            <p>{t(confirm.category === 'detach' ? 'storage:maintenance.confirmRemove' : confirm.category === 'checkpoints' ? 'storage:maintenance.confirmSnapshots' : confirm.category === 'all' ? 'storage:maintenance.confirmAll' : 'storage:maintenance.confirmLogs')}</p>
            <div className={styles.actions}>
              <Button disabled={busy} onClick={() => setConfirm(undefined)}>{t('storage:maintenance.cancel')}</Button>
              <Button variant="danger" disabled={busy} onClick={() => confirmAction(item)}>{t(confirm.category === 'detach' ? 'storage:maintenance.confirmRemoveAction' : 'storage:maintenance.confirm')}</Button>
            </div>
          </div>}
        </article>
      })}
    </SettingsGroup>
  </details>
}

/** Local notice appears only for the selected unavailable workspace; never a startup modal. */
export function WorkspaceUnavailableNotice() {
  const { t } = useI18n('storage')
  const activeId = useWorkspaceStore(state => state.activeWorkspaceId)
  const signature = useWorkspaceStore(state => state.workspaces.map(item => `${item.id}:${item.path}`).join('|'))
  const [item, setItem] = useState<WorkspaceDataItem>()
  const [error, setError] = useState('')
  const [dismissed, setDismissed] = useState<string>()
  const [busy, setBusy] = useState(false)
  const check = useCallback(async () => {
    const api = window.electron?.workspaceStorage
    if (!api?.data) return
    try { setItem((await data()).find(item => item.workspaceIds.includes(activeId ?? '') && item.status === 'offline')) }
    catch { /* General errors remain in data management. */ }
  }, [activeId])
  useEffect(() => { void check() }, [check, signature])
  useEffect(() => { window.addEventListener('janusx:workspace-data-changed', check); return () => window.removeEventListener('janusx:workspace-data-changed', check) }, [check])
  if (!item || dismissed === `${activeId}:${item.path}`) return null
  return <aside className={styles.unavailable} aria-label={t('storage:maintenance.status.offline')}>
    <strong>{t('storage:maintenance.unavailable')}</strong><code className={styles.path}>{item.path}</code>
    {error && <p role="alert">{error}</p>}
    <div className={styles.actions}>
      {item.target && <button type="button" disabled={busy} onClick={() => { setBusy(true); void relocateWorkspaceData(item, t('storage:maintenance.mismatch'), t('storage:maintenance.addNew'), t('storage:maintenance.cancel')).then(check).catch(failure => setError(String(failure))).finally(() => setBusy(false)) }}>{t('storage:maintenance.choose')}</button>}
      <button type="button" disabled={busy} onClick={() => { void check() }}>{t('storage:check')}</button>
      <button type="button" onClick={() => setDismissed(`${activeId}:${item.path}`)}>{t('storage:later')}</button>
    </div>
  </aside>
}
