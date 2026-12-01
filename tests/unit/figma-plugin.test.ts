import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { NativePeer } from '@janusx/plugin-sdk/native'
import { designReference, terminalDraft } from '../../plugins/figma/src/design'
import { readDesign } from '../../plugins/figma/src/read'
import { createService } from '../../plugins/figma/src/service'

const link = 'https://www.figma.com/design/File123/Settings?node-id=12-34&t=discard'
const root = { type: 'FRAME', name: 'Settings', id: '12:34', layoutMode: 'VERTICAL', absoluteBoundingBox: { width: 400, height: 720 } }
const token = 'local-test-token'
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())

describe('project Figma references', () => {
  it('keeps branch and node identity and removes sharing parameters', () => {
    expect(designReference(link)).toEqual({ fileKey: 'File123', nodeId: '12:34', version: null, url: link.split('&')[0] })
    expect(designReference('https://figma.com/file/Main/branch/Branch/Settings')).toMatchObject({ fileKey: 'Branch' })
    expect(designReference(link.replace('12-34', 'I1-2;3-4') + '&version-id=123')).toMatchObject({ nodeId: 'I1:2;3:4', version: '123' })
    for (const invalid of ['http://figma.com/file/a', 'https://figma.com.evil.test/design/a', 'https://a:b@figma.com/design/a', link.replace('12-34', 'unknown')]) {
      expect(() => designReference(invalid)).toThrow('invalid-link')
    }
  })
  it('reads the selected node, and downloads its rendering without forwarding the token', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ name: 'My file', nodes: { '12:34': { document: root } } }))
      .mockResolvedValueOnce(Response.json({ images: { '12:34': 'https://static.figma.com/render.png' } }))
      .mockResolvedValueOnce(new Response('fixture', { headers: { 'content-type': 'image/png' } }))
    const result = await readDesign(link, token, signal, request)
    expect(request.mock.calls[0]).toEqual(['https://api.figma.com/v1/files/File123/nodes?ids=12%3A34&depth=3', expect.objectContaining({ headers: { 'X-Figma-Token': token } })])
    expect(request.mock.calls[2][1]).toEqual({ signal, redirect: 'error' })
    expect(result.outline).toContain('400 × 720')
    const draft = terminalDraft(result, 'Use this design.')
    expect(draft).toContain(result.outline)
    expect(draft).not.toContain('data:image')
    expect(draft).not.toContain(token)
    expect(result.preview).toMatch(/^data:image\/png;base64,/)
  })
  it('reads file links without a frame, and keeps the outline when no preview is available', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ name: 'File', document: root, thumbnailUrl: 'https://other.example/a.png' }))
    expect(await readDesign(link.split('?')[0], token, signal, request)).toMatchObject({ file: 'File', preview: null })
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0][0]).toBe('https://api.figma.com/v1/files/File123?depth=2')
  })
  it('distinguishes permissions, rate limits and deleted nodes', async () => {
    for (const [code, reason] of [[403, 'access-denied'], [429, 'rate-limit']] as const) {
      await expect(readDesign(link, token, signal, async () => new Response('', { status: code }))).rejects.toThrow(reason)
    }
    await expect(readDesign(link, token, signal, async () => Response.json({ nodes: { '12:34': null } }))).rejects.toThrow('not-found')
  })
  it('separates account settings from project reads and removes the encrypted credential', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'figma-test-'))
    const host = { call: vi.fn(async (method: string) => method === 'desktop.encrypt' ? 'cipher' : token) }
    const service = await createService({ directory }, host as unknown as NativePeer)
    const project = { id: 'test' }
    try {
      const save = { input: { token }, project: null }
      expect(await service.call('token.save', { ...save, project }, signal)).toEqual({ error: 'settings-only' })
      expect(await service.call('design.read', { input: { url: link }, project }, signal)).toEqual({ error: 'missing-token' })
      expect(await service.call('token.save', save, signal)).toEqual({ configured: true })
      expect(await readFile(join(directory, 'figma-token.enc'), 'utf8')).toBe('cipher')
      expect(await service.call('design.read', { input: { url: link }, project: null }, signal)).toEqual({ error: 'invalid-link' })
      vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ name: 'Settings', document: root })))
      expect(await service.call('design.read', { input: { url: link.split('?')[0] }, project }, signal)).toMatchObject({ file: 'Settings' })
      expect(await service.call('token.remove', { input: {}, project: null }, signal)).toEqual({ configured: false })
      expect(await service.call('token.status', { input: {}, project: null }, signal)).toEqual({ configured: false })
    } finally { await service.stop(); await rm(directory, { recursive: true, force: true }) }
  })
})
