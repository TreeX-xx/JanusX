import { Button, ScrollArea } from '@janusx/ui'
import { Fragment, memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, ChevronDown, ChevronRight, Folder, FolderTree, List, Minus, Plus, Search, X } from 'lucide-react'
import type { GitFileChange } from '../../../../shared/ipc/git'
import { FileTypeIcon } from '../FileTypeIcon'
import { classifyFile } from '@/lib/file-classification'
import { resolveFilePresentation } from '@/lib/file-presentation'
import { useI18n } from '@/i18n/useI18n'
import { ToolbarMenu } from '../viewers/ToolbarMenu'
import type { GitViewState } from './view-state'
import { GitFileStats } from './GitFilePreview'
import { GitChangeReader } from './GitChangeReader'
import styles from '../GitPanel.module.css'

interface Props {
  cwd: string; files: GitFileChange[]; allFiles: GitFileChange[]; loading: boolean; visible: boolean; active: boolean
  state: GitViewState; update: (patch: Partial<GitViewState>) => void; saveScroll: (key: 'changesScroll', value: number) => void
  onStage: (file: GitFileChange) => void; onBulk: (staged: boolean, paths: string[]) => void
  onDiscard: (file: GitFileChange) => void; onOpen: (file: GitFileChange) => void
  onCommit: (message: string) => Promise<boolean>
}

type FileRow = { kind: 'file'; file: GitFileChange; depth: number } | { kind: 'folder'; path: string; name: string; depth: number; count: number }
function treeRows(files: GitFileChange[], collapsed: Record<string, boolean>, group: string): FileRow[] {
  interface Directory { folders: Map<string, Directory>; files: GitFileChange[]; count: number }
  const root: Directory = { folders: new Map(), files: [], count: 0 }
  for (const file of files) {
    let node = root
    node.count++
    for (const part of file.path.split('/').slice(0, -1)) {
      if (!node.folders.has(part)) node.folders.set(part, { folders: new Map(), files: [], count: 0 })
      node = node.folders.get(part)!
      node.count++
    }
    node.files.push(file)
  }
  const rows: FileRow[] = []
  const walk = (node: Directory, path: string, depth: number) => {
    for (const [name, child] of [...node.folders].sort(([a], [b]) => a.localeCompare(b))) {
      const nextPath = path ? `${path}/${name}` : name
      rows.push({ kind: 'folder', path: nextPath, name, depth, count: child.count })
      if (!collapsed[`${group}:${nextPath}`]) walk(child, nextPath, depth + 1)
    }
    for (const file of node.files) rows.push({ kind: 'file', file, depth })
  }
  walk(root, '', 0)
  return rows
}

