// Note: .agents/notes/agent/ideas/on-demand-tool-loading.md
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { McpToolManager } from '@janus-agent/node-hosts'
import { localPlatform } from '../../platform/local-platform'

const ttl = 24 * 60 * 60 * 1000
const maxBytes = 2 * 1024 * 1024

async function location(key: string) {
  const { app, safeStorage } = await import('electron')
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid MCP catalog key')
  return { directory: join(app.getPath('userData'), 'janusx', 'mcp-catalog'), safeStorage }
}

function encryption(storage: typeof import('electron').safeStorage) {
  return storage.isEncryptionAvailable() && (localPlatform() !== 'linux' || storage.getSelectedStorageBackend() !== 'basic_text')
}

// The engine passes a digest and tool metadata only. A missing keychain is a cold
// start, never a reason to write plaintext schemas or configuration to disk.
export const mcpCatalog: NonNullable<McpToolManager['catalogCache']> = {
  async read(key) {
    const { directory, safeStorage } = await location(key)
    const path = join(directory, key)
    const file = await stat(path)
    if (!file.isFile() || file.size > maxBytes || Date.now() - file.mtimeMs > ttl || !encryption(safeStorage)) return
    const record = JSON.parse(safeStorage.decryptString(await readFile(path)))
    if (record.key === key && record.expires > Date.now()) return record.tools
  },
  async write(key, tools) {
    const { directory, safeStorage } = await location(key)
    const payload = JSON.stringify({ key, expires: Date.now() + ttl, tools })
    if (Buffer.byteLength(payload) > maxBytes || !encryption(safeStorage)) return
    const data = safeStorage.encryptString(payload)
    if (data.length > maxBytes) return
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const temporary = join(directory, randomUUID())
    try {
      await writeFile(temporary, data, { mode: 0o600, flag: 'wx' })
      await rename(temporary, join(directory, key))
    } finally { await rm(temporary, { force: true }) }
  },
}
