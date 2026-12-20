import { memo, useCallback, useState, type DragEvent, type MouseEvent } from 'react'
import { Button } from '@janusx/ui'
import { reviewInGit } from '@/stores/project-review'
import { LoaderCircle } from 'lucide-react'
import type { FileNode, GitFileChange } from '@/types'
import {
  clearWorkspaceFileDragData,
  getActiveWorkspaceFileDragData,
  hasWorkspaceFileDrag,
  readWorkspaceFileDragData,
  setWorkspaceFileDragData,
  type WorkspaceFileDragPayload,
} from '@/lib/terminal-file-reference'
import { getParentPath, isPathInScope } from '@/features/workspace/file-tree'
import { warmupEditorRuntime } from '@/lib/editor-warmup'
import { classifyFile } from '@/lib/file-classification'
import { resolveFilePresentation } from '@/lib/file-presentation'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { useI18n } from '@/i18n/useI18n'
import styles from './file-tree.module.css'

const FILE_CHANGE_VISUALS: Record<GitFileChange['status'], { label: string; color: string; titleKey: string }> = {
  M: { label: 'M', color: 'var(--status-warning)', titleKey: 'editor:fileTree.gitStatus.modified' },
  A: { label: 'A', color: 'var(--shell-diff-add)', titleKey: 'editor:fileTree.gitStatus.added' },
  D: { label: 'D', color: 'var(--shell-diff-del)', titleKey: 'editor:fileTree.gitStatus.deleted' },
  R: { label: 'R', color: 'var(--status-info)', titleKey: 'editor:fileTree.gitStatus.renamed' },
  '??': { label: 'A', color: 'var(--shell-diff-add)', titleKey: 'editor:fileTree.gitStatus.untracked' },
  UU: { label: '!', color: 'var(--status-danger)', titleKey: 'editor:fileTree.gitStatus.conflict' },
}

function canMoveFileToDirectory(
  payload: WorkspaceFileDragPayload | null,
  targetDirectoryPath: string,
  workspacePath: string,
): payload is WorkspaceFileDragPayload & { type: 'file' } {
  return payload?.type === 'file'
    && payload.workspacePath === workspacePath
    && getParentPath(payload.path) !== targetDirectoryPath
}

export interface DirectoryChangeSummary {
  count: number
  additions: boolean
  deletions: boolean
}

const compactLines = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

export interface FileTreeItemProps {
  node: FileNode
  workspacePath: string
  depth: number
  activeFilePath: string | null
  expanded: boolean
  expandedPaths: Set<string>
  loading: boolean
  loadingDirectoryPaths: ReadonlySet<string>
  fileChange: GitFileChange | null
  fileChangeMap: Map<string, GitFileChange>
  changedDirs: Map<string, DirectoryChangeSummary>
  onSelect: (path: string) => void
  onToggleDirectory: (node: FileNode) => void
  onOpenFile: (path: string) => void
  onMoveFile: (sourcePath: string, targetDirectoryPath: string, workspacePath: string) => void | Promise<void>
  onOpenContextMenu: (event: MouseEvent<HTMLDivElement>, node: FileNode) => void
}

