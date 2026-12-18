// weave:plugins-weave
import { cp, lstat, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

async function directory(path: string) {
  const entry = await lstat(path).catch(cause => {
    if (cause.code !== 'ENOENT') throw cause
  })
  if (entry && !entry.isDirectory()) throw new Error('Expected a local plugin data directory')
  return !!entry
}

/** Only the legacy private data tree crosses the ID boundary. Grants, keys,
 * packages and the registry stay under host control. Keep the original for recovery. */
export async function importWeaveData(profile: string) {
  const root = join(profile, 'data')
  const source = join(root, 'official.workflowx')
  const target = join(root, 'official.weave')
  if (!await directory(root) || await directory(target) || !await directory(source)) return
  const staging = await mkdtemp(join(root, '.weave-import-'))
  const copy = join(staging, 'data')
  try {
    await cp(source, copy, { recursive: true, force: false, errorOnExist: true, filter: async path => {
      const file = await lstat(path)
      if (file.isDirectory() || file.isFile() && file.nlink === 1) return true
      throw new Error('Cannot import linked or non-regular plugin data')
    } })
    if (!await directory(target)) await rename(copy, target)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
