import type { Config, Operation, Pending } from '../shared'
import type { Docker } from './docker'
import { nginxPath, type Files } from './files'
import { digest, fail, reason } from './policy'

export type Review = { preview: Pending; inspected?: Awaited<ReturnType<Docker['inspect']>>; file?: Config }

export async function prepareReview(preview: Pending, file: Config | undefined, docker: Docker): Promise<Review> {
  const container = preview.container
  if (!container) return { preview, file }
  const inspected = await docker.inspect(container.id)
  if (inspected.name !== container.name || container.state !== inspected.state) fail('CONTAINER_CHANGED')
  if (preview.action === 'start' ? !['created', 'exited'].includes(inspected.state) : inspected.state !== 'running') fail('INVALID_STATE')
  return { preview, inspected, file }
}

export async function applyReview(review: Review, op: Operation, docker: Docker, files: Files, step: (label: string) => void) {
  const { preview, inspected, file } = review
  const { container, edit, action } = preview
  if (container && inspected) {
    const current = await docker.inspect(container.id)
    if (current.name !== inspected.name || current.state !== inspected.state || current.started !== inspected.started) fail('CONTAINER_CHANGED')
    step('identity')
  }
  if (action !== 'edit') {
    if (action !== 'start' && action !== 'stop' && action !== 'restart') fail('NOT_ALLOWED')
    if (!container || !inspected) fail('CONTAINER_CHANGED')
    step('sent')
    await docker.operate(container.id, action)
    const after = await docker.inspect(container.id)
    if (action === 'stop' ? after.state !== 'exited' : after.state !== 'running'
      || (action === 'restart' && after.started === inspected.started)) fail('STATE_MISMATCH')
    if (after.health && action !== 'stop') op.health = after.health
    step('verified')
    if (op.health === 'unhealthy') fail('UNHEALTHY')
    return
  }
  if (!edit || !file || file.version !== edit.version || file.reloadId !== (container?.id ?? null)) fail('CONFLICT')
  if ((await files.read(file.path, file.reloadId)).version !== file.version) fail('CONFLICT')
  const mount = container ? nginxPath(file.path, op.environment) : ''
  if (container) await docker.checkMount(container.id, mount, file.version)
  const next = { ...file, text: edit.to, version: digest(edit.to) }
  step('sent')
  op.backup = await files.replace(file, edit.to)
  step('saved')
  let reloadSent = false
  try {
    if ((await files.read(file.path, file.reloadId)).version !== next.version) fail('CONFLICT')
    step('verified')
    if (container) {
      // A bind mount of a single file may still point at the old inode after an atomic rename.
      await docker.checkMount(container.id, mount, next.version)
      await docker.nginx(container.id, false)
      step('valid')
      reloadSent = true
      await docker.nginx(container.id, true)
      step('reload')
      const after = await docker.inspect(container.id)
      if (after.state !== 'running' || after.started !== inspected?.started) fail('STATE_MISMATCH')
      if (after.health) op.health = after.health
      if (op.health === 'unhealthy') fail('UNHEALTHY')
      step('running')
    }
    return next
  } catch (e) {
    // Never clobber a third-party edit or replay an uncertain reload on connection loss.
    if (['CONFLICT', 'TIMEOUT', 'DISCONNECTED', 'CANCELLED', 'SSH_EXEC', 'OUTPUT_LIMIT'].includes(reason(e))) throw e
    try {
      await files.replace(next, file.text)
      if ((await files.read(file.path, file.reloadId)).version !== file.version) fail('ROLLBACK_UNKNOWN')
      step('restored')
      if (container && reloadSent) {
        await docker.checkMount(container.id, mount, file.version)
        await docker.nginx(container.id, false)
        await docker.nginx(container.id, true)
        step('restoredReload')
      }
    } catch { fail('ROLLBACK_UNKNOWN') }
    throw e
  }
}

export function outcome(op: Operation, code: string): 'failed' | 'unknown' {
  if (code === 'ROLLBACK_UNKNOWN') return 'unknown'
  if (!op.steps.includes('sent') || op.steps.includes('restored')) return 'failed'
  if (['UNHEALTHY', 'STATE_MISMATCH', 'INVALID_PATH', 'FILE_SIZE', 'CONFLICT', 'EXISTS', 'ENGINE_CHANGED', 'NONLOCAL', 'WSL_STOPPED'].includes(code)) return 'failed'
  return 'unknown'
}
