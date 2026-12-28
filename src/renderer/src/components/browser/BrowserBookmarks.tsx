import { Button, Input, ScrollArea, Select } from '@janusx/ui'
import { ChevronDown, ChevronRight, ExternalLink, FileCode2, Folder, FolderPlus, Globe, Pencil, Star, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { useI18n } from '@/i18n/useI18n'
import {
  bookmarkAddress, bookmarkKey, bookmarkUrl, moveBookmark, removeBookmarkFolder,
  type BookmarkFolder, type BrowserBookmark,
} from '../../../../shared/browser-bookmarks'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import type { BookmarkControls } from './useBrowserBookmarks'
import styles from './BrowserBookmarks.module.css'

type Entry = BookmarkFolder | BrowserBookmark

export function BookmarkShortcuts({ controls }: { controls: BookmarkControls }) {
  const { t } = useI18n('common')
  const { links, open, error } = controls
  return <>
    {!!links.length && <section className={styles.shortcuts} aria-label={t('browser.bookmarks')}>
      <Button variant="plain" className={styles.heading} aria-label={t('browser.bookmarkManage')} onClick={() => controls.show()}>
        <Star size={14} />{t('browser.bookmarks')}<ChevronRight size={14} />
      </Button>
      <div className={styles.tiles}>
        {links.slice(0, 8).map(item => <Button variant="plain" className={styles.tile} key={item.id}
          title={bookmarkAddress(item.target)} onClick={event => void open(item, event.metaKey || event.ctrlKey)}>
          <span aria-hidden="true">{Array.from(item.title)[0]?.toLocaleUpperCase()}</span>
          <span>{item.title}</span>
        </Button>)}
      </div>
    </section>}
    {error && !controls.panel && <div className={styles.error} role="alert">{error}</div>}
  </>
}

export function BrowserBookmarks({ controls }: { controls: BookmarkControls }) {
  const { t } = useI18n('common')
  const { library, panel, close, save, busy, project, error } = controls
  const [draft, setDraft] = useState<Entry | undefined>(panel?.draft)
  const [scope, setScope] = useState<string | null>(panel?.draft?.projectId ?? null)
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<string[]>([])
  const dialog = useRef<HTMLDivElement>(null)
  const drag = useRef<Entry>()
  const [drop, setDrop] = useState<{ id: string; side: 'above' | 'below' | 'inside' }>()
  const query = search.trim().toLocaleLowerCase()
  const items = library.items.filter(item => item.projectId === scope)
  const folders = library.folders.filter(folder => folder.projectId === scope)
  const scopes = [{ value: '', label: t('browser.bookmarkGlobal') },
    ...(project ? [{ value: project.id, label: project.name }] : [])]
  const cancel = () => {
    if (busy) return
    if (draft && !panel?.draft) setDraft(undefined)
    else close()
  }

  // The panel only covers the browser. Release native views if focus moves to another tool.
  useEffect(() => {
    const outside = (event: Event) => {
      const node = event.target
      if (busy || !(node instanceof Element) || dialog.current?.contains(node) || node.closest('[data-select-dropdown]')) return
      close(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      cancel()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  })

  function dropProps(entry: Entry | null) {
    const folderId = entry?.id ?? ''
    const position = (event: DragEvent<HTMLDivElement>) => {
      if (!drag.current || drag.current.id === folderId) return
      if ('target' in drag.current && (!entry || !('target' in entry))) return 'inside'
      if (!entry || ('target' in entry) !== ('target' in drag.current)) return
      const rect = event.currentTarget.getBoundingClientRect()
      return event.clientY < rect.top + rect.height / 2 ? 'above' : 'below'
    }
    return {
      draggable: !!entry && !query && !busy,
      'data-drop': drop?.id === folderId ? drop.side : undefined,
      onDragStart(event: DragEvent<HTMLDivElement>) {
        if (!entry) return
        drag.current = entry
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-janusx-bookmark', entry.id)
      },
      onDragOver(event: DragEvent<HTMLDivElement>) {
        const side = position(event)
        if (!side) return
        event.preventDefault()
        setDrop({ id: folderId, side })
      },
      onDragEnd() { drag.current = undefined; setDrop(undefined) },
      onDrop(event: DragEvent<HTMLDivElement>) {
        event.preventDefault()
        const source = drag.current
        const side = position(event)
        if (!source || !side) return
        drag.current = undefined
        setDrop(undefined)
        const after = side === 'below'
        if ('target' in source) {
          const next = entry && 'target' in entry
            ? moveBookmark(library, source.id, entry.folderId, entry.id, after)
            : moveBookmark(library, source.id, entry?.id ?? null)
          void save(next)
        } else {
          const next = library.folders.filter(folder => folder.id !== source.id)
          next.splice(next.findIndex(folder => folder.id === folderId) + Number(after), 0, source)
          void save({ ...library, folders: next })
        }
      },
    }
  }

  function group(folder: BookmarkFolder | null) {
    const id = folder?.id ?? null
    const name = folder?.title ?? t('browser.bookmarkRoot')
    const rows = items.filter(item => item.folderId === id && (!query ||
      [name, item.title, bookmarkAddress(item.target)].some(text => text.toLocaleLowerCase().includes(query))))
    if (query && !rows.length && !name.toLocaleLowerCase().includes(query)) return null
    const expanded = !!query || !collapsed.includes(id ?? '')
    return <section key={id ?? ''} className={styles.group}>
      <div className={styles.row} {...dropProps(folder)}>
        <Button variant="plain" className={styles.label} aria-expanded={expanded}
          onClick={() => setCollapsed(expanded ? [...collapsed, id ?? ''] : collapsed.filter(key => key !== (id ?? '')))}>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Folder size={14} /><span>{name}</span><small>{rows.length}</small>
        </Button>
        {folder && <Action label={t('browser.bookmarkEditFolder')} onClick={() => setDraft(folder)}><Pencil size={13} /></Action>}
      </div>
      {expanded && rows.map(item => <div key={item.id} className={styles.row} {...dropProps(item)}>
        <Button variant="plain" className={styles.link} title={bookmarkAddress(item.target)}
          onClick={event => void controls.open(item, event.ctrlKey || event.metaKey)}
          onAuxClick={event => { if (event.button === 1) void controls.open(item, true) }}>
          {'url' in item.target ? <Globe size={14} /> : <FileCode2 size={14} />}
          <span>{item.title}<small>{bookmarkAddress(item.target)}</small></span>
        </Button>
        <Action label={t('browser.bookmarkOpenNew')} onClick={() => void controls.open(item, true)}><ExternalLink size={13} /></Action>
        <Action label={t('browser.bookmarkEdit')} onClick={() => setDraft(item)}><Pencil size={13} /></Action>
      </div>)}
    </section>
  }

  const groups = [null, ...folders].map(group)
  return <div className={styles.overlay}>
    <div ref={dialog} className={styles.panel} role="dialog" aria-label={t('browser.bookmarks')} aria-busy={busy}>
      {draft ? <BookmarkEditor controls={controls} entry={draft} scopes={scopes} cancel={cancel} finish={projectId => {
        setScope(projectId)
        setSearch('')
        setCollapsed([])
        cancel()
      }} /> : <>
        <div className={styles.header}>
          <h3>{t('browser.bookmarks')}</h3>
          <Action label={t('browser.bookmarkNewFolder')} onClick={() => setDraft({ id: crypto.randomUUID(), projectId: scope, title: '' })}>
            <FolderPlus size={16} />
          </Action>
          <Action label={t('browser.bookmarkClose')} onClick={close}><X size={16} /></Action>
        </div>
        {project && <div className={styles.scopes}>{scopes.map(option => <Button key={option.value} variant="tab" size="small"
          aria-pressed={scope === (option.value || null)} onClick={() => setScope(option.value || null)}>
          <span>{option.label}</span>
        </Button>)}</div>}
        <Input autoFocus type="search" aria-label={t('browser.bookmarkSearch')} placeholder={t('browser.bookmarkSearch')}
          value={search} onChange={event => setSearch(event.target.value)} />
        <ScrollArea className={styles.list}>
          {groups}
          {(!query && !items.length || query && !groups.some(Boolean)) &&
            <p>{t(query ? 'browser.bookmarkNoResults' : 'browser.bookmarkEmpty')}</p>}
        </ScrollArea>
      </>}
      {error && <div className={styles.error} role="alert">{error}</div>}
    </div>
  </div>
}

function Action({ label, children, onClick }: { label: string; children: React.ReactNode; onClick: () => void }) {
  return <ThemedTooltip label={label}><Button variant="plain" aria-label={label} className={styles.action}
    onClick={onClick}>{children}</Button></ThemedTooltip>
}

function BookmarkEditor({ controls, entry, scopes, cancel, finish }: {
  controls: BookmarkControls; entry: Entry; scopes: { value: string; label: string }[]
  cancel(): void; finish(scope: string | null): void
}) {
  const { t } = useI18n('common')
  const { library, save, busy } = controls
  const item = 'target' in entry ? entry : null
  const [title, setTitle] = useState(entry.title)
  const [address, setAddress] = useState(item ? bookmarkAddress(item.target) : '')
  const [projectId, setProjectId] = useState(entry.projectId)
  const [folderId, setFolderId] = useState(item?.folderId ?? null)
  const existing = (item ? library.items : library.folders).some(value => value.id === entry.id)
  const folders = library.folders.filter(folder => folder.projectId === projectId)
  const file = item && 'filePath' in item.target
  const url = bookmarkUrl(address)
  const target = file ? item.target : url ? { url } : undefined
  const duplicate = item && target && library.items.some(other => other.id !== entry.id && other.projectId === projectId && bookmarkKey(other.target) === bookmarkKey(target))
  const valid = !!title.trim() && (!item || !!target && !duplicate)
  const submit = async () => {
    if (!valid) return
    const base = { id: entry.id, title: title.trim(), projectId }
    function upsert<T extends BookmarkFolder>(list: T[], next: T) {
      return existing ? list.map(value => value.id === entry.id ? next : value) : [...list, next]
    }
    const next = item && target
      ? { ...library, items: upsert(library.items, { ...base, target, folderId }) }
      : { ...library, folders: upsert(library.folders, base) }
    if (await save(next)) finish(projectId)
  }
  const remove = async () => {
    const next = item ? { ...library, items: library.items.filter(other => other.id !== item.id) } : removeBookmarkFolder(library, entry.id)
    if (await save(next)) finish(entry.projectId)
  }
  return <ScrollArea className={styles.editor}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <h3>{item ? t(existing ? 'browser.bookmarkEdit' : 'browser.bookmarkAdd') :
        t(existing ? 'browser.bookmarkEditFolder' : 'browser.bookmarkNewFolder')}</h3>
      <label>{t('browser.bookmarkName')}<Input value={title} autoFocus onFocus={event => event.target.select()}
        maxLength={512} onChange={event => setTitle(event.target.value)} /></label>
      {item && <label>{t(file ? 'browser.bookmarkFile' : 'browser.bookmarkUrl')}
        <Input value={address} readOnly={!!file} maxLength={8192} onChange={event => setAddress(event.target.value)} />
      </label>}
      {scopes.length > 1 && (item || !existing) && <div>{t('browser.bookmarkScope')}
        <Select ariaLabel={t('browser.bookmarkScope')} role="combobox" value={projectId ?? ''} options={scopes}
          onChange={value => { setProjectId(value || null); setFolderId(null) }} />
      </div>}
      {item && <div>{t('browser.bookmarkFolder')}
        <Select ariaLabel={t('browser.bookmarkFolder')} role="combobox" value={folderId ?? ''}
          options={[{ value: '', label: t('browser.bookmarkRoot') }, ...folders.map(folder => ({ value: folder.id, label: folder.title }))]}
          onChange={value => setFolderId(value || null)} />
      </div>}
      {item && !target && <p role="alert">{t('browser.bookmarkInvalid')}</p>}
      {duplicate && <p role="alert">{t('browser.bookmarkDuplicate')}</p>}
      {!item && existing && <p>{t('browser.bookmarkKeepLinks')}</p>}
      <footer>
        {existing && <Button size="small" variant="danger" disabled={busy} onClick={() => void remove()}>
          {t(item ? 'browser.bookmarkRemove' : 'browser.bookmarkDeleteFolder')}</Button>}
        <Button variant="ghost" size="small" disabled={busy} onClick={cancel}>{t('browser.bookmarkCancel')}</Button>
        <Button variant="primary" size="small" type="submit" disabled={busy || !valid}>{t('browser.bookmarkSave')}</Button>
      </footer>
    </form>
  </ScrollArea>
}
