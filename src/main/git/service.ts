import { runChecked, spawnProcess as spawn, stopOwnedProcess } from '../platform/process-host'
import { constants } from 'node:fs'
import { lstat, open, readFile, readlink, rm } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep, posix } from 'node:path'
import { createHash } from 'node:crypto'
import type { GitChangeSource, GitFileChange, GitStatus, GitHistoryQuery, GitHistoryPage, GitRef, RemoteGitVersions } from '../../shared/ipc/git'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import { resolveRuntimeResource, runtimeRequest } from '../workspace/runtime'
import { runWorkspaceProcess } from '../workspace/runtime-process'
import remoteVersionsScript from './remote-versions.py?raw'

const LOCAL_GIT_TIMEOUT_MS = 10000
const REMOTE_GIT_TIMEOUT_MS = 120000
const DEFAULT_GIT_OUTPUT_BYTES = 1024 * 1024
const CONFLICT_STATUS_PAIRS = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])
const NOT_A_REPOSITORY_PATTERN = /not a git repository/i

/** 工作区不是 Git 仓库时的占位状态：用结构化返回代替抛错，避免 IPC 把原始 fatal 文本透给渲染进程。 */
const NOT_A_REPOSITORY_STATUS: GitStatus = {
  isRepo: false,
  branch: { name: '', upstream: null, ahead: 0, behind: 0 },
  changes: [],
  clean: true,
}

function isNotARepositoryError(err: unknown): boolean {
  return err instanceof Error && NOT_A_REPOSITORY_PATTERN.test(err.message)
}

async function runGit(
  cwd: string,
  args: string[],
  timeout: number,
  maxBuffer = DEFAULT_GIT_OUTPUT_BYTES,
  signal?: AbortSignal,
): Promise<string> {
  try {
    if (parseRuntimeResource(cwd)) {
      const result = await runWorkspaceProcess(cwd, ['git', ...args], { timeout, maxBytes: maxBuffer, signal })
      if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `Git exited with code ${result.exitCode}`)
      return result.stdout
    }
    const { stdout } = await runChecked('git', args, { cwd, timeoutMs: timeout, maxOutputBytes: maxBuffer, signal, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
    return stdout
  } catch (err: any) {
    const detail: string = err.stderr?.trim() || err.message
    // 非仓库目录的 fatal 文案统一成稳定短句，渲染层不再暴露 git 原始输出。
    if (NOT_A_REPOSITORY_PATTERN.test(detail)) throw new Error('This folder is not a Git repository yet')
    throw new Error(detail)
  }
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await runGit(cwd, args, LOCAL_GIT_TIMEOUT_MS)).trim()
}

async function rawGit(cwd: string, ...args: string[]): Promise<string> {
  return runGit(cwd, args, LOCAL_GIT_TIMEOUT_MS)
}

async function remoteGit(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
  return (await runGit(cwd, args, REMOTE_GIT_TIMEOUT_MS, DEFAULT_GIT_OUTPUT_BYTES, signal)).trim()
}

export async function getRemoteGitVersions(cwd: string): Promise<RemoteGitVersions> {
  const result = await runWorkspaceProcess(cwd, ['python3', '-c', remoteVersionsScript], {
    timeout: LOCAL_GIT_TIMEOUT_MS, maxBytes: 1024,
  })
  if (result.exitCode !== 0) {
    if (NOT_A_REPOSITORY_PATTERN.test(result.stderr)) return { changes: 'no-repo', history: 'no-repo' }
    throw new Error(result.stderr.trim() || 'Unable to check remote Git state')
  }
  return JSON.parse(result.stdout)
}

type StatusProbes = [string, string, string, string]

