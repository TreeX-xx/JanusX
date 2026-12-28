// weave:agent-superagent-continuity
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { workflowCheckpoint } from '@janus-agent/janus-agent/superagent/workflow-checkpoint'
import { canonicalDirectory, controlledGit, inspectCheckout, sameLocation } from '../../git/controlled-worktree'
import type { WorkArtifact, WorkVersion } from '../../../shared/work-continuity'
import type { SuperAgentCheckout } from '../../../shared/superagent-environment'
import type { DesktopSuperAgentService } from './desktop-service'

export const versionSchema = z.object({
  path: z.string().min(1), branch: z.string().min(1), head: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  dirty: z.boolean(), repositoryIdentity: z.string(), directoryIdentity: z.string(), fingerprint: z.string().optional(),
}).strict()

export async function registeredProject(host: DesktopSuperAgentService, id: string) {
  const project = (await host.workspaceDirectory?.())?.find(row => row.id === id)
  if (!project || !sameLocation(project.path, await host.projectRoot(id))) throw new Error('Project is no longer accessible')
  return project
}

export function versionOf(checkout: SuperAgentCheckout): WorkVersion {
  const { path, branch, head, dirty, repositoryIdentity, directoryIdentity } = checkout
  return { path, branch, head, dirty, repositoryIdentity, directoryIdentity }
}

// Only compute a full file fingerprint at an execution boundary, never for directory search.
export async function pinVersion(path: string, signal?: AbortSignal): Promise<WorkVersion> {
  signal?.throwIfAborted()
  const checkout = await inspectCheckout(path, 'source')
  return pinCheckout(checkout, signal)
}

export async function pinCheckout(checkout: SuperAgentCheckout, signal?: AbortSignal): Promise<WorkVersion> {
  if (checkout.locked || checkout.operationInProgress) throw new Error('The checkout is locked or Git is busy')
  const version = versionOf(checkout)
  if (checkout.dirty) version.fingerprint = (await workflowCheckpoint(checkout.path, signal)).sha256
  signal?.throwIfAborted()
  return version
}

export function sameCheckout(a: WorkVersion, b: WorkVersion) {
  return sameLocation(a.path, b.path) && a.branch === b.branch && a.directoryIdentity === b.directoryIdentity
    && a.repositoryIdentity === b.repositoryIdentity
}

export function sameVersion(a: WorkVersion, b: WorkVersion) {
  return sameCheckout(a, b) && a.head === b.head && a.dirty === b.dirty && a.fingerprint === b.fingerprint
}

export async function changedFiles(path: string, head: string) {
  if (!versionSchema.shape.head.safeParse(head).success) throw new Error('Invalid history commit')
  const [diff, added] = await Promise.all([
    controlledGit(path, ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '-z', head, '--']),
    controlledGit(path, ['ls-files', '--others', '--exclude-standard', '-z']),
  ])
  return [...new Set((diff + added).split('\0').filter(Boolean))].slice(0, 100)
}

// The approved producer names its outputs up front. Never resolve a path from a report.
export const outputPath = z.string().trim().min(1).max(512).refine(value =>
  !/[\\:*?\x00-\x1f]/.test(value) && value.split('/').every(part => part.length && !part.startsWith('.')
    && !/[. ]$/.test(part) && !/^(?:node_modules|id_rsa|id_ed25519|credentials|secrets?)(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(part)),
'Expected a relative build output, without hidden folders or credentials')

export async function artifactVersion(root: string, reference: string, signal?: AbortSignal): Promise<WorkArtifact> {
  const path = outputPath.parse(reference)
  const cwd = await canonicalDirectory(root)
  let file = cwd
  for (const component of path.split('/')) {
    file = join(file, component)
    const part = await lstat(file)
    if (part.isSymbolicLink()) throw new Error('Linked outputs cannot be transferred')
    if (part.isDirectory()) {
      const nested = await lstat(join(file, '.git')).catch(error => {
        if (error.code !== 'ENOENT') throw error
        return undefined
      })
      if (nested) throw new Error('Outputs cannot cross into another repository')
    }
  }
  if (!sameLocation(await realpath(file), file)) throw new Error('Output path changed')
  const info = await lstat(file)
  if (!info.isFile() || info.nlink !== 1 || info.size > 512 * 1024 * 1024) throw new Error('Expected one regular output file up to 512 MiB')
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const before = await handle.stat()
    if (info.dev !== before.dev || info.ino !== before.ino || !before.isFile()) throw new Error('Output was replaced')
    const hash = createHash('sha256')
    for await (const chunk of handle.createReadStream({ autoClose: false, signal })) hash.update(chunk)
    const after = await lstat(file)
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.ctimeMs !== after.ctimeMs
      || !sameLocation(await realpath(file), file)) throw new Error('Output changed while reading')
    return { path, bytes: before.size, sha256: hash.digest('hex') }
  } finally { await handle.close() }
}