export function GitChanges({ cwd, files, allFiles, loading, visible, active, state, update, saveScroll, onStage, onBulk, onDiscard, onOpen, onCommit }: Props) {
  const { t } = useI18n('git')
  const scroll = useRef<HTMLDivElement>(null)
  const initialScroll = useRef(state.changesScroll)
  const restoredScroll = useRef(false)
  useLayoutEffect(() => {
    if (visible && !restoredScroll.current && scroll.current) {
      scroll.current.scrollTop = initialScroll.current
      restoredScroll.current = true
    }
  }, [visible])
  const query = state.fileSearch.trim().toLocaleLowerCase()
  const [searchFolds, setSearchFolds] = useState<Record<string, boolean>>({})
  const folds = query ? searchFolds : state.collapsed
  const toggleFold = (key: string) => {
    const next = { ...folds, [key]: !folds[key] }
    if (query) setSearchFolds(next)
    else update({ collapsed: next })
  }
  const filtered = useMemo(() => files.filter(file => file.path.toLocaleLowerCase().includes(query)), [files, query])
  // The rightmost column sets the right edge of both counts across all file groups.
  const deletionDigits = useMemo(() => files.reduce((digits, file) =>
    Math.max(digits, String(file.deletions ?? 0).length), 1), [files])
  const groups = useMemo(() => [true, false].map(staged => {
    const group = staged ? 'staged' : 'changes'
    const items = filtered.filter(file => file.staged === staged)
    // Search can reveal an untouched section without saving an expansion preference.
    const collapsed = !!folds[group]
    let rows: FileRow[] = []
    if (!collapsed) {
      rows = state.fileMode === 'tree' ? treeRows(items, folds, group)
        : items.map(file => ({ kind: 'file', file, depth: 0 }))
    }
    return { staged, group, items, rows, collapsed, total: files.filter(file => file.staged === staged).length }
  }), [files, filtered, state.fileMode, folds])
  const selectFile = useCallback((file: GitFileChange | null) => {
    update({ selectedFile: file ? String(file.staged) + ':' + file.path : null })
  }, [update])
  const stagedCount = allFiles.filter(file => file.staged).length
  const hiddenStaged = stagedCount - filtered.filter(file => file.staged).length
  const canCommit = !hiddenStaged && stagedCount > 0 && !!state.subject.trim() && !loading && !allFiles.some(file => file.status === 'UU')
  const submit = async () => {
    if (!canCommit) return
    const subject = state.subject
    const description = state.description
    if (await onCommit([subject.trim(), description.trim()].filter(Boolean).join('\n\n'))) update({ subject: '', description: '' })
  }
  return <section className={styles.view} style={{ '--deletion-width': `${deletionDigits + 1}ch` } as CSSProperties}
    hidden={!visible} role="tabpanel" id="git-view-changes" aria-labelledby={state.tab === 'turn' ? 'git-tab-turn' : 'git-tab-changes'}>
    <div className={styles.searchToolbar}>
      <label className={styles.search}><Search size={13} aria-hidden="true" /><input aria-label={t('changes.search')} placeholder={t('changes.search')} value={state.fileSearch} onChange={e => { setSearchFolds({}); update({ fileSearch: e.target.value }) }} />
        {state.fileSearch && <button type="button" aria-label={t('clearSearch')} onClick={() => update({ fileSearch: '' })}><X size={12} /></button>}</label>
      <div className={styles.segmented} aria-label={t('changes.view')} role="group">
        <button type="button" aria-label={t('changes.tree')} title={t('changes.tree')} aria-pressed={state.fileMode === 'tree'} onClick={() => update({ fileMode: 'tree' })}><FolderTree size={14} /></button>
        <button type="button" aria-label={t('changes.list')} title={t('changes.list')} aria-pressed={state.fileMode === 'list'} onClick={() => update({ fileMode: 'list' })}><List size={14} /></button>
      </div>
    </div>
    <ScrollArea ref={scroll} className={styles.scroll} data-testid="git-scroll-region" onScroll={e => saveScroll('changesScroll', e.currentTarget.scrollTop)}>
      {state.tab === 'turn' && files.length > 0 && <p className={styles.turnHint}>{t('changes.turnHint')}</p>}
      {files.length > 0 && groups.map(({ staged, group, rows, items, total, collapsed }) => items.length > 0 && <div key={group}>
        <div className={styles.sectionHeader}>
          <button type="button" aria-expanded={!collapsed} onClick={() => toggleFold(group)}>
            {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}{t(`${group}.title`)}<span className={styles.count}>{query ? `${items.length} / ${total}` : total}</span>
          </button>
          <button type="button" className={styles.bulk} disabled={!total || loading} aria-label={t(staged ? 'staged.unstageAll' : 'changes.stageAll')} title={t(staged ? 'staged.unstageAll' : 'changes.stageAll')} onClick={() => onBulk(staged, items.map(item => item.path))}>{t(staged ? 'staged.unstageAll' : 'changes.stageAll')}</button>
        </div>
        {!collapsed && <div>
          {Array.from({ length: Math.ceil(rows.length / 16) }, (_, batch) => <div key={batch} className={styles.fileGroup} style={{ containIntrinsicSize: `auto ${Math.min(16, rows.length - batch * 16) * 35}px` }}>
            {rows.slice(batch * 16, (batch + 1) * 16).map(row => row.kind === 'folder'
              ? <button key={`folder:${row.path}`} type="button" className={styles.folderRow} style={{ '--depth': row.depth } as CSSProperties}
                aria-expanded={!folds[`${group}:${row.path}`]} title={row.path}
                onClick={() => toggleFold(`${group}:${row.path}`)}>
                {folds[`${group}:${row.path}`] ? <ChevronRight size={12} /> : <ChevronDown size={12} />}<Folder size={13} />
                <span className={styles.fileLabel}><span>{row.name}</span><span className={styles.count}>{row.count}</span></span>
              </button>
              : <Fragment key={row.file.path}>
                  <GitFileItem file={row.file} depth={row.depth} list={state.fileMode === 'list'} loading={loading}
                    selected={state.selectedFile === String(staged) + ':' + row.file.path}
                    onSelect={selectFile} onStage={onStage} onOpen={onOpen} onDiscard={onDiscard} />
                  {visible && active && state.selectedFile === String(staged) + ':' + row.file.path &&
                    <GitChangeReader cwd={cwd} file={row.file} onClose={() => selectFile(null)} onOpen={() => onOpen(row.file)} />}
                </Fragment>)}
          </div>)}
        </div>}
      </div>)}
      {query && files.length > 0 && filtered.length === 0 && <p className={styles.message}>{t('changes.noMatch')}</p>}
      {files.length === 0 && <p className={styles.clean}><Check size={15} />{t(state.tab === 'turn' ? 'changes.noTurn' : 'clean')}</p>}
    </ScrollArea>
    <form className={styles.composer} onSubmit={e => { e.preventDefault(); void submit() }}>
      <input aria-label={t('commit.placeholder')} placeholder={t('commit.placeholder')} value={state.subject} disabled={loading} onChange={e => update({ subject: e.target.value })} onKeyDown={e => { if (e.nativeEvent.isComposing && e.key === 'Enter') e.preventDefault() }} />
      {state.descriptionOpen && <textarea aria-label={t('commit.description')} placeholder={t('commit.description')} rows={3} value={state.description} disabled={loading} onChange={e => update({ description: e.target.value })} />}
      <div className={styles.composerActions}>
        <button type="button" className={styles.textButton} aria-expanded={state.descriptionOpen} onClick={() => update({ descriptionOpen: !state.descriptionOpen })}>{state.descriptionOpen ? <Minus size={12} /> : <Plus size={12} />}{t('commit.description')}</button>
        {hiddenStaged > 0 ? <Button type="button" size="small" variant="ghost" onClick={() => update({ tab: 'changes', fileSearch: '', collapsed: {} })}>
          {t('changes.showStaged', { count: stagedCount })}</Button> : <button type="submit" className={styles.commitButton} disabled={!canCommit}><Check size={13} />{t('commit.staged', { count: stagedCount })}</button>}
      </div>
    </form>
  </section>
}

