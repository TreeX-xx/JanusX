// Note: .agents/notes/workbench/conversation/conversation-tool-shortcuts.md
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { designFileExtensions } from '../../shared/design/targets'
import { runChecked } from '../platform/process-host'

const excluded = new Set(['node_modules', 'vendor', 'out', 'dist', 'build', 'release', 'coverage', 'test-results'])
const designDirectory = /(?:^|\/)(?:designs?|previews?|prototypes?|mockups?)(?:\/|$)/i
const excludedName = (name: string) => name.startsWith('.') || excluded.has(name)

async function folderSources(root: string) {
  const directories = ['']
  const paths: string[] = []
  for (let index = 0; index < directories.length && index < 512; index++) {
    const directory = directories[index]
    const entries = await readdir(join(root, directory), { withFileTypes: true })
    for (const entry of entries) {
      if (excludedName(entry.name)) continue
      const path = directory ? directory + '/' + entry.name : entry.name
      if (entry.isDirectory()) directories.push(path)
      else if (entry.isFile() && /\.(?:jsx|tsx|vue|html?)$/i.test(entry.name)) paths.push(path)
    }
  }
  return paths
}

/** Enumerate names only. The normal preview loader validates the real path on open. */
export async function previewSources(root: string): Promise<string[]> {
  let paths: string[]
  try {
    const patterns = designFileExtensions.map(ext => ':(icase)*.' + ext)
    const { stdout } = await runChecked('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...patterns],
      { cwd: root, timeoutMs: 10_000, maxOutputBytes: 4 * 1024 * 1024 })
    paths = stdout.split('\0').filter(path => path && !path.split('/').some(excludedName))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT' && String(code) !== '128') throw error
    paths = await folderSources(root)
  }
  return [...new Set(paths)].sort((a, b) => Number(designDirectory.test(b)) - Number(designDirectory.test(a)) || a.localeCompare(b))
}
