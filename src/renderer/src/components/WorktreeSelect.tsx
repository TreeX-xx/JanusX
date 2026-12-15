import { Select } from '@janusx/ui'
import { useI18n } from '@/i18n/useI18n'
import { openSessionLauncher } from '@/lib/session-launcher'
import { EMPTY_WORKTREE_LIST, sameScopePath, useWorktreeStore } from '@/stores/worktree'
import { BranchIcon } from './ui/BranchIcon'
import composerStyles from './ComposerOptions.module.css'
import styles from './TerminalSelector.module.css'

export function WorktreeSelect({ workspaceId, cwd, fromSession = false, disabled = false, onChange, compact = false }: {
  workspaceId: string; cwd: string; fromSession?: boolean; disabled?: boolean
  onChange?: (path: string) => void; compact?: boolean
}) {
  const { t } = useI18n()
  const trees = useWorktreeStore(s => s.worktreesByWorkspace[workspaceId] ?? EMPTY_WORKTREE_LIST)
  if (!trees.length) return null
  const paths = trees.map(tree => tree.path)
  const parentPath = cwd.replace(/\\/g, '/')
  const selected = paths.find(path => sameScopePath(path, cwd)) ?? paths
    .filter(path => {
      const root = path.replace(/\\/g, '/').replace(/\/$/, '')
      return parentPath[root.length] === '/' && sameScopePath(root, parentPath.slice(0, root.length))
    }).sort((a, b) => b.length - a.length)[0]
  const control = <Select appearance={fromSession ? 'unstyled' : compact ? 'chip' : 'inline'} className={fromSession ? `${styles.branch} ${composerStyles.control}` : styles.branch}
    dropdownBoundary={fromSession ? undefined : '[data-launcher-boundary]'} dropdownClassName="workbench-option-list" role="combobox" prefix={<BranchIcon />} showArrow={false} showValueTitle={fromSession} value={selected ?? ''}
    ariaLabel={t(fromSession ? 'common:navigation.branchSession' : 'common:navigation.branch')} placeholder={t('common:navigation.branch')}
    disabled={disabled} options={trees.map(tree => ({ value: tree.path, label: tree.branch || tree.path.split(/[/\\]/).filter(Boolean).at(-1) || tree.path, icon: <BranchIcon /> }))}
    onChange={path => {
      if (fromSession && selected && sameScopePath(selected, path)) return
      if (fromSession) openSessionLauncher({ workspaceId, cwd: path })
      else onChange?.(path)
    }} />
  return compact ? <div className={styles.field}><span>{t('terminal:worktree.branchLabel')}</span>{control}</div> : control
}
