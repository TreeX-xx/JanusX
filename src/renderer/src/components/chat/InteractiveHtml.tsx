// weave:workbench-files-windows
import { Button } from '@janusx/ui'
import { ArrowLeft, FileCode2, PanelRightOpen, RefreshCw } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'
import { extensionRegistry } from '@/extensions/registry'
import { getLeafPanes } from '@/lib/workspace-pane'
import { openGlobalTool } from '@/lib/global-tool-entry'
import { useWorkspaceStore } from '@/stores/workspace'
import { removeToolExtensions, useGlobalToolsStore } from '@/stores/global-tools'
import styles from './InteractiveHtml.module.css'

const viewId = 'extension:janusx.html/preview'

interface LivePage {
  frame: HTMLIFrameElement
  inline: HTMLElement
  title: string
  release: () => void
}
const useDetail = create<{ page: LivePage | null; docked: LivePage | null }>(() => ({ page: null, docked: null }))

// Atomic DOM moves keep the same browsing context, including JS state and input values.
function place(frame: HTMLIFrameElement, slot: HTMLElement) {
  if (frame.parentElement === slot) return
  const target = slot as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void }
  if (target.moveBefore && frame.isConnected && slot.isConnected) target.moveBefore(frame, null)
  else slot.appendChild(frame)
}

function returnToChat() {
  const current = useDetail.getState().page
  removeToolExtensions(tab => tab.viewId === viewId)
  if (current) requestAnimationFrame(() => {
    if (current.inline.isConnected) current.inline.scrollIntoView({ block: 'nearest' })
  })
}

function HtmlDetail({ active }: { active: boolean }) {
  const { t } = useTranslation('common')
  const slot = useRef<HTMLDivElement>(null)
  const page = useDetail(s => s.page)
  const collapsed = useGlobalToolsStore(s => s.collapsed)
  useLayoutEffect(() => {
    if (!page || !slot.current || !active || collapsed) return
    place(page.frame, slot.current)
    useDetail.setState({ docked: page })
    return () => {
      if (page.inline.isConnected) place(page.frame, page.inline)
      useDetail.setState({ docked: null })
    }
  }, [page, active, collapsed])
  return <div className={styles.detail} data-html-detail="">
    <div className={styles.bar}>
      <Button variant="plain" size="small" onClick={returnToChat}><ArrowLeft size={14} />{t('action.returnToChat')}</Button>
      <span className={styles.name}>{page?.title}</span>
      {page && <Reload page={page} />}
    </div>
    <div className={styles.stage} ref={slot} />
  </div>
}

function expand(page: LivePage) {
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
      const current = useDetail.getState().page
      if (current && !current.inline.isConnected) current.release()
      useDetail.setState({ page: null, docked: null })
    })
  }
  if (previous && previous !== page && !previous.inline.isConnected) previous.release()
  useDetail.setState({ page })
  openGlobalTool(() => useWorkspaceStore.getState().openExtensionView(viewId))
}

function Reload({ page }: { page: LivePage }) {
  const { t } = useTranslation('editor')
  const label = t('htmlViewer.reload')
  return <Button variant="plain" size="icon" aria-label={label} title={label}
    onClick={() => page.frame.setAttribute('srcdoc', page.frame.srcdoc)}><RefreshCw size={14} /></Button>
}

// The outer document owns navigation policy even if the inner page replaces itself.
// The scriptable child has an opaque origin, no preload, popups, downloads or top navigation.
function isolatedFrame(title: string, input: { source: string } | { url: string }) {
  const frame = document.createElement('iframe')
  frame.title = title
  frame.sandbox.add('allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  const child = document.createElement('iframe')
  child.title = title
  child.sandbox.add('allow-scripts')
  child.referrerPolicy = 'no-referrer'
  let frames = 'about:'
  if ('url' in input) {
    const url = new URL(input.url)
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !/^\/[\w-]+\//.test(url.pathname)) throw new Error('Invalid preview origin')
    child.src = url.href
    frames = url.origin + '/' + url.pathname.split('/')[1] + '/'
  } else {
    child.srcdoc = input.source
  }
  const policy = "default-src 'none'; frame-src " + frames + "; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'"
  frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy +
    '"><style>html,body,iframe{display:block;width:100%;height:100%;border:0;margin:0;overflow:hidden}</style>' + child.outerHTML
  return frame
}

type Input = { source: string; path?: never; workspacePath?: never } | { source?: never; path: string; workspacePath?: string }

export function InteractiveHtml({ source, path, workspacePath, title, actions }: Input & { title: string; actions?: ReactNode }) {
  const { t } = useTranslation('common')
  const slot = useRef<HTMLSpanElement>(null)
  const [page, setPage] = useState<LivePage | null>(null)
  const docked = useDetail(s => !!page && s.docked === page)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    const inline = slot.current!
    let cancelled = false
    let live: LivePage | undefined
    let lease: string | undefined
    const release = () => {
      live?.frame.remove()
      if (lease) void window.electron.file.closeHtmlPreview(lease).catch(() => {})
      lease = undefined
    }
    setFailed(false)
    setPage(null)
    const start = async () => {
      try {
        let frame: HTMLIFrameElement
        if (source !== undefined) frame = isolatedFrame(title, { source })
        else {
          if (!workspacePath) throw new Error('Missing preview workspace')
          const result = await window.electron.file.openHtmlPreview({ workspacePath, documentPath: path, conversation: true })
          lease = result.id
          if (cancelled) { release(); return }
          frame = isolatedFrame(title, result)
        }
        live = { frame, title, inline, release }
        inline.appendChild(frame)
        setPage(live)
      } catch {
        release()
        if (!cancelled) setFailed(true)
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (cancelled || !entries.some(item => item.isIntersecting)) return
      observer.disconnect()
      void start()
    })
    observer.observe(inline)
    return () => {
      cancelled = true
      observer.disconnect()
      const { page: selected, docked } = useDetail.getState()
      if (!live || docked !== live) {
        if (live && live === selected) removeToolExtensions(tab => tab.viewId === viewId)
        release()
      }
    }
  }, [source, path, workspacePath, title, attempt])

  return <span className={styles.card} data-interactive-html="" data-preview-card={path ? 'html' : undefined}>
    <span className={styles.bar}>
      <FileCode2 size={15} aria-hidden="true" />
      <strong className={styles.name} title={path || title}>{title}</strong>
      {actions}
      {page && !docked && <Reload page={page} />}
      {page && !docked && <Button variant="plain" size="small" onClick={() => expand(page)}>
        <PanelRightOpen size={14} />{t('action.expandHtml')}
      </Button>}
    </span>
    <span className={styles.stage} ref={slot} hidden={failed || docked} />
    {failed && <span className={styles.status} role="status">{t('action.inlineUnavailable')}
      <Button variant="plain" size="small" onClick={() => setAttempt(value => value + 1)}>{t('action.retry')}</Button>
    </span>}
    {docked && <span className={styles.status}>
      <Button variant="plain" size="small" onClick={returnToChat}><ArrowLeft size={14} />{t('action.returnToChat')}</Button>
    </span>}
  </span>
}
