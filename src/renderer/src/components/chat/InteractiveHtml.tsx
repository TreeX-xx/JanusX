// weave:workbench-files-windows
import { Button } from '@janusx/ui'
import { ArrowLeft, Ellipsis, FileCode2, FilePenLine, Globe, PanelRightOpen, RefreshCw } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { create, useStore } from 'zustand'
import { extensionRegistry } from '@/extensions/registry'
import { openFileForReading } from '@/lib/file-utils'
import { getLeafPanes } from '@/lib/workspace-pane'
import { focusWorkspaceFront, openGlobalTool } from '@/lib/global-tool-entry'
import { useWorkspaceStore } from '@/stores/workspace'
import { useIslandStore } from '@/stores/island'
import { removeToolExtensions, useGlobalToolsStore } from '@/stores/global-tools'
import { ActionMenu } from '../ui/ActionMenu'
import { htmlPage, type HtmlInput, type HtmlPage } from './interactive-html-page'
import styles from './InteractiveHtml.module.css'

const viewId = 'extension:janusx.html/preview'
const useDetail = create<{ page: HtmlPage | null; title: string }>(() => ({ page: null, title: '' }))

function dismissIslandFrom(trigger: HTMLElement | null) {
  if (trigger?.closest('.janus-island-shell')) useIslandStore.getState().dispatch({ type: 'outside-dismiss' })
}

function returnToChat() {
  const current = useDetail.getState().page
  if (current?.state.getState().home?.closest('.janus-island-shell')) useIslandStore.getState().openChat()
  removeToolExtensions(tab => tab.viewId === viewId)
  if (current) requestAnimationFrame(() => {
    current.state.getState().home?.scrollIntoView({ block: 'nearest' })
  })
}

function HtmlDetail({ active }: { active: boolean }) {
  const { page, title } = useDetail()
  const collapsed = useGlobalToolsStore(s => s.collapsed)
  return page && <DetailContent page={page} title={title} active={active && !collapsed} />
}

function DetailContent({ page, title, active }: { page: HtmlPage; title: string; active: boolean }) {
  const { t } = useTranslation('common')
  const slot = useRef<HTMLDivElement>(null)
  const { home, status } = useStore(page.state)
  useLayoutEffect(() => {
    if (active && slot.current) return page.dock(slot.current)
  }, [page, active])
  return <div className={styles.detail} data-html-detail="">
    <div className={styles.bar}>
      {home && <Button variant="plain" size="small" onClick={returnToChat}><ArrowLeft size={14} />{t('action.returnToChat')}</Button>}
      <span className={styles.name} title={page.input.path ?? title}>{title}</span>
      {status === 'ready' && <Reload page={page} />}
      <FileActions page={page} active={active} />
    </div>
    <PreviewStatus page={page} />
    <div className={styles.stage} ref={slot} />
  </div>
}

function expand(page: HtmlPage, title: string, trigger: HTMLElement) {
  if (!extensionRegistry.getView(viewId)) {
    extensionRegistry.register({ id: 'janusx.html', commands: [], views: [{
      id: 'preview', title: 'HTML', location: 'workspace', scope: 'application', icon: FileCode2, component: HtmlDetail,
    }] })
  }
  const previous = useDetail.getState().page
  // Moving a tab between splits can remount its host. Only closing the tab ends its ownership.
  if (!previous) {
    const unsubscribe = useGlobalToolsStore.subscribe(({ paneTree }, before) => {
      if (paneTree === before.paneTree || getLeafPanes(paneTree).some(pane =>
        pane.tabs.some(tab => tab.type === 'extension' && tab.viewId === viewId))) return
      unsubscribe()
      useDetail.getState().page?.select(false)
      useDetail.setState({ page: null, title: '' })
    })
  }
  if (previous !== page) previous?.select(false)
  page.select(true)
  useDetail.setState({ page, title })
  openGlobalTool(() => useWorkspaceStore.getState().openExtensionView(viewId))
  dismissIslandFrom(trigger)
}

function Reload({ page }: { page: HtmlPage }) {
  const { t } = useTranslation('editor')
  const label = t('htmlViewer.reload')
  return <Button variant="plain" size="icon" aria-label={label} title={label}
    onClick={() => page.reload()}><RefreshCw size={14} /></Button>
}

