import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  abortMerge,
  avatarUrlFor,
  createWorktree,
  deleteBranch,
  diffBranchToBase,
  fetchRepoAvatar,
  gitCommonDir,
  isAvatarFresh,
  isWorktreeDirty,
  listWorktrees,
  mergeBranchToBase,
  normalizeFsPath,
  parseGitRemote,
  parseWorktreeList,
  removeWorktree,
  samePath,
  slugifyWorktreeName,
  worktreeDirFor,
  worktreeBranch,
  worktreeListSignature,
} from '../../src/main/git/worktrees'
import { WorktreeMetaStore } from '../../src/main/git/worktree-meta'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

describe('parseGitRemote', () => {
  it.each([
    ['https://github.com/TreeX-X/JanusX.git', { host: 'github.com', owner: 'TreeX-X', repo: 'JanusX' }],
    ['https://github.com/TreeX-X/JanusX', { host: 'github.com', owner: 'TreeX-X', repo: 'JanusX' }],
    ['git@github.com:TreeX-X/JanusX.git', { host: 'github.com', owner: 'TreeX-X', repo: 'JanusX' }],
    ['ssh://git@github.com/TreeX-X/JanusX.git', { host: 'github.com', owner: 'TreeX-X', repo: 'JanusX' }],
    ['https://gitlab.example.com/team/app.git', { host: 'gitlab.example.com', owner: 'team', repo: 'app' }],
    ['git@gitlab.example.com:team/app.git', { host: 'gitlab.example.com', owner: 'team', repo: 'app' }],
    ['https://git.company.com:8443/team/app.git', { host: 'git.company.com', owner: 'team', repo: 'app' }],
    ['https://gitlab.example.com/group/sub/app.git', { host: 'gitlab.example.com', owner: 'group/sub', repo: 'app' }],
    ['git@gitlab.example.com:group/sub/app.git', { host: 'gitlab.example.com', owner: 'group/sub', repo: 'app' }],
  ])('parses %s', (url, expected) => {
    expect(parseGitRemote(url)).toEqual(expected)
  })

  it.each([[''], ['not-a-url'], ['/local/path.git'], ['https://github.com/only-owner']])(
    'rejects %s',
    (url) => {
      expect(parseGitRemote(url)).toBeNull()
    },
  )
})

describe('samePath', () => {
  it('unifies git and native spellings so main never duplicates', () => {
    const native = join(tmpdir(), 'Tree', 'Desktop', 'git', 'JanusX')
    const git = native.split(sep).join('/')
    expect(samePath(git, native)).toBe(true)
    expect(samePath(native, join(native, '..', 'Other'))).toBe(false)
    expect(normalizeFsPath(git + '/../JanusX')).toBe(normalizeFsPath(native))
  })
})

describe.skipIf(!gitAvailable())('listWorktrees against real git', () => {
  it('lists a lone checkout exactly once', async () => {
    const repo = await initRepo()
    const worktrees = await listWorktrees('ws-1', repo)
    expect(worktrees).toHaveLength(1)
    expect(worktrees[0]).toMatchObject({ isMain: true, path: repo })
  })

  it('normalizes linked paths to native separators', async () => {
    const repo = await initRepo()
    const created = await createWorktree(repo, { name: 'fix', branch: 'fix-1', startFrom: 'HEAD' })
    roots.push(created.worktree.path)
    const worktrees = await listWorktrees('ws-1', repo)
    expect(worktrees).toHaveLength(2)
    expect(worktrees[1].path).toBe(created.worktree.path)
    expect(worktrees[1].path).not.toContain(sep === '/' ? '\\' : '/')
    await removeWorktree(repo, created.worktree.path)
  })

  it('detects plain git worktree add/remove as external entries', async () => {
    const repo = await initRepo()
    const before = await listWorktrees('ws-1', repo)
    expect(before).toHaveLength(1)

    // Bypass JanusX creation: no metadata, so the row must read as external.
    const externalPath = join(tmpdir(), `wt-external-${Date.now()}`)
    roots.push(externalPath)
    await execFileAsync('git', ['worktree', 'add', '-b', 'external-1', externalPath, 'HEAD'], { cwd: repo })
    const added = await listWorktrees('ws-1', repo)
    expect(added).toHaveLength(2)
    expect(added[1]).toMatchObject({ branch: 'external-1', isMain: false, external: true })
    expect(worktreeListSignature(added)).not.toBe(worktreeListSignature(before))

    await execFileAsync('git', ['worktree', 'remove', '--force', externalPath], { cwd: repo })
    const removed = await listWorktrees('ws-1', repo)
    expect(removed).toHaveLength(1)
    expect(worktreeListSignature(removed)).toBe(worktreeListSignature(before))
  })

  it('resolves the common dir from the main checkout', async () => {
    const repo = await initRepo()
    const commonDir = await gitCommonDir(repo)
    expect(commonDir).not.toBeNull()
    expect(commonDir!.replace(/\\/g, '/').endsWith('/.git')).toBe(true)
  })
})

