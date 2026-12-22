import { WindowControls } from './WindowControls'
import { Button, ScrollArea } from '@janusx/ui'
import { useCallback, useEffect, useMemo, useRef, useState, useImperativeHandle, type Ref, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useEditorCloseDialog } from './EditorCloseDialog'
import { FileViewerContent } from '@/components/FileViewerContent'
import { FileTypeIcon } from './FileTypeIcon'
import paneTabs from './TerminalArea.module.css'
import { SlidingSelection } from '@/components/shared/SlidingSelection'
import { DiffCounts } from '@/components/shared/DiffCounts'
import { editorDocument, invalidateEditorFileCache, useEditorStore } from '@/stores/editor'
import { useThemeStore } from '@/stores/theme'
import { GitCompareArrows, Dock, ExternalLink, X, Pin, PinOff, RefreshCw, Save, Search, Copy, FolderOpen } from 'lucide-react'
import { isEditorFindShortcut, openEditorFind, type FindableEditor } from '@/lib/editor-find'
import { attachWheelScrollX, revealStripItem } from '@/lib/wheel-scroll-x'
import { classifyFile } from '@/lib/file-classification'
import { resolveFilePresentation } from '@/lib/file-presentation'
import { useI18n } from '@/i18n/useI18n'
import { ViewerAction, ViewerActive, ViewerToolbarTarget } from './viewers/ViewerToolbar'
import { ToolbarMenu } from './viewers/ToolbarMenu'
import { parseRuntimeResource } from '../../../shared/workspace-runtime'
import { isTextFileView } from '../../../shared/editor'

interface EditorWindowParams {
  filePath: string
  workspacePath: string
}

function getEditorWindowParams(): EditorWindowParams | null {
  const params = new URLSearchParams(window.location.search)
  const filePath = params.get('editorFile')
  const workspacePath = params.get('workspacePath')
  if (!filePath || !workspacePath) return null
  return { filePath, workspacePath }
}

