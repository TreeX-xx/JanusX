// Note: .agents/notes/blueprint/blueprint-official-plugin.md
// Development fixture only. The plugin never imports the previous Note format.
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stringify } from 'yaml'

/** Replay the repository corpus with stable identities and unverified checks, never inferred evidence. */
export async function createBlueprintSample(project) {
  const source = resolve(import.meta.dirname, '../../.agents/notes')
  const out = join(project, '.weave')
  await mkdir(project, { recursive: true })
  await mkdir(out) // Never merge with an existing project.
  const counts = { documents: 0, modules: 0, requirements: 0, activeRequirements: 0 }
  for (const name of (await readdir(source, { recursive: true })).sort()) {
    if (!name.endsWith('.md')) continue
    const raw = await readFile(join(source, name), 'utf8')
    const match = /^\uFEFF?---\r?\n([\s\S]+?)\r?\n---\r?\n\s*(# [^\n]+[\s\S]*)$/.exec(raw)
    if (!match) throw new Error('Missing Note header or title in ' + name)
    const { id, kind, lifecycle } = JSON.parse(match[1])
    const role = ['module', 'requirement', 'decision', 'idea'].includes(kind) ? kind : undefined
    const state = lifecycle === 'archived' ? 'retired' : role !== 'idea' && ['accepted', 'implemented'].includes(lifecycle) ? 'confirmed' : 'draft'
    const header = { id: 'jx-' + id, role, state }
    if (role === 'module') counts.modules++
    if (role === 'requirement') {
      counts.requirements++
      if (state !== 'retired') counts.activeRequirements++
      const checks = {}
      const section = match[2].split(/^## Acceptance criteria[ \t]*\r?$/mi)[1]?.split(/^## /m)[0] ?? ''
      for (const m of section.matchAll(/^- \[[ xX]\] (AC-\d+)[:：]\s*(.+)$/gmi)) {
        checks[m[1].toLowerCase()] = { expect: m[2].trim() }
      }
      if (Object.keys(checks).length) header.checks = checks
    }
    const dest = join(out, name)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, '---\n' + stringify(header, { lineWidth: 0 }) + '---\n' + match[2], { flag: 'wx' })
    counts.documents++
  }
  return counts
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = resolve(import.meta.dirname, '../../.cache/blueprint-local/samples')
  await mkdir(dir, { recursive: true })
  const project = await mkdtemp(join(dir, 'JanusX-'))
  console.log(await createBlueprintSample(project))
  console.log(project)
}