describe('parseWorktreeList', () => {  it('parses main plus linked entries with flags', () => {
    const output = [
      'worktree /repo',
      'branch refs/heads/main',
      '',
      'worktree /repo-a',
      'branch refs/heads/feature-a',
      '',
      'worktree /repo-b',
      'detached',
      '',
      'worktree /repo-c',
      'branch refs/heads/feature-c',
      'locked',
      '',
      'worktree /repo-d',
      'bare',
      '',
    ].join('\n')
    const entries = parseWorktreeList(output)
    expect(entries).toHaveLength(5)
    expect(entries[0]).toMatchObject({ path: '/repo', branch: 'main' })
    expect(entries[1]).toMatchObject({ path: '/repo-a', branch: 'feature-a' })
    expect(entries[2]).toMatchObject({ path: '/repo-b', detached: true })
    expect(entries[3]).toMatchObject({ path: '/repo-c', locked: true })
    expect(entries[4]).toMatchObject({ path: '/repo-d', bare: true })
  })

  it('returns empty for empty output', () => {
    expect(parseWorktreeList('')).toEqual([])
  })
})

describe('avatarUrlFor', () => {
  it('builds the login-free owner URL for github.com only', () => {
    expect(avatarUrlFor('github.com', 'octocat')).toBe('https://github.com/octocat.png')
    expect(avatarUrlFor('GITHUB.COM', 'octocat')).toBe('https://github.com/octocat.png')
    expect(avatarUrlFor('gitlab.example.com', 'team')).toBeNull()
    expect(avatarUrlFor('github.com', '')).toBeNull()
  })
})

describe('fetchRepoAvatar', () => {
  it('returns null without fetching where unsupported', async () => {
    const fetchImpl = vi.fn()
    expect(await fetchRepoAvatar('/tmp', 'gitlab.example.com', 'team', fetchImpl)).toEqual({
      dataUrl: null,
      cached: false,
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('caches downloads and serves them offline', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-avatars-'))
    roots.push(dir)
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    })
    const first = await fetchRepoAvatar(dir, 'github.com', 'octocat', fetchImpl)
    expect(first.cached).toBe(false)
    expect(first.dataUrl?.startsWith('data:image/png;base64,')).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    const failingFetch = vi.fn().mockRejectedValue(new Error('offline'))
    const second = await fetchRepoAvatar(dir, 'github.com', 'octocat', failingFetch)
    expect(second).toEqual({ dataUrl: first.dataUrl, cached: true })
  })

  it('rejects oversized payloads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'repo-avatars-'))
    roots.push(dir)
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(1024 * 1024),
    })
    expect(await fetchRepoAvatar(dir, 'github.com', 'octocat', fetchImpl)).toEqual({
      dataUrl: null,
      cached: false,
    })
  })
})

