import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { JsonValue } from '@janusx/plugin-sdk'
import { createService } from '../../plugins/feishu-docs/src/service'
import type { Publication } from '../../plugins/feishu-docs/src/publication'

const paths: string[] = []
afterEach(async () => { vi.unstubAllGlobals(); await Promise.all(paths.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'janus-docs-'))
  paths.push(directory)
  const host = { call: vi.fn(async (method: string, value: { text?: string; value?: string }) => {
    if (method === 'desktop.encrypt') return Buffer.from(value.text!).toString('base64')
    if (method === 'desktop.decrypt') return Buffer.from(value.value!, 'base64').toString()
    if (method === 'desktop.external') return null
    throw new Error(method)
  }) }
  const start = () => createService({ directory }, host as never)
  let service = await start()
  const project = { id: 'a', name: 'Demo', root: directory }
  const run = (method: string, input: JsonValue = {}, scope: JsonValue = project) => service.call(method, { project: scope, input }, new AbortController().signal)
  const draft = { title: 'Iteration', body: 'First line\nSecond line', folder: 'https://team.feishu.cn/drive/folder/fldA?from=share', previous: null, phase: null }
  return { run, draft, project, host, restart: async () => { await service.stop(); service = await start() } }
}
const ok = (result: Record<string, unknown>) => Response.json({ code: 0, ...result })
describe('Feishu document publication', () => {
  it('keeps preview offline and scoped, then resumes a partially written document after restart', async () => {
    const { run, draft, restart, project, host } = await setup()
    const requests: string[] = [], appendKeys: string[] = []
    const fetch = vi.fn(async (url: string, request: RequestInit) => {
      const body = JSON.parse(request.body as string); requests.push(url)
      if (url.includes('/auth/')) return ok({ tenant_access_token: 'token' })
      expect(request.headers).toMatchObject({ Authorization: 'Bearer token' })
      if (url.endsWith('/documents')) {
        expect(body).toEqual({ folder_token: 'fldA', title: 'Iteration' })
        return ok({ data: { document: { document_id: 'docA', revision_id: 1 } } })
      }
      appendKeys.push(new URL(url).searchParams.get('client_token')!)
      expect(body.children.map((b: any) => b.text.elements[0].text_run.content)).toEqual(['First line','Second line'])
      return appendKeys.length === 1 ? Response.json({ code: 12345 }) : ok({})
    })
    vi.stubGlobal('fetch', fetch)
    expect(await run('publication.prepare', { ...draft, folder: 'https://feishu.cn.example.com/drive/folder/abc' })).toMatchObject({ error: 'invalid-folder' })
    const pub = await run('publication.prepare', draft) as Publication
    expect(pub.phase).toBe('ready')
    expect(await run('publication.read', {}, { ...project, root: project.root + '/other' })).toBeNull()
    expect(await run('publication.publish', { id: pub.id })).toMatchObject({ error: 'account-required' })
    expect(fetch).not.toHaveBeenCalled()
    const credentials = { appId: 'cli_fixture', appSecret: 'secret' }
    expect(await run('account.save', credentials)).toMatchObject({ error: 'settings-only' })
    expect(await run('account.save', credentials, null)).toEqual({ appId: credentials.appId })
    expect(await run('publication.publish', { id: pub.id })).toMatchObject({ error: 'feishu-12345' })
    await restart()
    expect(await run('publication.read')).toMatchObject({ id: pub.id, phase: 'writing', documentId: 'docA' })
    const submit = () => run('publication.publish', { id: pub.id })
    expect(await Promise.all([submit(), submit()])).toEqual(Array(2).fill(expect.objectContaining({ phase: 'published' })))
    expect(requests.filter(url => url.endsWith('/documents'))).toHaveLength(1)
    expect(appendKeys).toEqual([pub.id, pub.id])
    await run('publication.open', { id: pub.id })
    expect(host.call).toHaveBeenCalledWith('desktop.external', { url: 'https://team.feishu.cn/docx/docA' }, expect.any(AbortSignal))
  })
  it('does not blindly retry creation if the response is lost', async () => {
    const { run, draft } = await setup()
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/auth/')) return ok({ tenant_access_token: 'fixture' })
      throw new TypeError('connection reset')
    })
    vi.stubGlobal('fetch', fetch)
    await run('account.save', { appId: 'cli_demo', appSecret: 'test' }, null)
    const pub = await run('publication.prepare', draft) as Publication
    const publish = () => run('publication.publish', { id: pub.id })
    expect(await publish()).toMatchObject({ error: 'request-failed' })
    expect(await publish()).toMatchObject({ error: 'check-folder' })
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/documents'))).toHaveLength(1)
    expect(await run('publication.prepare', draft)).toMatchObject({ error: 'stale-preview' })
  })
})