function FileActions({ page, active = true, card }: { page: HtmlPage; active?: boolean; card?: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation('common')
  const [error, setError] = useState('')
  const { path, workspacePath } = page.input
  if (!path) return null
  const stopAutoScroll = () => {
    // Island can still be scrolling to the latest message when the user opens the menu.
    const transcript = card?.current?.closest('.janus-chat-messages')
    transcript?.scrollTo({ top: transcript.scrollTop, behavior: 'instant' })
  }
  const open = async (edit: boolean) => {
    try {
      const result = edit
        ? await window.electron.window.openEditor({ filePath: path, workspacePath, intent: 'edit-preview' })
        : await openFileForReading(path, workspacePath)
      if (result?.error) throw new Error(result.error)
      if (result?.success) {
        focusWorkspaceFront()
        if (card) dismissIslandFrom(card.current)
      }
      setError('')
    } catch (reason) { setError(String(reason)) }
  }
  return <>
    <ActionMenu label={t('action.htmlActions')} icon={<Ellipsis size={15} />} active={active} onOpen={stopAutoScroll}>
      <Button variant="plain" onClick={() => void open(false)}><Globe size={14} />{t('action.openHtmlBrowser')}</Button>
      {workspacePath && <Button variant="plain" onClick={() => void open(true)}><FilePenLine size={14} />{t('editor:htmlViewer.editPreview')}</Button>}
    </ActionMenu>
    {error && <span className={styles.error} role="alert">{error}</span>}
  </>
}

function PreviewStatus({ page }: { page: HtmlPage }) {
  const { t } = useTranslation('common')
  const { status, errorCode } = useStore(page.state)
  if (status === 'loading') return <span className={styles.status} role="status">{t('status.loading')}</span>
  if (status !== 'failed') return null
  const reason = errorCode === 403 ? t('action.htmlNavigationBlocked')
    : errorCode === 404 ? t('action.htmlPageMissing')
    : errorCode === 413 ? t('action.htmlPageTooLarge') : t('action.inlineUnavailable')
  return <span className={styles.status} role="status">{reason}{errorCode && ` (HTTP ${errorCode})`}
    <Button variant="plain" size="small" onClick={() => void page.load()}>{t('action.retry')}</Button>
  </span>
}

interface HtmlProps {
  title: string
  hash?: string
  actions?: ReactNode
  link?: { href: string; title?: string; children: ReactNode }
}

export function InteractiveHtml({ source, path, workspacePath, title, hash = '', actions, link }: HtmlInput & HtmlProps) {
  const [page, setPage] = useState<HtmlPage | null>(null)
  const anchor = useRef<HTMLAnchorElement>(null)
  const [paragraph, setParagraph] = useState<HTMLParagraphElement | null>(null)
  const compact = !!link
  useLayoutEffect(() => {
    if (!compact) setPage(htmlPage(source !== undefined ? { source } : { path, workspacePath }, title))
  }, [source, path, workspacePath, title, compact])
  useLayoutEffect(() => {
    // A standalone card can become a prose link in the next streaming chunk.
    setParagraph(compact && page ? anchor.current?.closest('p') ?? null : null)
  }, [compact, page])

  // Prose links keep their text and incur no loading cost until clicked. Once opened,
  // their inline host also provides a destination for “Return to chat”.
  const open = () => {
    if (!path || !anchor.current) return
    const target = htmlPage({ path, workspacePath }, title)
    setPage(target)
    target.navigate(hash)
    expand(target, title, anchor.current)
  }
  const card = page && <HtmlCard page={page} title={title} hash={hash} compact={compact} actions={actions} />
  // Returning a prose link should put the interactive surface after the sentence,
  // without splitting it in the middle or pushing its punctuation onto a new line.
  return <>
    {link && <a ref={anchor} href={link.href} title={link.title ?? path} className={link.href.startsWith('file:') ? 'conversation-file-link' : undefined}
      style={{ overflowWrap: 'break-word' }} onClick={event => { event.preventDefault(); open() }}
      onAuxClick={event => { event.preventDefault(); if (event.button === 1) open() }}>{link.children}</a>}
    {paragraph ? createPortal(card, paragraph) : card}
  </>
}

function HtmlCard({ page, title, hash, compact, actions }: { page: HtmlPage; compact: boolean; title: string; hash: string; actions?: ReactNode }) {
  const { t } = useTranslation('common')
  const slot = useRef<HTMLSpanElement>(null)
  const card = useRef<HTMLSpanElement>(null)
  const { status, home, docked } = useStore(page.state)
  const owns = !home || home === slot.current
  useLayoutEffect(() => page.attach(slot.current!), [page])
  useLayoutEffect(() => {
    if (compact || status !== 'idle') return
    const observer = new IntersectionObserver(entries => {
      if (slot.current && page.state.getState().status === 'idle' && entries.some(item => item.isIntersecting)) {
        observer.disconnect()
        page.setHome(slot.current)
        void page.load(hash)
      }
    })
    observer.observe(card.current!)
    return () => observer.disconnect()
  }, [page, compact, status, hash])

  return <span ref={card} className={styles.card} data-interactive-html="" data-preview-card={page.input.path ? 'html' : undefined}
    hidden={compact && (!owns || docked || status === 'idle')}>
    <span className={styles.bar}>
      <FileCode2 size={15} aria-hidden="true" />
      <strong className={styles.name} title={page.input.path || title}>{title}</strong>
      {actions}
      {owns && !docked && status === 'ready' && <Reload page={page} />}
      {!owns && <Button variant="plain" size="small" onClick={() => {
        page.setHome(slot.current)
        page.navigate(hash)
        if (docked) returnToChat()
      }}>{t('action.useHtmlHere')}</Button>}
      {!docked && status !== 'failed' && <Button variant="plain" size="small" onClick={event => {
        page.setHome(slot.current)
        if (!owns || status === 'idle') page.navigate(hash)
        expand(page, title, event.currentTarget)
      }}><PanelRightOpen size={14} />{t('action.expandHtml')}</Button>}
      <FileActions page={page} card={card} />
    </span>
    {owns && !docked && <PreviewStatus page={page} />}
    <span className={styles.stage} ref={slot} hidden={!owns || docked || status === 'failed'} />
    {owns && docked && <span className={styles.status}>
      <Button variant="plain" size="small" onClick={returnToChat}><ArrowLeft size={14} />{t('action.returnToChat')}</Button>
    </span>}
  </span>
}
