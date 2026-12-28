// weave:workbench-conversation-fork
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { forkProblem, type ForkBase, type ForkCheckout, type ForkFile, type ForkGitReview, type ForkRevision } from '../../shared/conversation-fork'
import { withinRuntimePath } from '../../shared/runtime/path-identity'
import { controlledGit as git, inspectCheckout, sameLocation } from './controlled-worktree'
import { createWorktree, removeWorktree, slugifyWorktreeName, worktreeDirFor } from './worktrees'

/** A historical reply has no implicit file snapshot. Only offer a named local checkout and a pinned HEAD. */
export async function forkBase(cwd: string): Promise<ForkBase | undefined> {
  const source = await inspectCheckout(cwd, 'source').catch(() => undefined)
  if (!source || source.locked || source.operationInProgress) return
  return { head: source.head, branch: source.branch, dirty: source.dirty }
}

export async function createForkWorktree(cwd: string, expected: Pick<ForkBase, 'branch' | 'head'>, name: string) {
  const source = await inspectCheckout(cwd, 'source')
  if (source.head !== expected.head || source.branch !== expected.branch || source.locked || source.operationInProgress)
    throw forkProblem('checkoutChanged', 'The source checkout changed. Reopen the fork dialog.')
  const slug = slugifyWorktreeName(name).replace(/[./]+/g, '-').slice(0, 34)
  const branch = 'fork-' + slug + '-' + randomUUID().slice(0, 8)
  const targetPath = await worktreeDirFor(source.path, branch)
  const { worktree } = await createWorktree(source.path, { branch, name, startFrom: source.head }, undefined, { mode: 'isolated', targetPath })
  const child = await inspectCheckout(worktree.path)
  const checkout: ForkCheckout = {
    branch, base: source.head, target: source.path, targetBranch: source.branch, repository: source.repositoryIdentity,
    sourceIdentity: child.directoryIdentity, targetIdentity: source.directoryIdentity,
  }
  return {
    cwd: child.path, checkout,
    async rollback() {
      const [current, original] = await checkouts(child.path, checkout)
      if (current.head !== checkout.base || current.dirty || current.ignoredEntries.length || current.operationInProgress) return
      await removeWorktree(original.path, current.path, false, branch, { mode: 'worktree-only' })
      // Delete only the unused branch created by this request, conditional on its exact original commit.
      await git(original.path, ['update-ref', '-d', 'refs/heads/' + branch, checkout.base])
    },
  }
}

async function checkouts(cwd: string, link: ForkCheckout, expected?: ForkRevision) {
  const [source, target] = await Promise.all([inspectCheckout(cwd), inspectCheckout(link.target, 'source')])
  if (source.repositoryIdentity !== link.repository || target.repositoryIdentity !== link.repository ||
      source.directoryIdentity !== link.sourceIdentity || target.directoryIdentity !== link.targetIdentity ||
      source.branch !== link.branch || target.branch !== link.targetBranch || sameLocation(source.path, target.path))
    throw forkProblem('checkoutChanged', 'The checkout or target branch changed. Switch back to the original branches.')
  if (expected && (source.head !== expected.head || target.head !== expected.target))
    throw forkProblem('commitChanged', 'Commits changed since review. Refresh and review the latest changes.')
  return [source, target] as const
}

const paths = (output: string) => output.split('\0').filter(Boolean)
const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-renames', '--no-color']
function numstat(output: string, pending: boolean): ForkFile[] {
  return paths(output).map(entry => {
    const [added, removed, ...rest] = entry.split('\t')
    return { path: rest.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0,
      binary: added === '-', pending }
  })
}

/** git merge --no-overwrite-ignore alone does not cover all merge strategies.
 * Protect ignored files and directories, including file <-> directory replacements. */
function protectedFiles(ignored: readonly string[], incoming: string[]) {
  if (!ignored.length || !incoming.length) return []
  const key = (path: string) => path.replace(/\/$/, '').normalize('NFC').toLowerCase()
  const names = new Set(ignored.map(key))
  const parents = new Set<string>()
  for (const path of names) {
    for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) parents.add(path.slice(0, i))
  }
  return incoming.filter(file => {
    const name = key(file)
    if (names.has(name) || parents.has(name)) return true
    for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) {
      if (names.has(name.slice(0, i))) return true
    }
    return false
  })
}

// Never abort a merge started in another application or by an unrelated fork.
const conflicts = new Map<string, { revision: ForkRevision; identity: string }>()
const merging = new Set<string>()
async function mergeIdentity(dir: string, revision: ForkRevision) {
  const path = join(dir, 'MERGE_HEAD')
  const info = await lstat(path, { bigint: true }).catch(() => undefined)
  if (!info?.isFile() || (await readFile(path, 'utf8').catch(() => '')).trim() !== revision.head) return
  return [info.dev, info.ino, info.birthtimeNs, info.mtimeNs].join('/')
}

async function ownMerge(dir: string, link: ForkCheckout, revision: ForkRevision) {
  const known = conflicts.get(link.targetIdentity)
  if (!known || known.revision.target !== revision.target || known.revision.head !== revision.head) return false
  return known.identity === await mergeIdentity(dir, revision)
}

