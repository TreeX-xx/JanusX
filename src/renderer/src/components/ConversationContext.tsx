import { ScrollArea } from '@janusx/ui'
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Folder, Paperclip, Plus, Search } from 'lucide-react'
import { classifyFile } from '@/lib/file-classification'
import { resolveFilePresentation } from '@/lib/file-presentation'
import type { FileNode } from '../../../shared/ipc/workspace'
import { conversationReferenceFileKind, type ConversationReference } from '../../../shared/conversation-context'
import { setConversationReferences } from '../stores/conversation-context'
import { canDropWorkspaceFileReference, clearWorkspaceFileDragData, hasWorkspaceFileDrag, readWorkspaceFileReferenceDrop } from '../lib/terminal-file-reference'
import styles from './AgentSessionPane.module.css'
import suggestionStyles from './ComposerSuggestions.module.css'
import { ComposerSuggestions } from './ComposerSuggestions'
import type { ConversationInputHandle } from './ConversationInput'
import { FileTypeIcon } from './FileTypeIcon'
import { ChatErrorCard } from './chat/ChatErrorCard'

export function ConversationContext({ inputRef, terminalId, workspacePath, references, draft, setDraft, disabled, onImporting, open, onOpenChange, pickerActive, dropHighlight = false, extraMenu, children }: {
  extraMenu?: (close: () => void) => ReactNode
  inputRef: RefObject<ConversationInputHandle>
  open: boolean; onOpenChange(value: boolean): void; pickerActive: boolean; dropHighlight?: boolean
  terminalId: string; workspacePath?: string; references: ConversationReference[]; draft: string; setDraft(text: string): void; disabled: boolean; onImporting(value: boolean): void
  children(addControl: ReactNode, mentionMenu: ReactNode): ReactNode
}) {
  const { t } = useTranslation('terminal')
  const setOpen = onOpenChange
  const [filesOpen, setFilesOpen] = useState(false)
  const [fileQuery, setFileQuery] = useState('')
  const [mentionDismissed, setMentionDismissed] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [nodes, setNodes] = useState<FileNode[]>([])
  const [active, setActive] = useState(0)
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false), dragDepth = useRef(0)
  useEffect(() => {
    const clear = () => { dragDepth.current = 0; setDragging(false) }
    window.addEventListener('dragend', clear); window.addEventListener('blur', clear)
    return () => { window.removeEventListener('dragend', clear); window.removeEventListener('blur', clear) }
  }, [])
  const picker = useRef<HTMLInputElement>(null)
  const addControl = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const focusInput = () => inputRef.current?.focus()
  useEffect(() => {
    const pending = references.filter(ref => !ref.inline)
    if (!pending.length || !inputRef.current) return
    const inline = pending.map(ref => ({ ...ref, inline: true }))
    setConversationReferences(terminalId, current => current.map(ref => inline.find(item => item.id === ref.id) ?? ref))
    inputRef.current.insertReferences(inline)
  }, [references, terminalId, inputRef])
  useEffect(() => {
    if (!open) return
    addControl.current?.querySelector<HTMLButtonElement>('[role="dialog"] button')?.focus()
    const outside = (event: PointerEvent) => { if (!addControl.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open, setOpen])
  useEffect(() => { if (!open) { setFilesOpen(false); setFileQuery('') } }, [open])
  useEffect(() => { if (filesOpen) searchRef.current?.focus() }, [filesOpen])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled, setOpen])
  const importLock = useRef(false)
  const mention = /(?:^|\s)@(?:"([^"]*)|([^\s]*))$/.exec(draft)
  const query = open && filesOpen ? fileQuery : mention?.[1] ?? mention?.[2] ?? ''
  const beforeMention = draft.slice(0, draft.length - query.length - (mention?.[1] !== undefined ? 2 : 1))
  const directory = query.includes('/') ? query.slice(0, query.lastIndexOf('/') + 1) : ''
  const filter = query.slice(directory.length).toLowerCase()
  const browsing = Boolean(workspacePath && !disabled && !pickerActive && (open ? filesOpen : mention && mentionDismissed !== draft))
  const matches = nodes.filter(node => node.name.toLowerCase().includes(filter)).slice(0, 50)
  useEffect(() => { setActive(0) }, [query])
  useEffect(() => { setMentionDismissed(null) }, [draft])
  useEffect(() => {
    if (!browsing || !workspacePath) return
    let active = true
    setLoading(true); setError(''); setNodes([])
    void window.electron.fileTree.children(workspacePath, directory).then(items => {
      if (active) setNodes(items)
    }).catch(e => { if (active) setError(String(e)) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [browsing, workspacePath, directory])
  const addReferences = (refs: ConversationReference[], range?: [number, number]) => {
    const inline = refs.map(ref => ({ ...ref, id: crypto.randomUUID(), inline: true }))
    setConversationReferences(terminalId, current => [...current, ...inline])
    inputRef.current?.insertReferences(inline, range)
  }
  const add = (ref: ConversationReference, range?: [number, number]) => { setError(''); addReferences([ref], range) }
  const importFiles = async (files: File[]) => {
    if (disabled || importLock.current || !files.length) return
    setError('')
    const editor = inputRef.current
    if (!editor) return
    const element = editor.element
    const insertionRange = editor.captureInsertionRange()
    const results: ConversationReference[] = []
    importLock.current = true; setImporting(true); onImporting(true); setError('')
    try {
      // Keep at most two file streams open. Insert in selection order even
      // when a large first item finishes after the rest.
      let next = 0
      const importNext = async () => {
        while (next < files.length) {
          const index = next++
          const file = files[index]
          try { results[index] = await window.electron.file.importConversationAttachment(file) }
          catch { setError(t('conversation.context.importFailed', { name: file.name })) }
        }
      }
      await Promise.all([importNext(), importNext()])
    } finally {
      const range = insertionRange()
      const imported = results.filter(Boolean)
      if (imported.length && element?.isConnected && inputRef.current?.element === element) addReferences(imported, range)
      importLock.current = false; setImporting(false); onImporting(false)
    }
  }
  const attachNode = (node: FileNode) => {
    const path = `${workspacePath!.replace(/[\\/]+$/, '')}/${node.path}`
    add({ id: crypto.randomUUID(), path, name: node.name, kind: node.type === 'file' ? conversationReferenceFileKind(node.name) : node.type }, !open ? [beforeMention.length, draft.length] : undefined)
    setOpen(false); focusInput()
  }
  const navigate = (path: string) => open ? setFileQuery(path) : setDraft(`${beforeMention}@"${path}`)
  const choose = (node: FileNode) => node.type === 'directory' ? navigate(node.path + '/') : attachNode(node)
  const returnToMenu = () => {
    setFilesOpen(false)
    requestAnimationFrame(() => addControl.current?.querySelector<HTMLButtonElement>('[role="dialog"] button')?.focus())
  }
  const fileMenu = browsing && <ComposerSuggestions trigger="@" label={t('conversation.context.workspaceFiles')} path={directory}
    id={open ? menuId : undefined} role={open ? 'dialog' : 'group'} aria-label={t(open ? 'conversation.context.add' : 'conversation.context.workspaceFiles')}
    back={open || directory ? { label: t('conversation.context.back'), run: () => directory ? navigate(directory.replace(/[^/]+\/$/, '')) : returnToMenu() } : undefined}
    search={open && <label className={styles.pickerSearch}><Search size={15} aria-hidden="true" /><input ref={searchRef} aria-label={t('conversation.context.search')} placeholder={t('conversation.context.search')} value={fileQuery} onChange={event => setFileQuery(event.target.value)} /></label>}
    options={loading ? [] : matches.map(node => {
      const folder = node.type === 'directory'
      return {
        id: node.path,
        label: node.name + (folder ? '/' : ''),
        title: node.path,
        icon: <FileTypeIcon presentation={resolveFilePresentation(classifyFile(node.path, node.type))} />,
        trailing: folder && <ChevronRight size={13} aria-hidden="true" />,
        action: folder ? { label: t('conversation.context.useFolder'), run: () => attachNode(node) } : undefined,
        run: () => choose(node),
      }
    })}
    active={active} onActiveChange={setActive} onDismiss={open ? undefined : () => setMentionDismissed(draft)}
    status={error ? <ChatErrorCard message={error} onDismiss={() => { setError(''); focusInput() }} />
      : (loading || !matches.length) && <p className={suggestionStyles.message} role="status">{t(loading ? 'conversation.context.loading' : 'conversation.context.empty')}</p>} />
  const attachmentControl = <div ref={addControl} className={styles.contextAdd} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }} onKeyDown={event => {
    if (!open || event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation()
      if (filesOpen) returnToMenu()
      else { setOpen(false); addButton.current?.focus() }
    } else if (filesOpen && event.target === searchRef.current) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setActive(value => Math.max(0, Math.min(matches.length - 1, value + (event.key === 'ArrowDown' ? 1 : -1)))) }
      else if (event.key === 'Enter') { event.preventDefault(); if (matches[active]) choose(matches[active]) }
    } else if (!filesOpen && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      const buttons = Array.from(addControl.current!.querySelectorAll<HTMLButtonElement>('[role="dialog"] button:not(:disabled)'))
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    }
  }}>
    <button ref={addButton} className={styles.contextAddButton} type="button" disabled={disabled || importing} title={t('conversation.context.add')} aria-label={t('conversation.context.add')} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(!open)}><Plus size={18} aria-hidden="true" /></button>
    {open && (filesOpen ? fileMenu : <div id={menuId} className={`${styles.commandPanel} ${styles.contextMenu}`} role="dialog" aria-label={t('conversation.context.add')}>
        <div className={styles.commandHeader}><span>{t('conversation.context.add')}</span></div>
        <ScrollArea className={styles.commandList}>
          <button className={styles.commandOption} aria-label={t('conversation.context.attach')} type="button" disabled={disabled || importing} onClick={() => { picker.current?.click(); setOpen(false); focusInput() }}><Paperclip size={16} /><span><strong>{t('conversation.context.attach')}</strong><small>{t('conversation.context.attachHint')}</small></span></button>
          {workspacePath && <button className={styles.commandOption} aria-label={t('conversation.context.reference')} type="button" disabled={disabled || importing} onClick={() => { setFileQuery(''); setFilesOpen(true) }}><Folder size={16} /><span><strong>{t('conversation.context.reference')}</strong><small>{t('conversation.context.referenceHint')}</small></span><ChevronRight size={14} /></button>}
          {extraMenu?.(() => { setOpen(false); focusInput() })}
        </ScrollArea>
    </div>)}
  </div>
  return <div className={styles.contextArea} data-context-drag={dropHighlight && dragging} onDragEnter={event => {
    if (!disabled && (canDropWorkspaceFileReference(event.dataTransfer) || event.dataTransfer.types.includes('Files'))) { dragDepth.current++; setDragging(true) }
  }} onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false) } }} onKeyDownCapture={event => {
    if (event.key === 'Escape') { dragDepth.current = 0; setDragging(false) }
    if (!browsing || event.target !== inputRef.current?.element || event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMentionDismissed(draft); return }
    if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(event.key)) {
      event.preventDefault(); event.stopPropagation()
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setActive(value => Math.max(0, Math.min(matches.length - 1, value + (event.key === 'ArrowDown' ? 1 : -1))))
      else if (matches[active]) choose(matches[active])
    }
  }} onPaste={event => {
    const files = Array.from(event.clipboardData.files)
    if (files.length) { event.preventDefault(); void importFiles(files) }
  }} onDragOver={event => {
    if (!canDropWorkspaceFileReference(event.dataTransfer) && !event.dataTransfer.types.includes('Files')) return
    event.preventDefault(); event.stopPropagation()
    event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
    if (!disabled) inputRef.current?.setDropPoint(event.clientX, event.clientY)
  }} onDrop={event => {
    dragDepth.current = 0; setDragging(false)
    const payload = readWorkspaceFileReferenceDrop(event.dataTransfer)
    const files = event.dataTransfer.files
    if (!payload && !files.length && !hasWorkspaceFileDrag(event.dataTransfer)) return
    event.preventDefault(); event.stopPropagation()
    if (disabled) return
    inputRef.current?.setDropPoint(event.clientX, event.clientY)
    if (payload) {
      clearWorkspaceFileDragData()
      add({ id: crypto.randomUUID(), name: payload.name, path: `${payload.workspacePath.replace(/[\\/]+$/, '')}/${payload.path}`, quote: payload.quote, kind: payload.type === 'file' ? conversationReferenceFileKind(payload.name) : payload.type })
    } else if (files.length) void importFiles(Array.from(files))
  }}>
    <input ref={picker} type="file" multiple hidden onChange={event => { void importFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
    {importing && <span role="status">{t('conversation.context.importing')}</span>}
    {error && !browsing && <ChatErrorCard message={error} onDismiss={() => { setError(''); focusInput() }} />}
    {children(attachmentControl, !open && fileMenu)}
    {dropHighlight && dragging && <div className={styles.contextDropHint} aria-hidden="true"><Paperclip size={16} /><span>{t('conversation.context.drop')}</span></div>}
  </div>
}
