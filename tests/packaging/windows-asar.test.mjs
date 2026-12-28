import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'

test('Windows ASAR offsets use streamed bytes when stat includes an extra block', { skip: process.platform !== 'win32' }, async () => {
  await import('../../scripts/prepare-windows-asar.mjs')
  const { createPackageFromStreams, extractFile, statFile } = await import('@electron/asar')
  const dir = await mkdtemp(join(tmpdir(), 'janus-asar-size-'))
  try {
    const archive = join(dir, 'app.asar')
    const files = [['first.js', '/* JanusX */'], ['package.json', '{"main":"first.js"}'], ['helper.exe', 'helper']]
    await createPackageFromStreams(archive, files.map(([path, text]) => ({
      type: 'file', path, unpacked: path === 'helper.exe',
      stat: { mode: 0o644, size: Buffer.byteLength(text) + 4096 },
      streamGenerator: () => Readable.from([Buffer.from(text)]),
    })))
    for (const [path, text] of files) {
      assert.equal(statFile(archive, path).size, Buffer.byteLength(text))
      assert.equal(extractFile(archive, path).toString(), text)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