const GitFileItem = memo(function GitFileItem({ file, depth, list, loading, selected, onSelect, onStage, onOpen, onDiscard }: {
  file: GitFileChange; depth: number; list: boolean; loading: boolean; selected: boolean
  onSelect: (file: GitFileChange | null) => void; onStage: (file: GitFileChange) => void; onOpen: (file: GitFileChange) => void; onDiscard: (file: GitFileChange) => void
}) {
  const { t } = useI18n('git')
  const slash = file.path.lastIndexOf('/')
  return <div className={styles.fileRow} data-selected={selected} style={{ '--depth': depth } as CSSProperties}>
    <button type="button" className={styles.fileName} aria-label={file.path} aria-expanded={selected} title={file.path} onClick={() => onSelect(selected ? null : file)}>
      {selected ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      <FileTypeIcon presentation={resolveFilePresentation(classifyFile(file.path))} active={selected} />
      <span className={styles.fileLabel}>
        <span>{file.path.slice(slash + 1)}</span>
        {list && slash > -1 && <small>{file.path.slice(0, slash)}</small>}
      </span>
    </button>
    {file.status !== 'M' && <span className={styles.fileStatus} data-status={file.status}>{file.status === '??' ? 'A' : file.status}</span>}
    <GitFileStats file={file} />
    <div className={styles.fileActions}>
      <button type="button" className={styles.iconButton} disabled={loading} aria-label={t(file.staged ? 'changes.unstage' : 'changes.stage')} title={t(file.staged ? 'changes.unstage' : 'changes.stage')} onClick={() => onStage(file)}>{file.staged ? <Minus size={13} /> : <Plus size={13} />}</button>
      <ToolbarMenu label={t('changes.more', { path: file.path })}>
        <button type="button" disabled={file.status === 'D'} onClick={() => onOpen(file)}>{t('changes.open')}</button>
        <button type="button" disabled={loading} className={styles.danger} onClick={() => onDiscard(file)}>{t('changes.discard')}</button>
      </ToolbarMenu>
    </div>
  </div>
}, (a, b) => a.depth === b.depth && a.list === b.list && a.loading === b.loading && a.selected === b.selected && a.onSelect === b.onSelect && a.onStage === b.onStage && a.onOpen === b.onOpen && a.onDiscard === b.onDiscard && a.file.path === b.file.path && a.file.status === b.file.status && a.file.staged === b.file.staged && a.file.additions === b.file.additions && a.file.deletions === b.file.deletions)