export function FileTreeItem({
  node,
  workspacePath,
  depth,
  activeFilePath,
  expanded,
  expandedPaths,
  loading,
  loadingDirectoryPaths,
  fileChange,
  fileChangeMap,
  changedDirs,
  onSelect,
  onToggleDirectory,
  onOpenFile,
  onMoveFile,
  onOpenContextMenu,
}: FileTreeItemProps) {
  const { t } = useI18n('editor')
  const isFolder = node.type === 'directory'
  const isActive = activeFilePath === node.path
  const isGitIgnored = node.isGitIgnored === true
  const changeVisual = !isFolder && fileChange ? FILE_CHANGE_VISUALS[fileChange.status] : null
  const additions = fileChange?.additions ?? 0
  const deletions = fileChange?.deletions ?? 0
  const showStatus = (!additions && !deletions) || fileChange?.status === 'UU' || fileChange?.status === 'R'
  const changeTitle = changeVisual && [
    t(changeVisual.titleKey),
    (additions || deletions) && t('git:filePreview.stats', { additions, deletions }),
    t('fileTree.showChange'),
  ].filter(Boolean).join(' · ')
  const directoryChange = isFolder ? changedDirs.get(node.path) : null
  const presentation = resolveFilePresentation(classifyFile(node.path, node.type))
  const [dropActive, setDropActive] = useState(false)

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (isFolder) {
      if (event.detail <= 1) onToggleDirectory(node)
    } else if (event.detail === 2) {
      onOpenFile(node.path)
    } else if (event.detail <= 1) {
      onSelect(node.path)
      if (!/\.html?$/i.test(node.path)) void warmupEditorRuntime()
    }
  }

  const handleDragStart = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      setWorkspaceFileDragData(event.dataTransfer, {
        type: node.type,
        name: node.name,
        path: node.path,
        workspacePath,
      })
    },
    [node.name, node.path, node.type, workspacePath],
  )

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    const payload = getActiveWorkspaceFileDragData()
    if (!isFolder || !hasWorkspaceFileDrag(event.dataTransfer) || !canMoveFileToDirectory(payload, node.path, workspacePath)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
    setDropActive(true)
  }, [isFolder, node.path, workspacePath])

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropActive(false)
  }, [])

  const handleDrop = useCallback((event: DragEvent<HTMLDivElement>) => {
    setDropActive(false)
    if (!isFolder) return
    const payload = readWorkspaceFileDragData(event.dataTransfer) ?? getActiveWorkspaceFileDragData()
    if (!canMoveFileToDirectory(payload, node.path, workspacePath)) return
    event.preventDefault()
    event.stopPropagation()
    clearWorkspaceFileDragData()
    void onMoveFile(payload.path, node.path, payload.workspacePath)
  }, [isFolder, node.path, onMoveFile, workspacePath])

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault()
      event.stopPropagation()
      if (!isFolder) onSelect(node.path)
      onOpenContextMenu(event, node)
    },
    [isFolder, node, onOpenContextMenu, onSelect],
  )

  return (
    <div>
      <div
        data-file-path={node.path}
        data-selected={isActive}
        data-git-ignored={isGitIgnored ? 'true' : undefined}
        data-drop-target={dropActive ? 'true' : undefined}
        data-directory-loading={loading ? 'true' : undefined}
        aria-busy={loading || undefined}
        onClick={handleClick}
        onKeyDown={event => {
          if (event.currentTarget !== event.target || !['Enter', ' '].includes(event.key)) return
          event.preventDefault()
          if (isFolder) onToggleDirectory(node)
          else onOpenFile(node.path)
        }}
        tabIndex={0}
        aria-label={node.path}
        onContextMenu={handleContextMenu}
        draggable
        onDragStart={handleDragStart}
        onDragEnd={clearWorkspaceFileDragData}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={styles.row}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
      >
        {isFolder && <div className={styles.chevron} data-expanded={expanded} />}
        <span className="flex shrink-0" style={{ marginLeft: isFolder ? 0 : 6 }}>
          <FileTypeIcon presentation={presentation} active={isActive} />
        </span>
        <span className={styles.name} data-file-name={node.name}>
          {node.name}
        </span>
        {isFolder && loading && (
          <LoaderCircle className={styles.directorySpinner} size={12} strokeWidth={1.6} aria-hidden="true" />
        )}
        {changeVisual && fileChange && (
          <Button variant="plain" className={styles.statusButton} data-git-status={fileChange.status}
            title={changeTitle ?? undefined}
            aria-label={changeTitle + ' · ' + node.name}
            onClick={event => { event.stopPropagation(); reviewInGit({ cwd: workspacePath, file: fileChange.path, staged: fileChange.staged }) }}>
            {showStatus && <span style={{ color: changeVisual.color }}>{changeVisual.label}</span>}
            {additions > 0 && <span data-git-additions className={styles.gitAddition}>+{compactLines.format(additions)}</span>}
            {deletions > 0 && <span data-git-deletions className={styles.gitDeletion}>−{compactLines.format(deletions)}</span>}
          </Button>
        )}
        {!expanded && directoryChange && (
          <span data-git-dirty className={styles.gitAggregate}
            data-has-additions={directoryChange.additions || undefined}
            data-has-deletions={directoryChange.deletions || undefined}
            title={t('editor:fileTree.directoryChange.count', { count: directoryChange.count })}>
            {directoryChange.count}
          </span>
        )}
      </div>
      {isFolder && node.children && expanded && (
        <div>
          {node.children.map((child) => (
            <MemoizedFileTreeItem
              key={child.path}
              node={child}
              workspacePath={workspacePath}
              depth={depth + 1}
              activeFilePath={activeFilePath && isPathInScope(activeFilePath, child.path) ? activeFilePath : null}
              expanded={expandedPaths.has(child.path)}
              expandedPaths={expandedPaths}
              loading={loadingDirectoryPaths.has(child.path)}
              loadingDirectoryPaths={loadingDirectoryPaths}
              fileChange={fileChangeMap.get(child.path) ?? null}
              fileChangeMap={fileChangeMap}
              changedDirs={changedDirs}
              onSelect={onSelect}
              onToggleDirectory={onToggleDirectory}
              onOpenFile={onOpenFile}
              onMoveFile={onMoveFile}
              onOpenContextMenu={onOpenContextMenu}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export const MemoizedFileTreeItem = memo(FileTreeItem)