describe('worktree meta store', () => {
  it('round-trips per-path metadata without electron', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wt-meta-'))
    roots.push(dir)
    const store = new WorktreeMetaStore(dir)
    expect(await store.get('/wt/a')).toBeNull()
    await store.set('/wt/a', { startFrom: 'origin/main', branch: 'a', createdAt: 't' })
    expect(await store.get('/wt/a')).toMatchObject({ startFrom: 'origin/main', branch: 'a' })
    const reloaded = new WorktreeMetaStore(dir)
    expect(await reloaded.get('/wt/a')).toMatchObject({ branch: 'a' })
    await reloaded.remove('/wt/a')
    expect(await reloaded.get('/wt/a')).toBeNull()
  })
})

describe('isAvatarFresh', () => {
  it('expires after seven days', () => {
    const now = Date.now()
    expect(isAvatarFresh(now - 1000, now)).toBe(true)
    expect(isAvatarFresh(now - 8 * 24 * 60 * 60 * 1000, now)).toBe(false)
  })
})

describe('slugifyWorktreeName', () => {
  it.each([
    ['登录重试', 'worktree'],
    ['Auth Retry', 'auth-retry'],
    ['  Feature_X  ', 'feature-x'],
    ['a/b', 'a/b'],
    ['---', 'worktree'],
    ['', 'worktree'],
  ])('slugifies %s', (name, expected) => {
    expect(slugifyWorktreeName(name)).toBe(expected)
  })
})

const execFileAsync = promisify(execFile)

function gitAvailable(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

async function initRepo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'wt-repo-'))
  roots.push(dir)
  const git = (args: string[]) =>
    execFileAsync('git', ['-c', 'user.email=test@local', '-c', 'user.name=test', ...args], { cwd: dir })
  await git(['init', '-b', 'main'])
  // Hermetic identity: src-driven operations (e.g. merge commits) must not
  // depend on ambient global git config — CI runners have none, which used
  // to fail merges with "Committer identity unknown" and report no conflicts.
  await git(['config', 'user.email', 'test@local'])
  await git(['config', 'user.name', 'test'])
  const { writeFile, mkdir } = await import('node:fs/promises')
  // Ignore both the dependency directory and the symlink created in POSIX worktrees.
  await writeFile(join(dir, '.gitignore'), 'node_modules\n.env\n.env.local\n')
  await writeFile(join(dir, 'README.md'), '# repo\n')
  await mkdir(join(dir, 'node_modules'))
  await writeFile(join(dir, 'node_modules', 'pkg.json'), '{}')
  await writeFile(join(dir, '.env'), 'SECRET=1\n')
  await git(['add', '-A'])
  await git(['commit', '-m', 'init'])
  return dir
}