export async function reviewForkGit(cwd: string, link: ForkCheckout, expected?: ForkRevision): Promise<ForkGitReview> {
  const [source, target] = await checkouts(cwd, link, expected)
  const base = (await git(source.path, ['merge-base', target.head, source.head])).trim()
  const revision = { head: source.head, target: target.head }
  const [committed, pending, untracked, canAbort] = await Promise.all([
    git(source.path, ['diff', ...diffFlags, '--numstat', '-z', base, source.head, '--']),
    source.dirty ? git(source.path, ['diff', ...diffFlags, '--numstat', '-z', source.head, '--']) : '',
    source.dirty ? git(source.path, ['ls-files', '-z', '--others', '--exclude-standard']) : '',
    ownMerge(target.gitDir, link, revision),
  ])
  const incoming = numstat(committed, false)
  return {
    protectedFiles: protectedFiles(target.ignoredEntries, incoming.map(file => file.path)),
    ...revision, base, merged: base === source.head, dirty: source.dirty, targetDirty: target.dirty,
    blocked: source.locked || target.locked || source.operationInProgress || target.operationInProgress,
    files: [
      ...incoming, ...numstat(pending, true),
      ...paths(untracked).map(path => ({ path, added: 0, removed: 0, pending: true, untracked: true })),
    ],
    canAbort,
    conflicts: canAbort ? paths(await git(target.path, ['diff', '--name-only', '-z', '--diff-filter=U'])) : [],
  }
}

// File size alone is not enough. A small all-newline file can otherwise
// produce hundreds of thousands of individually highlighted renderer rows.
function boundedPreview(text: string) {
  if (text.length > 512_000 || text.split('\n', 10_001).length > 10_000)
    throw forkProblem('largeDiff', 'Diff too large. Open the file in the editor to inspect it.')
  return text
}

export async function readForkDiff(cwd: string, link: ForkCheckout, revision: ForkRevision, path: string, pending: boolean) {
  const review = await reviewForkGit(cwd, link, revision)
  const file = review.files.find(row => row.path === path && Boolean(row.pending) === pending)
  if (!file) throw forkProblem('fileChanged', 'This file is no longer part of the review.')
  const limit = 512_000
  if (file.untracked) {
    const local = join(cwd, path)
    const info = await lstat(local)
    if (!info.isFile() || info.size > limit || !withinRuntimePath(await realpath(local), await realpath(cwd)))
      throw forkProblem('largeDiff', 'Open this file in the editor to inspect it.')
    const file = await open(local, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      const locked = await file.stat()
      if (!locked.isFile() || locked.dev !== info.dev || locked.ino !== info.ino || locked.size > limit)
        throw forkProblem('fileChanged', 'This file changed during review.')
      const data = Buffer.alloc(locked.size)
      const { bytesRead } = await file.read(data, 0, locked.size, 0)
      if (bytesRead !== locked.size) throw forkProblem('fileChanged', 'This file changed during review.')
      if (data.includes(0)) throw forkProblem('binary', 'Binary file')
      return boundedPreview(data.toString('utf8')).replace(/\n$/, '').split('\n').map(line => '+' + line).join('\n')
    } finally { await file.close() }
  }
  const range = pending ? [review.head] : [review.base, review.head]
  const patch = await git(cwd, ['--literal-pathspecs', 'diff', ...diffFlags, ...range, '--', path])
  return boundedPreview(patch)
}

export async function mergeFork(cwd: string, link: ForkCheckout, revision: ForkRevision, abort: boolean,
  verifyOwner?: () => void) {
  const key = link.targetIdentity
  if (merging.has(key)) throw forkProblem('blocked', 'Another merge is in progress.')
  merging.add(key)
  try {
    const [source, target] = await checkouts(cwd, link, revision)
    if (abort) {
      if (!await ownMerge(target.gitDir, link, revision)) throw new Error('No matching merge to abort.')
      verifyOwner?.()
      await git(target.path, ['merge', '--abort'])
      conflicts.delete(key)
    } else {
      if (source.locked || target.locked || source.operationInProgress || target.operationInProgress || source.dirty || target.dirty)
        throw forkProblem('blocked', 'Commit outstanding changes and finish pending Git operations before merging.')
      if (target.ignoredEntries.length) {
        const incoming = await git(source.path, ['diff', ...diffFlags, '--name-only', '-z', target.head + '...' + source.head, '--'])
        const overlap = protectedFiles(target.ignoredEntries, paths(incoming))
        if (overlap.length) throw forkProblem('overlap', 'Merge would overwrite an ignored local file. Refresh the review.')
      }
      verifyOwner?.()
      try {
        // Keep ignored local state (e.g. .env) even if a reviewed commit
        // begins tracking the same path. Never autostash or push user changes.
        await git(target.path, ['merge', '--no-ff', '--no-edit', '--no-overwrite-ignore', '--no-autostash',
          revision.head, '-m', 'Merge ' + source.branch])
        conflicts.delete(key)
      } catch (error) {
        const identity = await mergeIdentity(target.gitDir, revision)
        if (!identity) { conflicts.delete(key); throw error }
        conflicts.set(key, { revision, identity })
      }
    }
    return await reviewForkGit(cwd, link)
  } finally { merging.delete(key) }
}
