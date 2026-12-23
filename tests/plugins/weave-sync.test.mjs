import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { syncWeave } from '../../scripts/plugins/sync-weave.mjs'

test('sync verifies release metadata and archive before proposing an independent plugin update', async () => {
  const root = await mkdtemp(join(tmpdir(), 'weave-sync-'))
  try {
    await cp('plugins/weave', root, { recursive: true, filter: path => !path.endsWith('/dist') })
    const read = name => readFile(join(root, name))
    const pin = 'upstream/weave-release.json', gz = 'upstream/weave-mcp.cjs.gz'
    const old = JSON.parse(await read(pin)), oldArchive = await read(gz)
    const source = gunzipSync(oldArchive).toString().replace('Use this checklist during implementation', 'Updated rules for this session.')
    const next = { version: '999.0.0', revision: 'a'.repeat(40), sha256: '' }
    const archive = gzipSync(source)
    next.sha256 = createHash('sha256').update(archive).digest('hex')
    const tag = 'mcp-v' + next.version, base = 'https://github.com/TreeX-xx/Weave/releases/download/' + tag + '/'
    const metadata = Buffer.from(JSON.stringify(next))
    const assets = [['weave-release.json', metadata], ['weave-mcp.cjs.gz', archive]].map(([name, bytes]) => ({ name, browser_download_url: base + name, size: bytes.length }))
    const replies = new Map([['/releases/tags/' + tag, Buffer.from(JSON.stringify({ tag_name: tag, assets }))],
      ['/commits/' + tag, Buffer.from(JSON.stringify({ sha: next.revision }))], [base + assets[0].name, metadata], [base + assets[1].name, archive]])
    const identity = 'https://api.github.com/repositories/1436023407'
    const fetch = async url => url === identity ? Buffer.from(JSON.stringify({ id: 1436023407, full_name: 'TreeX-xx/Weave' }))
      : replies.get(url.replace('https://api.github.com/repos/TreeX-xx/Weave', ''))
    await assert.rejects(syncWeave(root, tag, async () => Buffer.from('{"id":1,"full_name":"TreeX-xx/Weave"}')), /repository identity/)
    assert.equal(await syncWeave(root, 'mcp-v1.1.0', async () =>
      Buffer.from('{"id":1436023407,"full_name":"TreeX-xx/WorkFlowX"}')), undefined)
    await assert.rejects(syncWeave(root, tag, async url => url.endsWith('.gz') ? Buffer.alloc(archive.length) : fetch(url)), /SHA-256/)
    assert.deepEqual(JSON.parse(await read(pin)), old)
    assert.deepEqual(await read(gz), oldArchive)
    const version = JSON.parse(await read('package.json')).version
    const candidate = await syncWeave(root, tag, fetch)
    assert.notEqual(candidate.version, version)
    assert.equal(JSON.parse(await read('manifest.json')).version, candidate.version)
    assert.equal(JSON.parse(await read('package.json')).version, candidate.version)
    assert.deepEqual(JSON.parse(await read(pin)), next)
    assert.match(gunzipSync(await read(gz)).toString(), /Updated rules for this session/)
    assert.equal(await syncWeave(root, tag, fetch), undefined)
    await assert.rejects(syncWeave(root, tag, async url => url.endsWith('/commits/' + tag) ? Buffer.from('{"sha":"moved"}') : fetch(url)), /commit/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
