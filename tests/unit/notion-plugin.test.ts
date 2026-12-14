import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type { JsonValue } from '@janusx/plugin-sdk'
import { createService } from '../../plugins/notion/src/service'
import { pageId, preview, publicationContent, searchResults } from '../../plugins/notion/src/pages'

const origin = 'https://mcp.notion.com'
const id = '786e1cace27a4442b9845ff7aa785c1b'
const cleanup: Array<() => Promise<void>> = []
afterEach(async () => { vi.unstubAllGlobals(); for (const fn of cleanup.splice(0)) await fn() })

it('limits references to Notion pages and prepares one Mermaid block', () => {
  expect(pageId('https://team.notion.site/Title-' + id + '?v=123')).toBe(id)
  expect(() => pageId('https://notion.so.example.com/' + id)).toThrow()
  expect(() => pageId('https://user@notion.so/' + id)).toThrow()
  expect(() => pageId('not-a-page')).toThrow()
  expect(searchResults({ results: [{ type: 'database', id }, { url: 'https://example.com/' + id }] })).toEqual([])
  expect(preview({ text: 'a'.repeat(32_000) }, id).truncated).toBe(true)
  expect(() => publicationContent('graph TD\n```\n# Extra', 'mermaid')).toThrow()
  expect(publicationContent('```mermaid\nA\n```', 'mermaid')).toBe('```mermaid\nA\n```')
})

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'janusx-notion-'))
  let browser: URL, rotations = 0
  const host = { call: vi.fn(async (method: string, value: Record<string, string>) => {
    if (method === 'desktop.encryption') return null
    if (method === 'desktop.encrypt') return Buffer.from(value.text).toString('base64')
    if (method === 'desktop.decrypt') return Buffer.from(value.value, 'base64').toString()
    if (method === 'desktop.external') { browser = new URL(value.url); return null }
    throw new Error(method)
  }) }
  const tools: Array<{ name: string; arguments: Record<string, unknown> }> = []
  const request = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(input)
    expect(url.origin).toBe(origin)
    if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) {
      return Response.json({ resource: origin, authorization_servers: [origin] })
    }
    if (url.pathname.startsWith('/.well-known/oauth-authorization-server')) {
      return Response.json({ issuer: origin, registration_endpoint: origin + '/register', token_endpoint: origin + '/token',
        authorization_endpoint: origin + '/authorize', response_types_supported: ['code'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'] })
    }
    if (url.pathname === '/register') return Response.json({ ...JSON.parse(String(init.body)), client_id: 'client' })
    if (url.pathname === '/token') {
      const params = new URLSearchParams(String(init.body))
      if (rotations === 0) {
        expect(params.get('code')).toBe('test-code')
        expect(createHash('sha256').update(params.get('code_verifier')!).digest('base64url')).toBe(browser.searchParams.get('code_challenge'))
      } else expect(params.get('refresh_token')).toBe('refresh-' + rotations)
      rotations++
      return Response.json({ access_token: 'access-' + rotations, token_type: 'Bearer', refresh_token: 'refresh-' + rotations, expires_in: rotations === 1 ? 1 : 7200 })
    }
    expect(url.pathname).toBe('/mcp')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer access-2')
    if (init.method === 'GET') return new Response(null, { status: 405 })
    const data = JSON.parse(String(init.body))
    if (data.method === 'notifications/initialized') return new Response(null, { status: 202 })
    const result = (result: unknown) => Response.json({ jsonrpc: '2.0', id: data.id, result })
    if (data.method === 'initialize') return result({ protocolVersion: data.params.protocolVersion, serverInfo: { name: 'Notion', version: '1' }, capabilities: { tools: {} } })
    tools.push(data.params)
    const item = { type: 'page', id, title: 'Brief' }
    const output = data.params.name === 'notion-search' ? { results: [item] } : data.params.name === 'notion-fetch'
      ? { ...item, text: '<content>Reference text</content>' } : { pages: [{ id, title: 'Release' }] }
    return result({ content: [{ type: 'text', text: JSON.stringify(output) }] })
  })
  const start = () => createService({ directory }, host as never)
  let service = await start()
  cleanup.push(async () => { await service.stop(); await rm(directory, { recursive: true, force: true }) })
  const run = (method: string, input: JsonValue = {}, instanceId = 'view') => service.call(method,
    { project: { id: 'project' }, instanceId, input }, new AbortController().signal)
  expect(await run('account.connect')).toMatchObject({ pending: true, connected: false })
  expect(browser!.origin).toBe(origin)
  expect(browser!.searchParams.get('code_challenge_method')).toBe('S256')
  const callback = new URL(browser!.searchParams.get('redirect_uri')!)
  callback.searchParams.set('code', 'test-code')
  callback.searchParams.set('state', 'wrong')
  expect((await request(callback)).status).toBe(400)
  callback.searchParams.set('state', browser!.searchParams.get('state')!)
  return { run, tools, directory, complete: () => request(callback), deny: () => {
    callback.searchParams.set('error', 'access_denied')
    return request(callback)
  }, cancel: () => service.releaseContext!('view'),
    restart: async () => { await service.stop(); service = await start() } }
}

it('uses the official SDK OAuth flow and binds single-use publication to the reviewed page, view and session', async () => {
  const { run, tools, directory, complete, restart } = await fixture()
  expect((await complete()).status).toBe(200)
  const account = await run('account.status') as { session: string }
  expect(account).toMatchObject({ connected: true, pending: false })
  expect(await readFile(join(directory, 'notion.enc'), 'utf8')).not.toContain('access-1')
  await restart()
  const { session } = await run('account.status') as { session: string }
  expect(await run('pages.read', { session: account.session, id })).toEqual({ error: 'reconnect' })
  expect(await run('pages.search', { session, query: 'Brief' })).toMatchObject([{ title: 'Brief', id }])
  expect(await run('pages.read', { session, id })).toMatchObject({ id, text: 'Reference text' })
  const draft = await run('pages.prepare', { session, parent: id, format: 'mermaid', title: 'Release', content: 'graph TD\nA-->B' }) as { ticket: string; content: string }
  expect(draft.content).toBe('```mermaid\ngraph TD\nA-->B\n```')
  expect(tools.map(t => t.name)).toEqual(['notion-search', 'notion-fetch'])
  const input = { ticket: draft.ticket, session, content: 'tampered' }
  expect(await run('pages.create', input, 'other')).toEqual({ error: 'expired' })
  expect(await run('pages.create', input)).toMatchObject({ title: 'Release' })
  expect(await run('pages.create', input)).toEqual({ error: 'expired' })
  expect(tools.slice(2)).toEqual([{ name: 'notion-create-pages', arguments: { parent: { page_id: id },
    pages: [{ properties: { title: 'Release' }, content: draft.content }] } }])
  await run('account.disconnect')
  await expect(readFile(join(directory, 'notion.enc'))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await run('pages.read', { session, id })).toEqual({ error: 'reconnect' })
})

it('keeps a denied browser login disconnected', async () => {
  const { deny, run } = await fixture()
  expect((await deny()).status).toBe(200)
  expect(await run('account.status')).toEqual({ error: 'reconnect' })
  expect(await run('account.status')).toMatchObject({ pending: false, connected: false })
})

it('closes the loopback listener when the authorizing view is released', async () => {
  const { run, cancel, complete } = await fixture()
  await cancel()
  await expect(complete()).rejects.toThrow()
  expect(await run('account.status')).toMatchObject({ pending: false, connected: false })
})
