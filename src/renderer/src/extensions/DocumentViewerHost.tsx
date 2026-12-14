// Note: .agents/notes/plugins/plugin-contract-v1.md — embedded editor viewer selection and fallback.
import { Button, Select } from '@janusx/ui'
import { useBrowserOcclusion } from '@/hooks/useBrowserOcclusion'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useEditorStore } from '@/stores/editor'
import { useI18n } from '@/i18n/useI18n'
import type { OpenFile } from '../../../shared/editor'
import { PluginViewShell, usePluginSnapshot } from './plugin-runtime'
import { documentViewerCandidates, readDocumentViewerDefault, saveDocumentViewerDefault } from './document-viewers'

export function DocumentViewerHost({ file, workspacePath, children, forceBuiltin, onReadOnlyChange }: {
  file: OpenFile; workspacePath?: string; children: ReactNode; forceBuiltin: boolean; onReadOnlyChange?: (value: boolean) => void
}) {
  const { t } = useI18n('plugins')
  const [menuOpen, setMenuOpen] = useState(false)
  useBrowserOcclusion(menuOpen)
  const snapshot = usePluginSnapshot()
  const projectId = useWorkspaceStore(state => state.activeWorkspaceId)
  const project = useWorkspaceStore(state => state.workspaces.find(item => item.id === state.activeWorkspaceId))
  const root = useWorktreeStore(state => projectId ? state.activePaths[projectId] ?? project?.path : undefined)
  const [preferred, setPreferred] = useState(() => readDocumentViewerDefault(file.path))
  const [failure, setFailure] = useState('')
  const [failedViewer, setFailedViewer] = useState('')
  const candidates = root === workspacePath && projectId ? documentViewerCandidates(snapshot, projectId, file.path.replaceAll('\\', '/')) : []
  const selectedId = file.viewState?.viewerId ?? preferred
  const selected = candidates.find(viewer => viewer.key === selectedId)
  const identity = selected ? `${selected.key}:${selected.digest}` : ''
  const ownsDraft = Boolean(identity && file.pluginDraftViewer === identity)
  const showPlugin = selected && (!file.isDirty || ownsDraft) && !forceBuiltin && failedViewer !== identity
  const pluginVisible = Boolean(showPlugin)
  const readOnly = pluginVisible && !(ownsDraft && file.pluginDraftSession)
  useEffect(() => { onReadOnlyChange?.(readOnly); return () => onReadOnlyChange?.(false) }, [readOnly, onReadOnlyChange])
  const onFailure = useCallback((code: string) => { setFailedViewer(identity); setFailure(code) }, [identity])
  const onDocumentEdit = useCallback((baseText: string, text: string, version: string) => {
    const state = useEditorStore.getState()
    if (state.workspacePath !== workspacePath) return false
    return state.applyPluginDraft(file.id, baseText, text, version, identity)
  }, [file.id, workspacePath, identity])
  const onDocumentDraft = useCallback((baseText: string, version: string, update?: { text: string; expectedRevision: number }) => {
    const state = useEditorStore.getState()
    if (state.workspacePath !== workspacePath) return null
    return state.accessPluginDraft(file.id, identity, baseText, version, update)
  }, [file.id, workspacePath, identity])
  const choose = (viewerId: string) => {
    setFailedViewer(''); setFailure('')
    useEditorStore.getState().updateViewState(file.id, { viewerId })
  }
  if (!candidates.length && selectedId === 'builtin' && !failure) return <>{children}</>
  return <div className="flex h-full min-h-0 flex-col" data-document-viewer={showPlugin ? selected.key : 'builtin'}>
    <div className="flex flex-wrap shrink-0 items-center gap-2 px-3 py-1 text-xs text-[var(--shell-muted)]">
      <Select role="combobox" appearance="chip" className="max-w-[14rem]" ariaLabel={t('plugins:documentViewer')}
        disabled={file.isDirty || forceBuiltin} value={selected?.key ?? 'builtin'} onChange={choose} onOpenChange={setMenuOpen}
        options={[{ value: 'builtin', label: t('plugins:builtinViewer') },
          ...candidates.map(viewer => ({ value: viewer.key, label: viewer.title === viewer.pluginName ? viewer.title : viewer.title + ' · ' + viewer.pluginName }))]} />
      <Button variant="ghost" size="small" disabled={file.isDirty || forceBuiltin} onClick={() => {
        try { saveDocumentViewerDefault(file.path, selected?.key ?? 'builtin'); setPreferred(selected?.key ?? 'builtin'); setFailure('') }
        catch { setFailure('STORAGE_UNAVAILABLE') }
      }}>{t('plugins:defaultViewer')}</Button>
      {selected && <Button variant="ghost" size="small" disabled={file.isDirty || forceBuiltin} onClick={() => { choose('builtin'); try { saveDocumentViewerDefault(file.path, 'builtin'); setPreferred('builtin') } catch { setFailure('STORAGE_UNAVAILABLE') } }}>{t('plugins:resetViewer')}</Button>}
    </div>
    {file.isDirty && <p className="px-3 text-xs">{t('plugins:viewerDirty')}
      {ownsDraft && showPlugin && <Button variant="ghost" size="small" className="ml-2" onClick={() => choose('builtin')}>{t('plugins:reviewDraft')}</Button>}
    </p>}
    {(failure || !selected && selectedId !== 'builtin') && <p role="status" className="px-3 text-xs">{t('plugins:viewerFallback')} {failure}</p>}
    <div className="relative flex-1 min-h-0 overflow-hidden">
      {showPlugin ? <PluginViewShell key={`${identity}:${file.absolutePath}:${file.mtime}`} pluginId={selected.pluginId} localViewId={selected.view}
        viewId={`extension:${selected.pluginId}/${selected.view}`} location="workspace" active workspaceId={projectId} workspacePath={workspacePath ?? null}
        document={{ viewer: selected.id, path: file.path.replaceAll('\\', '/') }} onFailure={onFailure} onDocumentEdit={onDocumentEdit} onDocumentDraft={onDocumentDraft} /> : children}
    </div>
  </div>
}