describe.skipIf(!gitAvailable())('worktree create/remove against real git', () => {
  it('creates on a new branch with shared deps, then removes disk and branch', async () => {
    const repo = await initRepo()
    const created = await createWorktree(repo, { name: 'Auth Retry', startFrom: 'HEAD' })
    roots.push(created.worktree.path)
    expect(created.worktree.branch).toBe('auth-retry')
    expect(created.shared).toEqual(['node_modules'])
    expect(created.copied).toEqual(['.env'])

    // Unmerged branch survives disk removal for review.
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(created.worktree.path, 'work.txt'), 'x')
    const git = (args: string[]) =>
      execFileAsync('git', ['-c', 'user.email=test@local', '-c', 'user.name=test', ...args], {
        cwd: created.worktree.path,
      })
    await git(['add', '-A'])
    await git(['commit', '-m', 'work'])
    const removed = await removeWorktree(repo, created.worktree.path)
    expect(removed.branchKept).toBe('auth-retry')
    expect(removed.branchDeleted).toBe(false)

    await deleteBranch(repo, 'auth-retry', true)
    const branches = await execFileAsync('git', ['branch', '--list', 'auth-retry'], { cwd: repo })
    expect(branches.stdout.trim()).toBe('')
  })

  it('deletes merged branches with the disk', async () => {
    const repo = await initRepo()
    const created = await createWorktree(repo, { name: 'fix', branch: 'fix-1', startFrom: 'HEAD' })
    roots.push(created.worktree.path)
    await execFileAsync('git', ['merge', '--no-ff', 'fix-1', '-m', 'merge'], { cwd: repo })
    const removed = await removeWorktree(repo, created.worktree.path)
    expect(removed).toMatchObject({ branch: 'fix-1', branchDeleted: true })
  })

  it('refuses the main checkout and reports dirtiness', async () => {
    const repo = await initRepo()
    await expect(removeWorktree(repo, repo)).rejects.toThrow('主盘')
    expect(await isWorktreeDirty(repo)).toBe(false)
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(repo, 'dirty.txt'), 'x')
    expect(await isWorktreeDirty(repo)).toBe(true)
    expect(await worktreeBranch(repo)).toBe('main')
  })

  it('dedupes worktree directories on collision', async () => {
    const repo = await initRepo()
    const first = await worktreeDirFor(repo, 'fix')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(first, { recursive: true })
    const second = await worktreeDirFor(repo, 'fix')
    expect(second).not.toBe(first)
    expect(second.endsWith('-2')).toBe(true)
  })

  async function commitFile(dir: string, name: string, content: string, message: string) {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(join(dir, name), content)
    await execFileAsync('git', ['-c', 'user.email=test@local', '-c', 'user.name=test', 'add', '-A'], { cwd: dir })
    await execFileAsync('git', ['-c', 'user.email=test@local', '-c', 'user.name=test', 'commit', '-m', message], {
      cwd: dir,
    })
  }

  it('diffs a branch against its base with line counts', async () => {
    const repo = await initRepo()
    await commitFile(repo, 'a.txt', 'one\ntwo\n', 'base file')
    await execFileAsync('git', ['checkout', '-b', 'feat'], { cwd: repo })
    await commitFile(repo, 'a.txt', 'one\nTWO\nthree\n', 'change')
    await execFileAsync('git', ['checkout', 'main'], { cwd: repo })
    const diff = await diffBranchToBase(repo, 'main', 'feat')
    expect(diff).toMatchObject({ base: 'main', branch: 'feat', additions: 2, deletions: 1 })
    expect(diff.files).toHaveLength(1)
    expect(diff.files[0]).toMatchObject({ path: 'a.txt', additions: 2, deletions: 1 })
  })

  it('merges cleanly and reports up-to-date reruns', async () => {
    const repo = await initRepo()
    await commitFile(repo, 'a.txt', 'v1\n', 'base')
    await execFileAsync('git', ['checkout', '-b', 'feat'], { cwd: repo })
    await commitFile(repo, 'a.txt', 'v2\n', 'change')
    await execFileAsync('git', ['checkout', 'main'], { cwd: repo })
    const first = await mergeBranchToBase(repo, 'feat')
    expect(first).toMatchObject({ merged: true, conflicts: [] })
    const second = await mergeBranchToBase(repo, 'feat')
    expect(second.upToDate).toBe(true)
  })

  it('returns conflicts instead of merging silently', async () => {
    const repo = await initRepo()
    await commitFile(repo, 'a.txt', 'base\n', 'base')
    await execFileAsync('git', ['checkout', '-b', 'feat'], { cwd: repo })
    await commitFile(repo, 'a.txt', 'feat-side\n', 'feat change')
    await execFileAsync('git', ['checkout', 'main'], { cwd: repo })
    await commitFile(repo, 'a.txt', 'main-side\n', 'main change')
    const result = await mergeBranchToBase(repo, 'feat')
    expect(result.merged).toBe(false)
    expect(result.conflicts).toEqual(['a.txt'])
    await abortMerge(repo)
    const { readFile } = await import('node:fs/promises')
    const restored = await readFile(join(repo, 'a.txt'), 'utf8')
    expect(restored.replace(/\r\n/g, '\n')).toBe('main-side\n')
  })

  it('refuses dirty main checkouts and self merges', async () => {
    const repo = await initRepo()
    await execFileAsync('git', ['checkout', '-b', 'feat'], { cwd: repo })
    await execFileAsync('git', ['checkout', 'main'], { cwd: repo })
    const { writeFile, rm } = await import('node:fs/promises')
    await writeFile(join(repo, 'dirty.txt'), 'x')
    await expect(mergeBranchToBase(repo, 'feat')).rejects.toThrow('未提交改动')
    // Self-merge guard fires before the dirty check by construction.
    await rm(join(repo, 'dirty.txt'), { force: true })
    await expect(mergeBranchToBase(repo, 'main')).rejects.toThrow('自己')
  })
})

