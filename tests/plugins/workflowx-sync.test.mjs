import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { syncWorkflowX } from '../../scripts/plugins/sync-workflowx.mjs'

test('sync verifies release metadata and archive before proposing an independent plugin update', async () => {
  const root = await mkdtemp(join(tmpdir(), 'workflowx-sync-'))
  try {
    await cp('plugins/workflowx', root, { recursive: true, filter: path => !path.endsWith('/dist') })
    const read = name => readFile(join(root, name))
    const pin = 'upstream/workflowx-release.json', gz = 'upstream/workflowx-mcp.cjs.gz'
    const old = JSON.parse(await read(pin)), oldArchive = await read(gz)
    const source = gunzipSync(oldArchive).toString().replace('Use this checklist during implementation', 'Updated rules for this session.')
    const next = { version: '999.0.0', revision: 'a'.repeat(40), sha256: '' }
    const archive = gzipSync(source)
    next.sha256 = createHash('sha256').update(archive).digest('hex')
    const tag = 'mcp-v' + next.version, base = 'https://github.com/TreeX-xx/WorkFlowX/releases/download/' + tag + '/'
    const metadata = Buffer.from(JSON.stringify(next))
    const assets = [['workflowx-release.json', metadata], ['workflowx-mcp.cjs.gz', archive]].map(([name, bytes]) => ({ name, browser_download_url: base + name, size: bytes.length }))
    const replies = new Map([['/releases/tags/' + tag, Buffer.from(JSON.stringify({ tag_name: tag, assets }))],
      ['/commits/' + tag, Buffer.from(JSON.stringify({ sha: next.revision }))], [base + assets[0].name, metadata], [base + assets[1].name, archive]])
    const fetch = async url => replies.get(url.replace('https://api.github.com/repos/TreeX-xx/WorkFlowX', ''))
    await assert.rejects(syncWorkflowX(root, tag, async url => url.endsWith('.gz') ? Buffer.alloc(archive.length) : fetch(url)), /SHA-256/)
    assert.deepEqual(JSON.parse(await read(pin)), old)
    assert.deepEqual(await read(gz), oldArchive)
    const version = JSON.parse(await read('package.json')).version
    const candidate = await syncWorkflowX(root, tag, fetch)
    assert.notEqual(candidate.version, version)
    assert.equal(JSON.parse(await read('manifest.json')).version, candidate.version)
    assert.equal(JSON.parse(await read('package.json')).version, candidate.version)
    assert.deepEqual(JSON.parse(await read(pin)), next)
    assert.match(gunzipSync(await read(gz)).toString(), /Updated rules for this session/)
    assert.equal(await syncWorkflowX(root, tag, fetch), undefined)
    await assert.rejects(syncWorkflowX(root, tag, async url => url.endsWith('/commits/' + tag) ? Buffer.from('{"sha":"moved"}') : fetch(url)), /commit/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
