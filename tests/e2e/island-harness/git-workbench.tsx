import './tool-palette'
import { useGitStore } from '@/stores/git'
import { useWorkspaceStore } from '@/stores/workspace'
import { createRoot } from 'react-dom/client'
import { GitPanel } from '@/components/GitPanel'
import { registerProjectSession } from '@/stores/project-review'
import type { GitFileChange, GitHistoryCommit } from '../../../src/shared/ipc/git'

const hash = (i: number) => i.toString(16).padStart(40, 'a')
const commits: GitHistoryCommit[] = Array.from({ length: 85 }, (_, i) => ({
  hash: hash(i), shortHash: `ab${String(i).padStart(5, '0')}`,
  message: ['Merge feature/git-workbench', 'feat(git): keep changes and history independent', 'feat(graph): show branches and merges', 'fix(workspace): preserve draft on switch', 'refactor: share theme controls'][i % 5] + ` · ${i}`,
  author: i % 3 === 0 ? 'Tree' : 'JanusX', date: new Date(Date.UTC(2026, 10, 3, 8, 0) - i * 3600000).toISOString(),
  parents: i === 84 ? [] : i % 15 === 0 && i < 82 ? [hash(i + 1), hash(i + 2)] : [hash(Math.min(84, i % 15 === 1 ? i + 2 : i + 1))],
  refs: i === 0 ? [{ name: 'HEAD', kind: 'head' }, { name: 'main', kind: 'local' }, { name: 'origin/main', kind: 'remote' }] : i === 2 ? [{ name: 'feature/git-workbench', kind: 'local' }] : i === 9 ? [{ name: 'v0.9.7', kind: 'tag' }] : [],
}))
const files = new Map<string, GitFileChange[]>()
const getFiles = (cwd: string) => {
  if (!files.has(cwd)) files.set(cwd, Array.from({ length: 500 }, (_, i) => ({
    path: `src/${i < 250 ? 'components' : 'stores'}/file-${String(i).padStart(3, '0')}.tsx`,
    status: i % 10 === 4 ? '??' : i % 10 === 6 ? 'D' : 'M', staged: i < 3, additions: i + 2, deletions: i % 7,
  })))
  return files.get(cwd)!
}
const operations: Array<{ action: string; cwd: string; value?: unknown }> = []
const sshCwd = 'janusx-workspace://ssh-fixture/home/dev/project'
let sshChangeVersion = 0
let failCommit = false
let failDetail = false
let failDiff = false
let diffDelay = 0
Object.assign(window.electron.git, {
  status: async (cwd: string) => {
    operations.push({ action: 'status', cwd })
    return { isRepo: true, branch: { name: cwd.endsWith('other') ? 'feature/other' : 'main', upstream: 'origin/main', ahead: 3, behind: 2 }, clean: !getFiles(cwd).length, changes: getFiles(cwd) }
  },
  remoteVersions: async (cwd: string) => {
    operations.push({ action: 'remoteVersions', cwd })
    return { changes: String(sshChangeVersion), history: 'main' }
  },
  history: async (cwd, query) => {
    operations.push({ action: 'history', cwd, value: query })
    const offset = query.cursor?.offset ?? 0
    const items = query.scope === 'current' ? commits.slice(0, 12) : commits
    const next = offset + (query.limit ?? 60)
    return { commits: items.slice(offset, next), cursor: next < items.length ? { offset: next, snapshot: `${cwd}:${query.scope}` } : null, snapshot: `${cwd}:${query.scope}` }
  },
  stage: async (cwd, paths) => {
    operations.push({ action: 'stage', cwd, value: paths })
    files.set(cwd, getFiles(cwd).map(file => paths.includes(file.path) ? { ...file, staged: true } : file))
    return window.electron.git.status(cwd)
  },
  unstage: async (cwd, paths) => {
    operations.push({ action: 'unstage', cwd, value: paths })
    files.set(cwd, getFiles(cwd).map(file => paths.includes(file.path) ? { ...file, staged: false } : file))
    return window.electron.git.status(cwd)
  },
  commit: async (cwd, message) => {
    operations.push({ action: 'commit', cwd, value: message })
    if (failCommit) throw new Error('Commit hook rejected')
    files.set(cwd, getFiles(cwd).filter(file => !file.staged))
    return window.electron.git.status(cwd)
  },
  discard: async (cwd, path) => {
    operations.push({ action: 'discard', cwd, value: path })
    files.set(cwd, getFiles(cwd).filter(file => file.path !== path))
    return window.electron.git.status(cwd)
  },
  diff: async (cwd, path, staged) => {
    operations.push({ action: 'diff', cwd, value: { path, staged } })
    if (diffDelay) await new Promise(resolve => setTimeout(resolve, diffDelay))
    if (failDiff) throw new Error('Diff unavailable')
    if (path.endsWith('file-004.tsx')) return { content: 'Binary files /dev/null and image differ', truncated: false }
    if (path.endsWith('file-005.tsx')) return { content: '', truncated: false }
    if (path.endsWith('file-001.tsx')) return { content: `diff --git a/${path} b/${path}
@@ -71,6 +71,6 @@ function resolveView()
   const current = readWorkspace()
   const selected = current.activeFile
   if (!selected) return null
-  return renderPreview(selected)
+  return renderSource(selected)
 }
 export function closeView() {`, truncated: false }
    return { content: `diff --git a/${path} b/${path}\n@@ -1,2 +1,3 @@\n-export const view = 'stacked'\n+export const view = 'tabs'\n+// ${staged ? 'staged' : 'working'} changes\n keepContext()`, truncated: false }
  },
  changeSource: async (cwd, path, staged) => {
    operations.push({ action: 'changeSource', cwd, value: { path, staged } })
    if (diffDelay) await new Promise(resolve => setTimeout(resolve, diffDelay))
    const version = staged ? 'index' : 'worktree'
    return { version, binary: false, truncated: false, content: Array.from({ length: 180 }, (_, i) =>
      i === 73 ? `export const reviewed = '${version}:${path}'` : `// source line ${i + 1}`).join('\n') }
  },
  commitFileDiff: async (cwd, hash, path) => {
    operations.push({ action: 'commitFileDiff', cwd, value: { hash, path } })
    return { content: `diff --git a/${path} b/${path}\n@@ -1,1 +1,20 @@\n-old history\n+selected commit ${hash.slice(0, 7)}\n${'+historical change\n'.repeat(20)}`, truncated: false }
  },
  commitChanges: async () => {
    if (failDetail) throw new Error('Commit detail unavailable')
    return [{ path: 'src/components/GitPanel.tsx', status: 'M', additions: 42, deletions: 18 }, { path: 'src/stores/git.ts', status: 'M', additions: 14, deletions: 6 }]
  },
  push: async cwd => { operations.push({ action: 'push', cwd }) },
  pull: async cwd => { operations.push({ action: 'pull', cwd }) },
})
Object.assign(window, { gitWorkbenchFixture: {
  operations: () => operations,
  selectSsh: () => {
    files.set(sshCwd, [])
    const workspace = { ...useWorkspaceStore.getState().workspaces[0], id: 'ssh-fixture', path: sshCwd,
      runtime: { kind: 'ssh' as const, host: 'fixture', root: '/home/dev/project' } }
    useWorkspaceStore.setState({ activeWorkspaceId: workspace.id, workspaces: [workspace] })
  },
  externalSshEdit: (path: string) => {
    files.set(sshCwd, [{ path, status: '??', staged: false, additions: 1, deletions: 0 }])
    sshChangeVersion++
  },
  failCommit: (value: boolean) => { failCommit = value },
  failDetail: (value: boolean) => { failDetail = value },
  failDiff: (value: boolean) => { failDiff = value },
  diffDelay: (value: number) => { diffDelay = value },
  updateStats: async (path: string, additions: number | null, deletions: number | null) => {
    files.set('C:/palette', getFiles('C:/palette').map(file => file.path === path ? { ...file, additions, deletions } : file))
    await useGitStore.getState().fetchStatus('C:/palette')
  },
  selectWorkspace: (id: string) => (window as any).builtinExtensionFixture.selectProject(id),
} })
await useGitStore.getState().fetchStatus('C:/palette')
const root = createRoot(document.getElementById('root')!)
const width = Number(new URLSearchParams(location.search).get('panel')) || 360
function renderGit(open: boolean) {
  root.render(open ? <aside style={{ height: '100vh', width, marginLeft: 'auto', background: 'var(--shell-canvas)' }}><GitPanel /></aside> : null)
}
Object.assign((window as any).gitWorkbenchFixture, {
  renderGit,
  selectSession: (id: string) => useWorkspaceStore.setState({ activeTerminalId: id }),
  selectTurn: (paths: string[]) => {
    useWorkspaceStore.setState({ activeTerminalId: 'review', terminals: [{ id: 'review', cwd: 'C:/palette' } as any] })
    registerProjectSession({ id: 'review', cwd: 'C:/palette', turn: 't1', paths, canAttach: true })
  },
})
renderGit(true)