// weave:workbench-conversation-fork
describe.skipIf(!gitAvailable())('conversation fork delivery', () => {
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  async function setup() {
    const api = await import('../../src/main/git/fork-review')
    const repo = await initRepo()
    const base = await api.forkBase(repo)
    expect(base?.branch).toBe('main')
    const tree = await api.createForkWorktree(repo, base!, '审查改动')
    roots.push(tree.cwd)
    const review = () => api.reviewForkGit(tree.cwd, tree.checkout)
    const merge = (revision: { target: string; head: string }, abort = false) =>
      api.mergeFork(tree.cwd, tree.checkout, revision, abort)
    return { api, repo, tree, review, merge, ...await import('node:fs/promises') }
  }

  it('keeps shared data out of the copy and reviews pending and committed changes against the pinned target', async () => {
    const { api, repo, tree, review, merge, writeFile, readFile, stat } = await setup()
    expect(await stat(join(tree.cwd, '.env')).catch(() => null)).toBeNull()
    expect(await stat(join(tree.cwd, 'node_modules')).catch(() => null)).toBeNull()
    const before = await review()
    expect(before.merged).toBe(true)
    await writeFile(join(tree.cwd, 'README.md'), '# child\n')
    await writeFile(join(tree.cwd, 'new file.txt'), 'details\n')
    const pending = await review()
    expect(pending.files).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: 'README.md', pending: true, added: 1, removed: 1 }),
      expect.objectContaining({ path: 'new file.txt', untracked: true }),
    ]))
    await expect(api.readForkDiff(tree.cwd, tree.checkout, pending, 'new file.txt', true)).resolves.toContain('+details')
    await expect(api.readForkDiff(tree.cwd, tree.checkout, pending, '../.env', true)).rejects.toThrow()
    await expect(merge(pending)).rejects.toThrow(/Commit/)
    git(tree.cwd, 'add', '-A')
    git(tree.cwd, 'commit', '-m', 'child')
    const result = await review()
    await expect(merge(before)).rejects.toThrow(/changed/)
    await expect(api.readForkDiff(tree.cwd, tree.checkout, pending, 'README.md', true)).rejects.toThrow(/changed/)
    expect(result.files.every(file => !file.pending)).toBe(true)
    await expect(api.readForkDiff(tree.cwd, tree.checkout, result, 'README.md', false)).resolves.toContain('+# child')
    await writeFile(join(repo, 'uncommitted.txt'), 'do not disturb')
    await expect(merge(result)).rejects.toThrow()
    git(repo, 'add', 'uncommitted.txt')
    git(repo, 'commit', '-m', 'parent')
    await expect(merge(result)).rejects.toThrow(/changed/)
    const merged = await merge(await review())
    expect(merged).toMatchObject({ merged: true, files: [], canAbort: false })
    expect(await readFile(join(repo, 'README.md'), 'utf8')).toBe('# child\n')
    expect(await readFile(join(repo, 'uncommitted.txt'), 'utf8')).toBe('do not disturb')
    expect(git(repo, 'branch', '--show-current')).toBe('main')
    expect(git(tree.cwd, 'branch', '--show-current')).toBe(tree.checkout.branch)
  }, 30_000)

  it('bounds unusually dense previews and checks conversation ownership immediately before a merge', async () => {
    const { api, repo, tree, review, writeFile } = await setup()
    await writeFile(join(tree.cwd, 'tiny-lines.txt'), '\n'.repeat(15_000))
    await expect(api.readForkDiff(tree.cwd, tree.checkout, await review(), 'tiny-lines.txt', true)).rejects.toThrow(/too large/)
    git(tree.cwd, 'add', 'tiny-lines.txt')
    git(tree.cwd, 'commit', '-m', 'tiny lines')
    const pinned = await review()
    await expect(api.readForkDiff(tree.cwd, tree.checkout, pinned, 'tiny-lines.txt', false)).rejects.toThrow(/too large/)
    await expect(api.mergeFork(tree.cwd, tree.checkout, pinned, false, () => { throw new Error('busy conversation') }))
      .rejects.toThrow(/busy conversation/)
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(pinned.target)
    expect((await review()).merged).toBe(false)
  }, 30_000)

  it('allows aborting only the matching merge conflict and leaves both original tips intact', async () => {
    const { repo, tree, merge, review, writeFile, readFile } = await setup()
    for (const [cwd, text] of [[repo, 'parent'], [tree.cwd, 'child']]) {
      await writeFile(join(cwd, 'README.md'), text)
      git(cwd, 'commit', '-am', text)
    }
    const pinned = await review()
    await expect(merge(pinned, true)).rejects.toThrow(/matching/)
    const conflicted = await merge(pinned)
    expect(conflicted).toMatchObject({ canAbort: true, conflicts: ['README.md'] })
    const restored = await merge(pinned, true)
    expect(restored).toMatchObject({ head: pinned.head, target: pinned.target, canAbort: false, targetDirty: false })
    expect(await readFile(join(repo, 'README.md'), 'utf8')).toBe('parent')
    expect(await readFile(join(tree.cwd, 'README.md'), 'utf8')).toBe('child')
    expect(() => git(repo, 'merge', '--no-ff', pinned.head)).toThrow()
    expect((await review()).canAbort).toBe(false)
    await expect(merge(pinned, true)).rejects.toThrow(/matching/)
    git(repo, 'merge', '--abort')
  }, 30_000)

  it('keeps ignored local files even when the fork starts tracking the same path', async () => {
    const { repo, tree, merge, review, writeFile, readFile } = await setup()
    await writeFile(join(tree.cwd, '.env'), 'tracked sample')
    git(tree.cwd, 'add', '-f', '.env')
    git(tree.cwd, 'commit', '-m', 'track env')
    const pinned = await review()
    expect(pinned.protectedFiles).toEqual(['.env'])
    await expect(merge(pinned)).rejects.toThrow(/ignored/)
    expect(await readFile(join(repo, '.env'), 'utf8')).toBe('SECRET=1\n')
    expect((await review()).canAbort).toBe(false)
  }, 30_000)

  it('rejects retargeting and rolls back only an untouched checkout created by this attempt', async () => {
    const { api, repo, tree, review, writeFile, stat } = await setup()
    const base = await api.forkBase(repo)
    git(repo, 'checkout', '-qb', 'another')
    await expect(review()).rejects.toThrow(/changed/)
    await expect(api.createForkWorktree(repo, base!, 'old')).rejects.toThrow(/changed/)
    git(repo, 'checkout', '-q', 'main')
    await tree.rollback()
    expect(await stat(tree.cwd).catch(() => null)).toBeNull()
    expect(git(repo, 'branch', '--list', tree.checkout.branch)).toBe('')
    const second = await api.createForkWorktree(repo, base!, 'second')
    roots.push(second.cwd)
    await writeFile(join(second.cwd, 'untouched'), 'saved')
    await second.rollback()
    expect((await stat(join(second.cwd, 'untouched'))).isFile()).toBe(true)
  }, 30_000)
})