export async function getStatus(cwd: string): Promise<GitStatus> {
  const probes: [Promise<string>, Promise<string>, Promise<string>, Promise<string>] = [
    git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD').catch(() => git(cwd, 'symbolic-ref', '--short', 'HEAD')),
    git(cwd, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => ''),
    git(cwd, 'rev-list', '--left-right', '--count', 'HEAD...@{upstream}').catch(() => '0\t0'),
    rawGit(cwd, 'status', '--porcelain=v1', '-z', '--untracked-files=all'),
  ]

  // 等全部探针退出再判断：Promise.all 提前 reject 会留下仍在运行的 git 子进程（Windows 下会锁住目录）。
  const settled = await Promise.allSettled(probes)
  const rejected = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected')
  if (rejected) {
    // 工作区没有 Git 仓库：返回占位状态，而不是把 fatal 文本抛成 IPC 错误。
    if (isNotARepositoryError(rejected.reason)) return NOT_A_REPOSITORY_STATUS
    throw rejected.reason
  }

  const [branchLine, upstreamLine, aheadBehind, rawStatus] = settled.map(
    (result) => (result as PromiseFulfilledResult<StatusProbes[number]>).value,
  ) as StatusProbes
  const [ahead, behind] = aheadBehind.split('\t').map(Number)
  const changes = parsePorcelainStatus(rawStatus)
  const [stagedStats, workingStats] = await Promise.all([
    rawGit(cwd, 'diff', '--cached', '--numstat', '-z', '--').then(parseNumstat).catch(() => new Map<string, LineStats>()),
    rawGit(cwd, 'diff', '--numstat', '-z', '--').then(parseNumstat).catch(() => new Map<string, LineStats>()),
  ])

  for (let offset = 0; offset < changes.length; offset += 32) {
    await Promise.all(changes.slice(offset, offset + 32).map(async (change) => {
      const stats = (change.staged ? stagedStats : workingStats).get(change.path)
        ?? (change.status === '??' ? await getUntrackedLineStats(cwd, change.path) : null)
      change.additions = stats?.additions ?? null
      change.deletions = stats?.deletions ?? null
    }))
  }

  return {
    isRepo: true,
    branch: {
      name: branchLine,
      upstream: upstreamLine || null,
      ahead,
      behind,
    },
    changes,
    clean: changes.length === 0,
  }
}

function parsePorcelainStatus(raw: string): GitFileChange[] {
  const records = raw.split('\0')
  const changes: GitFileChange[] = []

  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    if (!record) continue

    const indexStatus = record[0]
    const worktreeStatus = record[1]
    const path = record.slice(3)
    if (indexStatus === 'R' || indexStatus === 'C') index++

    if (CONFLICT_STATUS_PAIRS.has(`${indexStatus}${worktreeStatus}`)) {
      changes.push(createFileChange(path, 'UU', indexStatus !== ' '))
      continue
    }
    if (indexStatus !== ' ' && indexStatus !== '?') {
      changes.push(createFileChange(path, mapStatus(indexStatus), true))
    }
    if (worktreeStatus !== ' ' && worktreeStatus !== '?') {
      changes.push(createFileChange(path, mapStatus(worktreeStatus), false))
    }
    if (indexStatus === '?' && worktreeStatus === '?') {
      changes.push(createFileChange(path, '??', false))
    }
  }

  return changes
}

function createFileChange(
  path: string,
  status: GitFileChange['status'],
  staged: boolean,
): GitFileChange {
  return { path, status, staged, additions: null, deletions: null }
}

function mapStatus(code: string): GitFileChange['status'] {
  switch (code) {
    case 'M': return 'M'
    case 'A': return 'A'
    case 'D': return 'D'
    case 'R': return 'R'
    case 'C': return 'R'
    case 'U': return 'UU'
    default: return 'M'
  }
}

interface LineStats {
  additions: number | null
  deletions: number | null
}