export function StandaloneFileEditor({ embedded = false, active = true, focused = active, closeRef }: {
  embedded?: boolean
  active?: boolean
  focused?: boolean
  closeRef?: Ref<() => void>
}) {
  const { t } = useI18n('editor')
  const rootRef = useRef<HTMLDivElement>(null)
  const [toolbarTarget, setToolbarTarget] = useState<HTMLDivElement | null>(null)
  const [compactControls, setCompactControls] = useState(false)
  useEffect(() => {
    const root = rootRef.current
    if (!root) return
    const update = () => setCompactControls(root.clientWidth <= 480)
    const observer = new ResizeObserver(update)
    observer.observe(root)
    update()
    return () => observer.disconnect()
  }, [])
  const findEditorRef = useRef<FindableEditor | null>(null)
  const tabStripRef = useRef<HTMLDivElement | null>(null)
  const scope = useEditorStore(state => state.workspacePath)
  const initialParams = useMemo(() => getEditorWindowParams(), [])
  const editorParams = useMemo(() => embedded ? (scope ? { filePath: '', workspacePath: scope } : null) : initialParams, [embedded, scope, initialParams])
  const [transferring, setTransferring] = useState(false)
  const [transferError, setTransferError] = useState<string | null>(null)
  const [pluginReadOnly, setPluginReadOnly] = useState(false)
  const openFiles = useEditorStore((state) => state.openFiles)
  const activeFileId = useEditorStore((state) => state.activeFileId)
  const openFile = useEditorStore((state) => state.openFile)
  const setActiveFile = useEditorStore((state) => state.setActiveFile)
  const closeFile = useEditorStore((state) => state.closeFile)
  const updateContent = useEditorStore((state) => state.updateContent)
  const saveFile = useEditorStore((state) => state.saveFile)
  const reviewDisk = useEditorStore(state => state.reviewDisk)
  const activeFile = openFiles.find((file) => file.id === activeFileId) ?? null
  const [pathActionMessage, setPathActionMessage] = useState<{ fileId: string; failed: boolean; detail?: string } | null>(null)
  useEffect(() => { setPathActionMessage(null) }, [activeFileId])
  const handlePathAction = async (action: 'copy' | 'reveal') => {
    if (!activeFile) return
    setPathActionMessage(null)
    try {
      if (action === 'copy') {
        await navigator.clipboard.writeText(parseRuntimeResource(activeFile.absolutePath)?.path ?? activeFile.absolutePath)
        setPathActionMessage({ fileId: activeFile.id, failed: false })
      } else {
        const result = await window.electron.file.reveal(activeFile.absolutePath)
        if (!result.success) throw new Error(result.error)
      }
    } catch (error) {
      setPathActionMessage({ fileId: activeFile.id, failed: true, detail: error instanceof Error ? error.message : String(error) })
    }
  }
  const { confirmClose, closeDialog } = useEditorCloseDialog()
  const [diffFileId, setDiffFileId] = useState<string | null>(null)
  const [baselineStatus, setBaselineStatus] = useState<'loading' | 'unavailable' | null>(null)
  const [baselineContent, setBaselineContent] = useState<string | undefined>(undefined)
  const [baselineFileId, setBaselineFileId] = useState<string | null>(null)
  const [isPinned, setIsPinned] = useState(false)
  const viewedPath = activeFile && !activeFile.isLoading && !activeFile.error && activeFile.viewType !== 'binary'
    ? activeFile.absolutePath : null
  // report only successfully loaded, viewable files to the main workbench — see weave:workbench-appearance-onboarding
  useEffect(() => {
    if (!active || !editorParams || !viewedPath) return
    window.electron.window.reportEditorViewed({ filePath: viewedPath, workspacePath: editorParams.workspacePath })
  }, [active, viewedPath, editorParams])
  // 正式入口在 React 挂载前加载主题；保留幂等调用，供直接挂载组件的宿主初始化。
  // weave:workbench-appearance-theme
  useEffect(() => {
    void useThemeStore.getState().load()
  }, [])
  const pendingFind = useRef<string | null>(null)
  const handleEditorMount = useCallback((editor: FindableEditor | null) => {
    findEditorRef.current = editor
    if (editor && activeFileId && pendingFind.current === activeFileId) {
      pendingFind.current = null
      openEditorFind(editor)
    }
  }, [activeFileId])
  useEffect(() => { pendingFind.current = null }, [activeFileId])

  // Find and compare also work when Markdown or HTML is showing only the
  // preview. Keep that preview visible and open its source alongside it.
  const showSource = useCallback(() => {
    if (!activeFileId) return
    const store = useEditorStore.getState()
    const file = store.openFiles.find(item => item.id === activeFileId)
    if ((file?.viewType === 'markdown' || file?.viewType === 'html') && (file.viewState?.previewMode ?? 'preview') === 'preview') {
      store.updateViewState(activeFileId, { previewMode: 'split' })
    }
  }, [activeFileId])
  const requestFind = useCallback(() => {
    if (openEditorFind(findEditorRef.current)) return
    pendingFind.current = activeFileId
    showSource()
  }, [activeFileId, showSource])
  const toggleCompare = () => {
    if (diffFileId !== activeFileId) showSource()
    setDiffFileId(diffFileId === activeFileId ? null : activeFileId)
  }
  const canFind = Boolean(!pluginReadOnly && activeFile && !activeFile.error && isTextFileView(activeFile.viewType))

  // 标签条横向滚动条隐藏，竖向滚轮换轴横向滚、选中 tab 自动入视口 — weave:workbench-files-preview-style
  useEffect(() => {
    const strip = tabStripRef.current
    return strip ? attachWheelScrollX(strip) : undefined
  }, [])
  useEffect(() => {
    const strip = tabStripRef.current
    if (strip) revealStripItem(strip, 'data-tab-id', activeFileId)
  }, [activeFileId])

  useEffect(() => {
    if (embedded || !editorParams) return
    void openFile(editorParams.filePath, editorParams.workspacePath)
    const unsubscribe = window.electron.window.onEditorRefresh(async (payload) => {
      try {
        await useEditorStore.getState().acceptDelivery(payload)
        if (payload.requestId) window.electron.window.editorReceived(payload.requestId, true)
      } catch {
        if (payload.requestId) window.electron.window.editorReceived(payload.requestId, false)
      }
    })
    window.electron.window.editorReady()
    return unsubscribe
  }, [editorParams, openFile, embedded])

  // standalone editors auto-refresh clean tabs on external disk changes — see weave:workbench-files-windows
  useEffect(() => {
    if (embedded || !editorParams) return
    const workspacePath = editorParams.workspacePath
    return window.electron.fileTree.onChanged((payload) => {
      if (payload.workspacePath !== workspacePath) return
      invalidateEditorFileCache(payload.changedFilePath || workspacePath)
      void useEditorStore.getState().reloadOpenFiles(workspacePath, payload.changedFilePath ?? null)
    })
  }, [editorParams, embedded])

  // +N/−N 徽标取 git 变更统计，零隐藏，与会话侧同源 — weave:workbench-files-preview-style
  const [changeStats, setChangeStats] = useState<ReadonlyMap<string, { additions: number; deletions: number }>>(new Map())
  useEffect(() => {
    const workspacePath = editorParams?.workspacePath
    setChangeStats(new Map())
    if (!workspacePath) return
    let generation = 0
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      const request = ++generation
      void window.electron.git.status(workspacePath).then(status => {
        if (request !== generation) return
        const next = new Map<string, { additions: number; deletions: number }>()
        for (const change of status.changes) {
          const additions = change.additions ?? 0
          const deletions = change.deletions ?? 0
          if (additions > 0 || deletions > 0) next.set(change.path, { additions, deletions })
        }
        setChangeStats(next)
      }).catch(() => { if (request === generation) setChangeStats(new Map()) })
    }
    const unsubscribe = window.electron.fileTree.onChanged(payload => {
      if (payload.workspacePath !== workspacePath) return
      clearTimeout(timer)
      timer = setTimeout(refresh, 250)
    })
    // Keep Git scanning out of the editor's first frame.
    timer = setTimeout(refresh, 150)
    return () => {
      generation++
      clearTimeout(timer)
      unsubscribe()
    }
  }, [editorParams?.workspacePath])

  const closeWindow = useCallback(() => {
    if (embedded) useEditorStore.getState().closePanel()
    else void window.electron.window.confirmEditorClose()
  }, [embedded])

  const handleWindowClose = useCallback(() => {
    if (transferring) return
    confirmClose(useEditorStore.getState().openFiles.map(file => file.id), closeWindow)
  }, [confirmClose, closeWindow, transferring])

  useImperativeHandle(closeRef, () => handleWindowClose, [handleWindowClose])
  useEffect(() => embedded ? undefined : window.electron.window.onEditorCloseRequested(handleWindowClose), [handleWindowClose, embedded])

  useEffect(() => {
    let cancelled = false
    const file = useEditorStore.getState().openFiles.find(item => item.id === activeFileId)
    if (!file || !editorParams || diffFileId !== file.id) return
    setBaselineStatus('loading')
    setBaselineFileId(null)
    void window.electron.git.fileBaseline(editorParams.workspacePath, file.path)
      .then(baseline => {
        if (cancelled) return
        // The editable text excludes the UTF-8 signature. Match that view on HEAD.
        setBaselineContent(baseline?.available ? baseline.content.replace(/^\uFEFF/, '') : undefined)
        setBaselineFileId(file.id)
        setBaselineStatus(baseline?.available ? null : 'unavailable')
      })
      .catch(() => { if (!cancelled) setBaselineStatus('unavailable') })
    return () => { cancelled = true }
  }, [activeFileId, activeFile?.mtime, diffFileId, editorParams])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!focused || event.defaultPrevented || event.isComposing || transferring) return
      if (canFind && isEditorFindShortcut(event)) {
        event.preventDefault()
        requestFind()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (activeFileId && !pluginReadOnly) void saveFile(activeFileId)
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [focused, activeFileId, saveFile, transferring, pluginReadOnly, canFind, requestFind])

  useEffect(() => {
    if (embedded) return
    document.title = activeFile ? t('editor:fileEditor.documentTitle', { prefix: activeFile.isDirty ? '* ' : '', name: activeFile.name }) : t('editor:fileEditor.windowTitle')
  }, [activeFile, t, embedded])

  const togglePinned = useCallback(async () => {
    const result = await window.electron.window.setAlwaysOnTop(!isPinned)
    setIsPinned(result.value)
  }, [isPinned])

  const moveSession = useCallback(async () => {
    if (!activeFile || !editorParams || transferring) return
    setTransferring(true)
    setTransferError(null)
    try {
      // Do not move a draft with the old version while a save is replacing
      // its disk baseline. Keep failures and conflicts visible in this host.
      const pending = openFiles.flatMap(file => editorDocument(file).saving ?? [])
      if (pending.length && (await Promise.all(pending)).includes(false)) return
      if (useEditorStore.getState().workspacePath !== editorParams.workspacePath) return
      findEditorRef.current?.savePosition()
      const payload = { filePath: activeFile.absolutePath, workspacePath: editorParams.workspacePath, session: useEditorStore.getState().exportSession() }
      const result = embedded
        ? await window.electron.window.openEditor({ ...payload, floating: true })
        : await window.electron.window.embedEditor(payload)
      if (!result.success) throw new Error(result.error)
      if (embedded) useEditorStore.getState().releaseScope(editorParams.workspacePath)
    } catch {
      setTransferError(t('editor:fileEditor.transferFailed'))
    } finally { setTransferring(false) }
  }, [activeFile, openFiles, editorParams, embedded, transferring, t])

  const titlebarDrag = embedded ? {} : { WebkitAppRegion: 'drag' } as CSSProperties
  const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties
  const diffEnabled = Boolean(activeFile && diffFileId === activeFile.id)
  const activeBaselineContent = diffEnabled && baselineFileId === activeFile?.id ? baselineContent : undefined
  const canSave = canFind && !activeFile?.isLoading && !activeFile?.error

  return (
    <ViewerActive.Provider value={active}>
    <ViewerToolbarTarget.Provider value={toolbarTarget}>
    <div ref={rootRef} data-editor-window-state="ready" data-editor-host={embedded ? 'embedded' : 'floating'} aria-busy={transferring}
      className={`editor-window ${embedded ? 'h-full' : 'h-screen'} flex flex-col overflow-hidden`} style={{ background: 'var(--shell-canvas)', color: 'var(--shell-text)' }}>
      <div
        {...(transferring ? { inert: '' } : {})}
        className="editor-titlebar relative h-[42px] shrink-0 flex items-center select-none"
        style={titlebarDrag}
      >
        {!embedded && <div
          data-editor-window-drag-strip
          className="absolute inset-x-0 top-0 z-20 h-2"
          style={titlebarDrag}
          aria-hidden="true"
        />}
        {!embedded && <WindowControls onClose={handleWindowClose} />}
        {/* 文件标签复用终端选中底色，图标与关闭按钮使用中性色。见 weave:workbench-files-preview-style */}
        <ScrollArea
          axis="x"
          scrollbar="hidden"
          data-editor-drag-region
          ref={tabStripRef}
          className="filetab-strip relative flex h-8 min-w-0 flex-1 items-center gap-1"
          style={titlebarDrag}
        >
          <SlidingSelection containerRef={tabStripRef} activeId={activeFileId} itemAttribute="data-tab-id"
            layoutKey={openFiles.map((file) => file.id).join(',')} className={paneTabs.tabIndicator} testId="editor-tab-indicator" />
          {openFiles.map((file) => {
            const isActive = file.id === activeFileId
            return (
              <div
                key={file.id}
                data-editor-tab={file.absolutePath}
                data-tab-id={file.id}
                data-active={isActive ? 'true' : 'false'}
                className={`${paneTabs.tab} filetab font-mono`}
                style={noDrag}
              >
                {file.isDirty ? <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--shell-accent)' }} /> : null}
                <FileTypeIcon presentation={resolveFilePresentation(classifyFile(file.name))} />
                <button
                  type="button"
                  aria-pressed={isActive}
                  title={file.path}
                  className="filetab-name w-0 min-w-[8ch] flex-1 truncate text-left"
                  onClick={() => setActiveFile(file.id)}
                >
                  {file.name}
                </button>
                <DiffCounts additions={changeStats.get(file.path)?.additions ?? 0} deletions={changeStats.get(file.path)?.deletions ?? 0} />
                {file.externalChanged ? (
                  <button
                    type="button"
                    className="relative shrink-0 border-0 bg-transparent p-0 hover:opacity-80"
                    style={{ color: 'var(--shell-accent-strong)' }}
                    title={t('editor:fileEditor.reviewDisk')}
                    data-editor-review
                    onClick={() => { setActiveFile(file.id); void reviewDisk(file.id) }}
                  >
                    <RefreshCw size={11} strokeWidth={2} />
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label={t('editor:fileEditor.closeTab', { name: file.name })}
                  className="filetab-close h-5 w-5 shrink-0 border-0 p-0"
                  onClick={() => {
                    confirmClose([file.id], () => {
                      closeFile(file.id)
                      if (useEditorStore.getState().openFiles.length === 0) closeWindow()
                    })
                  }}
                >
                  <X size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </ScrollArea>
        <div className="relative z-10 flex shrink-0 items-center gap-1" style={noDrag}>
          <ToolbarMenu label={t('editor:fileEditor.moreActions')}>
            <button type="button" disabled={!activeFile} onClick={() => void handlePathAction('copy')}>
              <Copy size={15} />{t('editor:fileTree.contextMenu.copyAbsolutePath')}
            </button>
            <button type="button" disabled={!activeFile || Boolean(parseRuntimeResource(activeFile.absolutePath))}
              onClick={() => void handlePathAction('reveal')}>
              <FolderOpen size={15} />{t('editor:fileTree.contextMenu.revealInExplorer')}
            </button>
            {compactControls && canFind && <>
              <button type="button" onClick={requestFind}><Search size={15} />{t('editor:fileEditor.find')}</button>
              <button type="button" aria-pressed={diffEnabled} onClick={toggleCompare}><GitCompareArrows size={15} />{t('editor:fileEditor.compareHead')}</button>
            </>}
            <button type="button" disabled={!activeFile || !editorParams || transferring || openFiles.some(file => file.isLoading)}
              onClick={() => void moveSession()}>
              {embedded ? <ExternalLink size={15} /> : <Dock size={15} />}
              {t(embedded ? 'editor:fileEditor.detachToFloat' : 'editor:fileEditor.embedToMain')}
            </button>
            {!embedded && <button type="button" aria-pressed={isPinned} onClick={() => void togglePinned()}>
              {isPinned ? <PinOff size={15} /> : <Pin size={15} />}{t(isPinned ? 'editor:fileEditor.unpinWindow' : 'editor:fileEditor.pinWindow')}
            </button>}
          </ToolbarMenu>
        </div>
      </div>
      {(canFind || canSave) && <div className="editor-toolbar" {...(transferring ? { inert: '' } : {})}>
        <div ref={setToolbarTarget} className="editor-toolbar-slot" />
        {canFind && <>
          <ViewerAction variant="tab" aria-pressed={diffEnabled} data-on={diffEnabled ? 'true' : undefined}
            label={t('editor:fileEditor.compareHead')}
            onClick={toggleCompare} className="editor-wide-action">
            <GitCompareArrows size={15} aria-hidden="true" />
          </ViewerAction>
          <ViewerAction label={t('editor:fileEditor.find')} hint={t('editor:fileEditor.findTitle')}
            onClick={requestFind} className="editor-wide-action">
            <Search size={15} aria-hidden="true" />
          </ViewerAction>
        </>}
        {canSave && <ViewerAction variant="tab" disabled={Boolean(activeFile?.conflictDisk)} onClick={() => activeFileId && void saveFile(activeFileId)}
          label={t('editor:fileEditor.save')} data-on={activeFile?.isDirty ? 'true' : undefined}
          ><Save size={15} aria-hidden="true" /></ViewerAction>}
      </div>}
      {transferError && <div role="alert" className="px-3 py-1 text-xs text-[var(--shell-diff-del)]">{transferError}</div>}
      {pathActionMessage?.fileId === activeFileId && <div role={pathActionMessage.failed ? 'alert' : 'status'} className="px-3 py-1 text-xs"
        style={{ color: pathActionMessage.failed ? 'var(--shell-diff-del)' : 'var(--shell-muted)' }}>
        {t(pathActionMessage.failed ? 'editor:fileTree.operationFailed' : 'editor:fileEditor.pathCopied')}
        {pathActionMessage.failed && pathActionMessage.detail && `: ${pathActionMessage.detail}`}
      </div>}
      {activeFile?.saveError && <div role="alert" className="px-3 py-1 text-xs text-[var(--shell-diff-del)]">
        {t('editor:fileEditor.saveFailed', { name: activeFile.name })} {activeFile.saveError}
      </div>}
      {activeFile?.saveConflict && <div role="alert" data-editor-conflict className="px-3 py-1 text-xs text-[var(--shell-diff-del)]">
        {t('plugins:documentConflict')}
        {activeFile.conflictDisk && <><p>{t('plugins:conflictReviewHint')}</p>
          <div className="flex flex-wrap items-start gap-2 py-1 text-[var(--shell-text)]">
            <Button size="small" variant="primary" onClick={() => void useEditorStore.getState().saveReviewedConflict(activeFile.id, activeFile.conflictDisk!.version)}>{t('plugins:saveReviewedConflict')}</Button>
            <details key={activeFile.id + activeFile.conflictDisk.version + activeFile.draftRevision}>
              <summary className="cursor-pointer py-1">{t('editor:fileEditor.reloadDisk')}</summary>
              <Button size="small" onClick={() => void reviewDisk(activeFile.id, true)}>{t('editor:fileEditor.discardDraft')}</Button>
            </details>
          </div>
        </>}
      </div>}
      {diffEnabled && !activeFile?.saveConflict && baselineStatus && <div role="status" className="px-3 py-1 text-xs" style={{ color: 'var(--shell-muted)' }}>
        {t(baselineStatus === 'loading' ? 'editor:fileEditor.diffLoading' : 'editor:fileEditor.diffUnavailable')}
      </div>}
      <div {...(transferring ? { inert: '' } : {})} className="relative flex-1 overflow-hidden" style={{ minHeight: 0 }}>
        {activeFile ? (
          <FileViewerContent
            pluginViewers={embedded}
            onReadOnlyChange={setPluginReadOnly}
            key={`${activeFile.id}:${activeFile.absolutePath}`}
            file={activeFile}
            workspacePath={editorParams?.workspacePath}
            diffOriginalContent={activeFile.saveConflict ? activeFile.conflictDisk?.text : activeBaselineContent}
            onContentChange={(content) => updateContent(activeFile.id, content)}
            onEditorMount={handleEditorMount}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--shell-dim)' }}>
            {t('editor:fileEditor.missingFileInfo')}
          </div>
        )}
      </div>
      {embedded ? createPortal(closeDialog, document.body) : closeDialog}
    </div>
    </ViewerToolbarTarget.Provider>
    </ViewerActive.Provider>
  )
}
