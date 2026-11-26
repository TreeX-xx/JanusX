// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
import { mkdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { writeFileAtomic } from '../lib/atomic-file'
import { object } from './agy-acp'
import type { NativeLaunch } from './native-conversation'

/** Native TUI and ACP receive the same workspace-confined Office broker. Existing registrations win. */
export async function agyOffice(options: NativeLaunch) {
  const { JANUSX_OFFICECLI_BINARY: binary, JANUSX_OFFICE_MCP_ENTRY: entry } = options.env
  if (!binary || !entry || !await stat(entry).then(file => file.isFile(), () => false)) return undefined
  const home = options.env.HOME || options.env.USERPROFILE || homedir()
  for (const path of [join(home, '.gemini', 'config', 'mcp_config.json'), join(options.cwd, '.agents', 'mcp_config.json')]) {
    try {
      const config = object(JSON.parse(await readFile(path, 'utf8')))
      if (Object.hasOwn(object(config.mcpServers), 'janusx-office')) return undefined
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined }
  }
  const config = { command: process.execPath, args: [entry], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const directory = join(options.assetsDir, 'agy-office-v1'), dir = join(directory, '.agents')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const path = join(dir, 'mcp_config.json'), content = JSON.stringify({ mcpServers: { 'janusx-office': config } })
  if (await readFile(path, 'utf8').catch(() => '') !== content) await writeFileAtomic(path, content)
  return { directory, server: { name: 'janusx-office', command: config.command, args: config.args,
    env: [{ name: 'ELECTRON_RUN_AS_NODE', value: '1' }, { name: 'JANUSX_OFFICE_WORKSPACE', value: options.cwd }, { name: 'JANUSX_OFFICECLI_BINARY', value: binary }] } }
}