function parseNumstat(raw: string): Map<string, LineStats> {
  const stats = new Map<string, LineStats>()
  let cursor = 0

  while (cursor < raw.length) {
    const recordEnd = raw.indexOf('\0', cursor)
    if (recordEnd < 0) break

    const record = raw.slice(cursor, recordEnd)
    cursor = recordEnd + 1
    const firstTab = record.indexOf('\t')
    const secondTab = record.indexOf('\t', firstTab + 1)
    if (firstTab < 0 || secondTab < 0) continue

    const additions = parseLineCount(record.slice(0, firstTab))
    const deletions = parseLineCount(record.slice(firstTab + 1, secondTab))
    let path = record.slice(secondTab + 1)

    if (!path) {
      const previousPathEnd = raw.indexOf('\0', cursor)
      if (previousPathEnd < 0) break
      cursor = previousPathEnd + 1
      const nextPathEnd = raw.indexOf('\0', cursor)
      if (nextPathEnd < 0) break
      path = raw.slice(cursor, nextPathEnd)
      cursor = nextPathEnd + 1
    }

    stats.set(path, { additions, deletions })
  }

  return stats
}

function parseLineCount(value: string): number | null {
  return value === '-' ? null : Number(value)
}

async function getUntrackedLineStats(cwd: string, path: string): Promise<LineStats | null> {
  try {
    const resource = await resolveRuntimeResource(cwd)
    let content: Buffer
    if (resource) {
      const file = await runtimeRequest<{ base64: string }>(resource.runtime, 'fs.binary', { root: resource.root, path: posix.join(resource.relative, path) })
      content = Buffer.from(file.base64, 'base64')
    } else {
      const absolutePath = resolve(cwd, path)
      const fileStats = await lstat(absolutePath)
      if (!fileStats.isFile() || fileStats.isSymbolicLink()) return null
      content = await readFile(absolutePath)
    }
    const sample = content.subarray(0, 8000)
    if (sample.includes(0)) return { additions: null, deletions: null }
    if (content.length === 0) return { additions: 0, deletions: 0 }

    let additions = content[content.length - 1] === 10 ? 0 : 1
    for (const byte of content) if (byte === 10) additions++
    return { additions, deletions: 0 }
  } catch {
    return null
  }
}

export async function getLog(cwd: string, maxCount = 50) {
  const hasHead = await git(cwd, 'rev-parse', '--verify', 'HEAD').then(() => true, () => false)
  if (!hasHead) return []
  const raw = await git(
    cwd, 'log', `--max-count=${maxCount}`,
    '--pretty=format:%H|%h|%s|%an|%ai'
  )
  if (!raw) return []
  return raw.split('\n').map((line) => {
    const [hash, shortHash, message, author, date] = line.split('|')
    return { hash, shortHash, message, author, date }
  })
}

