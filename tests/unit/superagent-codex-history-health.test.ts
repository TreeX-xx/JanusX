import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { checkCodexHistory } from '../../src/main/janus/superagent/codex-history-health'
import { codexHistoryFailure } from '../../src/shared/superagent-worker'

it('only blocks a repeat launch while the local Codex history is still malformed', async () => {
  const home = await mkdtemp(join(tmpdir(), 'codex-history-'))
  const file = join(home, 'thread_history_1.sqlite')
  const message = 'failed to open thread history DB at ' + file + ': (code: 11) database disk image is malformed'
  try {
    expect(codexHistoryFailure(message)).toBe(true)
    expect(codexHistoryFailure('database disk image is malformed')).toBe(false)
    expect(codexHistoryFailure(file + ': database is locked')).toBe(false)
    expect(() => checkCodexHistory(message, home)).not.toThrow()
    await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
    const broken = Buffer.alloc(4096, 7)
    await writeFile(file, broken)
    expect(() => checkCodexHistory(message, home)).toThrow('database disk image is malformed')
    expect(() => checkCodexHistory(message, join(home, 'other'))).not.toThrow()
    expect(await readFile(file)).toEqual(broken)
    await rm(file)
    const db = new DatabaseSync(file)
    db.exec('CREATE TABLE history (id INTEGER PRIMARY KEY)')
    db.close()
    expect(() => checkCodexHistory(message, home)).not.toThrow()
  } finally { await rm(home, { force: true, recursive: true }) }
})
