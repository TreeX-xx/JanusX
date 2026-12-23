// Copy the worktree's Weave topics and assets without rewriting identities or checks.
import { copyFile, mkdir, mkdtemp, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readWeaveIndex } from '../check-weave.mjs'

async function copyTree(source, target) {
  await mkdir(target) // Refuse to merge into an existing knowledge base.
  for (const item of await readdir(source, { withFileTypes: true })) {
    const from = join(source, item.name), to = join(target, item.name)
    if (item.isDirectory()) await copyTree(from, to)
    else if (item.isFile()) await copyFile(from, to)
    else throw Error('Unsupported Weave entry ' + from)
  }
}

export async function createBlueprintSample(project) {
  await mkdir(project, { recursive: true })
  await copyTree(resolve(import.meta.dirname, '../../.weave'), join(project, '.weave'))
  const { topics } = await readWeaveIndex(project)
  const requirements = topics.filter(t => t.role === 'requirement')
  return {
    documents: topics.length,
    modules: topics.filter(t => t.role === 'module').length,
    requirements: requirements.length,
    activeRequirements: requirements.filter(t => t.state !== 'retired').length,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = resolve(import.meta.dirname, '../../.cache/blueprint-local/samples')
  await mkdir(dir, { recursive: true })
  const project = await mkdtemp(join(dir, 'JanusX-'))
  console.log(await createBlueprintSample(project))
  console.log(project)
}