// Note: .agents/notes/workbench/git-workbench.md — graph pages use real parents
// and refuse to append across a changed set of refs.
export async function getHistory(cwd: string, query: GitHistoryQuery): Promise<GitHistoryPage> {
  if (!query || !['current', 'all'].includes(query.scope)) throw new Error('Invalid history scope')
  const limit = Math.max(1, Math.min(200, Math.trunc(query.limit ?? 60)))
  const offset = query.cursor?.offset ?? 0
  if (!Number.isFinite(limit) || !Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid history page')
  const readSnapshot = async () => {
    const [head, refs] = await Promise.all([
      git(cwd, 'rev-parse', '--verify', 'HEAD').catch(() => ''),
      git(cwd, 'for-each-ref', '--format=%(objectname)%00%(*objectname)%00%(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'),
    ])
    const id = createHash('sha256').update(`${query.scope}\0${head}\0${refs}`).digest('hex')
    return { head, refs, id }
  }
  const snapshot = await readSnapshot()
  if (query.cursor && query.cursor.snapshot !== snapshot.id) throw new Error('Git history changed. Refresh history to continue.')
  if (!snapshot.head && (query.scope === 'current' || !snapshot.refs)) return { commits: [], cursor: null, snapshot: snapshot.id }
  const refsByHash = new Map<string, GitRef[]>()
  const addRef = (hash: string, ref: GitRef) => refsByHash.set(hash, [...(refsByHash.get(hash) ?? []), ref])
  if (snapshot.head) addRef(snapshot.head, { name: 'HEAD', kind: 'head' })
  for (const line of snapshot.refs.split('\n').filter(Boolean)) {
    const [hash, peeled, fullName] = line.split('\0')
    const kind = fullName.startsWith('refs/heads/') ? 'local' : fullName.startsWith('refs/remotes/') ? 'remote' : 'tag'
    addRef(peeled || hash, { name: fullName.replace(/^refs\/(heads|remotes|tags)\//, ''), kind })
  }
  const raw = await rawGit(cwd, 'log', '--topo-order', '--no-show-signature', '--no-decorate', '--no-patch', '--encoding=UTF-8', `--max-count=${limit + 1}`, `--skip=${offset}`,
    '--format=%H%x00%h%x00%P%x00%s%x00%an%x00%aI%x00%b%x00',
    ...(query.scope === 'all' ? ['--branches', '--remotes', '--tags'] : []), ...(snapshot.head ? ['HEAD'] : []), '--')
  // Fixed NUL-delimited fields also preserve pipes and non-ASCII subjects/authors.
  const fields = raw.split('\0')
  const commits: GitHistoryPage['commits'] = []
  for (let i = 0; i + 6 < fields.length; i += 7) {
    const hash = fields[i].trim()
    if (!hash) continue
    commits.push({ hash, shortHash: fields[i + 1], parents: fields[i + 2].split(' ').filter(Boolean),
      message: fields[i + 3], author: fields[i + 4], date: fields[i + 5], body: fields[i + 6].trimEnd(), refs: refsByHash.get(hash) ?? [] })
  }
  if ((await readSnapshot()).id !== snapshot.id) throw new Error('Git history changed. Refresh history to continue.')
  return { commits: commits.slice(0, limit), cursor: commits.length > limit ? { offset: offset + limit, snapshot: snapshot.id } : null, snapshot: snapshot.id }
}

const CHANGE_PREVIEW_BYTES = 256 * 1024

async function getChangedFile(cwd: string, path: string, staged: boolean) {
  if (!path || path.includes('\0') || isAbsolute(path) || path.split(/[\\/]/).includes('..')) throw new Error('Invalid Git file path')
  // Hover previews only need this path's status, not every untracked file's line count.
  const changes = parsePorcelainStatus(await rawGit(cwd, '--literal-pathspecs', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', path))
  const file = changes.find(change => change.path === path && change.staged === staged)
  if (!file) throw new Error('File is no longer changed. Refresh changes to continue.')
  return file
}

export async function getChangeDiff(cwd: string, path: string, staged: boolean) {
  const file = await getChangedFile(cwd, path, staged)
  const args = ['--literal-pathspecs', 'diff', '--no-color', '--no-ext-diff', '--no-textconv']
  if (file.status === '??') args.push('--no-index', '--', '/dev/null', path)
  else args.push(...(file.status === 'UU' ? ['--cc'] : staged ? ['--cached'] : []), '--', path)
  return runBoundedGit(cwd, args, CHANGE_PREVIEW_BYTES, undefined, file.status === '??')
}

// Note: .agents/notes/workbench/git-workbench.md — each row reads its own Git layer.
export async function getChangeSource(cwd: string, path: string, staged: boolean): Promise<GitChangeSource> {
  const file = await getChangedFile(cwd, path, staged)
  const version = file.status === 'UU' ? 'worktree'
    : file.status === 'D' ? (staged ? 'head' : 'index') : (staged ? 'index' : 'worktree')
  const result = version === 'worktree'
    ? await readWorktreeSource(cwd, path)
    : await runBoundedGit(cwd, ['cat-file', 'blob', `${version === 'head' ? 'HEAD' : ''}:${path}`], CHANGE_PREVIEW_BYTES)
  const binary = result.content.slice(0, 8000).includes('\0')
  return { version, binary, content: binary ? '' : result.content, truncated: result.truncated }
}

// Remote workspaces already run Python. The process transport also works with a host
// that is keeping terminal sessions alive across a desktop update.
const readRemoteFilePrefix = `from pathlib import Path
import os, sys
path = Path(sys.argv[1])
limit = int(sys.argv[2])
if not path.parent.resolve(strict=True).is_relative_to(Path.cwd()):
    raise ValueError('Path is outside the workspace')
if path.is_symlink():
    data = os.fsencode(os.readlink(path))[:limit]
elif path.is_file():
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as source:
        data = source.read(limit)
else:
    raise ValueError('This change has no file source.')
sys.stdout.buffer.write(data)`

async function readWorktreeSource(cwd: string, path: string) {
  const limit = CHANGE_PREVIEW_BYTES + 1
  if (parseRuntimeResource(cwd)) {
    const result = await runWorkspaceProcess(cwd, ['python3', '-c', readRemoteFilePrefix, path, String(limit)], {
      timeout: LOCAL_GIT_TIMEOUT_MS, maxBytes: CHANGE_PREVIEW_BYTES, truncate: true,
    })
    if (result.exitCode !== 0) throw new Error(result.stderr.trim() || 'Unable to read file source.')
    return { content: result.stdout, truncated: result.truncated }
  }
  const { absolutePath: target } = workspaceGitFile(cwd, path)
  const info = await lstat(target)
  if (info.isSymbolicLink()) return { content: await readlink(target), truncated: false }
  if (!info.isFile()) throw new Error('This change has no file source.')
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const buffer = Buffer.alloc(limit)
    let length = 0
    while (length < limit) {
      const { bytesRead } = await handle.read(buffer, length, limit - length)
      if (!bytesRead) break
      length += bytesRead
    }
    return { content: buffer.toString('utf8', 0, Math.min(length, CHANGE_PREVIEW_BYTES)), truncated: length > CHANGE_PREVIEW_BYTES }
  } finally { await handle.close() }
}

export async function getCommitFileDiff(cwd: string, hash: string, path: string) {
  if (!/^[0-9a-f]{7,64}$/i.test(hash)) throw new Error('Invalid commit hash')
  if (!path || path.includes('\0') || isAbsolute(path) || path.split(/[\\/]/).includes('..')) throw new Error('Invalid Git file path')
  return runBoundedGit(cwd, ['--literal-pathspecs', 'show', '--format=', '--no-color', '--no-ext-diff', '--no-textconv',
    '--diff-merges=first-parent', '--find-renames', '--follow', hash, '--', path], 256 * 1024)
}

export async function stage(cwd: string, paths: string[]) {
  await git(cwd, 'add', '--', ...paths)
}

export async function unstage(cwd: string, paths: string[]) {
  const hasHead = await git(cwd, 'rev-parse', '--verify', 'HEAD').then(() => true, () => false)
  await (hasHead
    ? git(cwd, 'reset', 'HEAD', '--', ...paths)
    : git(cwd, 'rm', '--cached', '--', ...paths))
}

export async function discard(cwd: string, relativePath: string) {
  const resource = await resolveRuntimeResource(cwd)
  const absolutePath = resource ? posix.resolve(resource.path, relativePath) : resolve(cwd, relativePath)
  const safePath = resource ? posix.relative(resource.path, absolutePath) : relative(resolve(cwd), absolutePath)
  if (!safePath || safePath === '..' || safePath.startsWith('../') || safePath.startsWith(`..${sep}`) || isAbsolute(safePath)) {
    throw new Error('Git file path is outside the workspace')
  }
  const status = await getStatus(cwd)
  if (status.isRepo === false) throw new Error('This folder is not a Git repository yet')
  const change = status.changes.find((item) => item.path === relativePath)
  if (!change) throw new Error('File is no longer changed')
  if (change.status === '??') {
    if (resource) await runtimeRequest(resource.runtime, 'fs.mutate', { root: resource.root, path: posix.join(resource.relative, safePath), operation: 'delete' })
    else await rm(absolutePath, { recursive: true, force: true })
  } else if (change.staged) {
    await git(cwd, 'restore', '--staged', '--worktree', '--', relativePath)
  } else {
    await git(cwd, 'restore', '--', relativePath)
  }
  return getStatus(cwd)
}

export async function commit(cwd: string, message: string) {
  await git(cwd, 'commit', '-m', message)
}

export async function push(cwd: string, signal?: AbortSignal) {
  const upstream = await git(cwd, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => '')
  if (upstream) {
    await remoteGit(cwd, ['push'], signal)
    return
  }

  const remotes = (await git(cwd, 'remote')).split(/\r?\n/).filter(Boolean)
  const remote = remotes.includes('origin') ? 'origin' : remotes[0]
  if (!remote) throw new Error('No Git remote is configured for this repository')
  await remoteGit(cwd, ['push', '--set-upstream', remote, 'HEAD'], signal)
}

export async function pull(cwd: string, signal?: AbortSignal) {
  await remoteGit(cwd, ['pull'], signal)
}

export async function getWorkingDiff(
  cwd: string,
  options: { staged?: boolean; path?: string; maxBytes: number; signal?: AbortSignal },
): Promise<{ content: string; truncated: boolean }> {
  const args = ['diff', '--no-color']
  if (options.staged) args.push('--cached')
  args.push('--')
  if (options.path) args.push(options.path)

  return runBoundedGit(cwd, args, options.maxBytes, options.signal)
}

function runBoundedGit(cwd: string, args: string[], maxBytes: number, signal?: AbortSignal, allowDiffExit = false): Promise<{ content: string; truncated: boolean }> {
  if (parseRuntimeResource(cwd)) return runWorkspaceProcess(cwd, ['git', ...args], { timeout: LOCAL_GIT_TIMEOUT_MS, maxBytes, truncate: true, signal }).then(result => {
    if (result.exitCode !== 0 && !(allowDiffExit && result.exitCode === 1)) throw new Error(result.stderr.trim() || `Git exited with code ${result.exitCode}`)
    return { content: result.stdout, truncated: result.truncated }
  })
  return new Promise((resolveResult, reject) => {
    const child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []
    const errors: Buffer[] = []
    let bytes = 0
    let errorBytes = 0
    let truncated = false
    let timedOut = false
    const stop = () => { void stopOwnedProcess(child).catch(reject) }
    const timer = setTimeout(() => { timedOut = true; stop() }, LOCAL_GIT_TIMEOUT_MS)
    const abort = stop
    signal?.addEventListener('abort', abort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      const remaining = maxBytes - bytes
      if (remaining > 0) chunks.push(chunk.subarray(0, remaining))
      bytes += Math.min(chunk.length, Math.max(remaining, 0))
      if (chunk.length > remaining) truncated = true
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      const remaining = 64 * 1024 - errorBytes
      if (remaining > 0) errors.push(chunk.subarray(0, remaining))
      errorBytes += Math.min(chunk.length, Math.max(remaining, 0))
    })
    child.once('error', (error) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (signal?.aborted) {
        reject(new Error('Git command cancelled'))
        return
      }
      if (timedOut) {
        reject(new Error('Git command timed out'))
        return
      }
      if (code !== 0 && !(allowDiffExit && code === 1)) {
        reject(new Error(Buffer.concat(errors).toString('utf-8').trim() || `Git exited with code ${code}`))
        return
      }
      resolveResult({ content: Buffer.concat(chunks).toString('utf-8'), truncated })
    })
  })
}

function workspaceGitFile(cwd: string, relativePath: string) {
  if (!relativePath || relativePath.includes('\0') || isAbsolute(relativePath)) {
    throw new Error('Invalid Git file path')
  }
  const resource = parseRuntimeResource(cwd)
  const absolutePath = resource ? posix.resolve(resource.path, relativePath) : resolve(cwd, relativePath)
  const safePath = resource ? posix.relative(resource.path, absolutePath) : relative(resolve(cwd), absolutePath)
  if (!safePath || safePath === '..' || safePath.startsWith('..\\') || safePath.startsWith('../') || safePath.startsWith(`..${sep}`)) {
    throw new Error('Git file path is outside the workspace')
  }
  return { absolutePath, safePath }
}

export async function getFileBaseline(cwd: string, relativePath: string): Promise<{ content: string; tracked: boolean; available: boolean }> {
  const { safePath } = workspaceGitFile(cwd, relativePath)
  const available = await git(cwd, 'rev-parse', '--is-inside-work-tree').then(
    (value) => value === 'true',
    () => false,
  )
  if (!available) return { content: '', tracked: false, available: false }
  try {
    return { content: await rawGit(cwd, 'show', `HEAD:${safePath.replace(/\\/g, '/')}`), tracked: true, available: true }
  } catch {
    return { content: '', tracked: false, available: true }
  }
}

export async function getCurrentBranch(cwd: string) {
  return git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD')
}

/** Janus Analyzer 需要的 commit 区间条目。字段与 getLog 返回保持一致。 */
export interface CommitRangeItem {
  hash: string
  shortHash: string
  message: string
  author: string
  date: string
}

/** 判断某个 commit SHA 是否存在于当前仓库（用于校验分析游标是否仍有效）。 */
export async function commitExists(cwd: string, sha: string): Promise<boolean> {
  try {
    await git(cwd, 'cat-file', '-e', `${sha}^{commit}`)
    return true
  } catch {
    return false
  }
}

/** 取 [from, to) 区间内的 commit 列表（from 为 null 时从最早开始），按时间倒序，最多 limit 条。 */
export async function getCommitRange(
  cwd: string,
  from: string | null,
  to: string,
  limit: number
): Promise<CommitRangeItem[]> {
  const range = from ? `${from}..${to}` : to
  const raw = await git(
    cwd,
    'log',
    `--max-count=${limit}`,
    '--pretty=format:%H|%h|%s|%an|%ai',
    range
  ).catch(() => '')
  if (!raw) return []
  return raw.split('\n').map((line) => {
    const [hash, shortHash, message, author, date] = line.split('|')
    return { hash, shortHash, message, author, date }
  })
}

/** 取某个 commit 的完整 diff 文本（patch 形式，含改动内容，不含 commit message）。 */
export async function getCommitDiff(cwd: string, hash: string): Promise<string> {
  return git(cwd, 'diff-tree', '-p', '--no-color', '--root', hash).catch(() => '')
}

export async function getCommitChanges(cwd: string, hash: string) {
  if (!/^[0-9a-f]{7,64}$/i.test(hash)) throw new Error('Invalid commit hash')
  const args = ['show', '--format=', '--no-color', '--no-ext-diff', '--no-textconv', '--diff-merges=first-parent', '-z', '--find-renames']
  const [rawStats, rawNames] = await Promise.all([
    rawGit(cwd, ...args, '--numstat', hash, '--'), rawGit(cwd, ...args, '--name-status', hash, '--'),
  ])
  const stats = parseNumstat(rawStats)
  const names = rawNames.split('\0')
  const files = []
  for (let i = 0; i + 1 < names.length;) {
    const status = mapStatus(names[i++][0]) as 'M' | 'A' | 'D' | 'R'
    if (status === 'R') i++
    const path = names[i++]
    if (path) files.push({ path, status, additions: stats.get(path)?.additions ?? null, deletions: stats.get(path)?.deletions ?? null })
  }
  return files
}
