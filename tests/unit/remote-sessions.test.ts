import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { RemoteSessions } from '../../src/main/plugins/remote-sessions'
import { AgentHookBridge } from '../../src/main/notifications/agent-hook-bridge'
import type { JsonValue } from '@janusx/plugin-sdk'

const signal = new AbortController().signal
const project = 'atlas', root = '/repo', terminal = 'a', thread = 'thread-a'
const scope = { projectId: project, root }

function fixture() {
  const life = new AbortController()
  const messages: ((event: string, value: JsonValue) => void)[] = []
  const call = vi.fn(async (_method: string, _v: JsonValue): Promise<JsonValue> => ({ ok: true }))
  const backend = { call, signal: life.signal, get active() { return !life.signal.aborted },
    onEvent(callback: typeof messages[number]) {
      messages.push(callback)
      return () => messages.splice(messages.indexOf(callback), 1)
    } }
  const sessions = new RemoteSessions()
  let enabled = true, registered = root
  const badge = vi.fn()
  const pick = vi.fn(async (_direction: 'download' | 'upload', _filename: string): Promise<string | undefined> => undefined)
  sessions.configure({ backend: id => enabled && (!id || id === project) ? backend : undefined,
    project: async () => ({ root: registered }), badge, pick })
  const owner = randomUUID()
  const open = () => sessions.open(terminal, project, root, '32111')
  const panel = () => sessions.panel(backend, scope, owner, { op: 'snapshot' }, signal)
  return { sessions, call, backend, open, panel, badge, pick, messages, owner, disable: () => { enabled = false },
    revoke: () => life.abort(), changeRoot: () => { registered = '/other' } }
}

describe('Remote native session ownership', () => {
  it('limits transfers to system picker results and discards choices after session changes', async () => {
    const f = fixture()
    const access = (await f.open())!
    access.bind(thread)
    f.sessions.select(terminal)
    await f.panel()
    const { session } = f.call.mock.calls.at(-1)![1] as { session: string }
    const id = randomUUID()
    const pick = { op: 'pickTransfer', session, revision: 2, args: { id, action: 'upload' } }
    const request = (input: JsonValue) => f.sessions.panel(f.backend, scope, f.owner, input, signal)
    expect(await request({ ...pick, choice: 'fake' })).toMatchObject({ ok: false })
    expect(f.pick).not.toHaveBeenCalled()
    const proposal = { snapshot: { revision: 2, session, pending: { id, item: { action: 'upload', path: 'a/test.zip' } } } }
    f.call.mockResolvedValueOnce(proposal)
    await request(pick)
    expect(f.pick).toHaveBeenCalledWith('upload', 'test.zip')
    expect(f.call.mock.calls.at(-1)![1]).toMatchObject({ input: { op: 'snapshot' } })
    f.call.mockResolvedValueOnce(proposal)
    f.pick.mockResolvedValueOnce('picked.zip')
    await request(pick)
    expect(f.call.mock.calls.at(-1)![1]).toMatchObject({ choice: 'picked.zip', input: pick })
    f.call.mockResolvedValueOnce(proposal)
    f.pick.mockImplementationOnce(async () => { f.sessions.select('other'); return 'late.zip' })
    expect(await request(pick)).toMatchObject({ ok: false, error: 'STALE_TARGET' })
    expect(JSON.stringify(f.call.mock.calls)).not.toContain('late.zip')
  })

  it('advertises no approval, credentials or command tools and does not accept model-supplied session IDs', async () => {
    const f = fixture()
    const access = (await f.open())!
    const channel = f.sessions.authorize(terminal, access.token)!
    expect(f.sessions.authorize('b', access.token)).toBeUndefined()
    expect(f.sessions.authorize(terminal, 'wrong')).toBeUndefined()
    expect(channel.tools).toHaveLength(10)
    expect(channel.tools.map(t => t.name).join(' ')).not.toMatch(/approve|exec|password|connect|bind/)
    expect((await channel.call('remote_get_overview', {}, signal, thread)).isError).toBe(true)
    access.bind(thread)
    for (const params of [{ host: 'other' }, { session: 'x' }, { threadId: thread }, { command: 'noop' }]) {
      expect((await channel.call('remote_get_overview', params, signal, thread)).isError).toBe(true)
    }
    expect((await channel.call('remote_get_overview', {}, signal)).isError).toBe(true)
    expect((await channel.call('remote_get_overview', {}, signal, thread + 'x')).isError).toBe(true)
    expect((await channel.call('remote_approve', {}, signal, thread)).isError).toBe(true)
    expect(f.call).not.toHaveBeenCalled()
    expect((await channel.call('remote_get_overview', {}, signal, thread)).isError).toBe(false)
    f.changeRoot()
    expect((await channel.call('remote_get_overview', {}, signal, thread)).isError).toBe(true)
    expect(f.call).toHaveBeenCalledTimes(1)
    f.disable()
    expect(f.sessions.authorize(terminal, access.token)).toBeUndefined()
    expect(await f.open()).toBeUndefined()
  })

  it('shares the session with the focused project panel only and drops stale responses', async () => {
    const f = fixture()
    const a = (await f.open())!
    a.bind(thread)
    f.sessions.select(terminal)
    await f.panel()
    const request = f.call.mock.calls.at(-1)![1] as { session: string }
    expect(request.session).not.toBe(f.owner)
    expect(request).toMatchObject({ managed: true, scope })
    const channel = f.sessions.authorize(terminal, a.token)!
    await channel.call('remote_list_containers', {}, signal, thread)
    expect(f.call.mock.calls.at(-1)![1]).toMatchObject({ session: request.session, managed: true, scope })
    const input = { op: 'snapshot' }
    await f.sessions.panel(f.backend, { ...scope, root: '/another' }, f.owner, input, signal)
    expect(f.call.mock.calls.at(-1)![1]).toMatchObject({ session: f.owner, managed: false })
    const late = f.panel()
    f.sessions.select('b')
    expect(await late).toEqual({ ok: false, error: 'STALE_TARGET' })
    a.bind('replacement')
    expect((await channel.call('remote_get_overview', {}, signal, 'replacement')).isError).toBe(true)
    expect(f.call).toHaveBeenCalledWith('remote.release', request.session)
    f.sessions.select(terminal)
    await f.panel()
    expect(f.call.mock.calls.at(-1)![1]).not.toMatchObject({ session: request.session })
    const b = (await f.open())!
    a.close()
    expect(f.sessions.authorize(terminal, b.token)).toBeDefined()
    expect(f.sessions.authorize(terminal, a.token)).toBeUndefined()
    f.revoke()
    expect(f.messages).toHaveLength(0)
    expect(f.sessions.authorize(terminal, b.token)).toBeUndefined()
  })

  it('cleans up while a request is in flight and suppresses its result', async () => {
    const f = fixture()
    const access = (await f.open())!
    access.bind(thread)
    f.call.mockImplementationOnce(async () => { f.revoke(); return { ok: true, data: 'private' } })
    const result = await f.sessions.authorize(terminal, access.token)!.call('remote_get_overview', {}, signal, thread)
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).not.toContain('private')
  })

  it('rejects cross-origin and unmatched requests on the shared local bridge', async () => {
    const f = fixture()
    const bridge = new AgentHookBridge({ onPayload() {}, onRemote: (id, token) => f.sessions.authorize(id, token) })
    try {
      await bridge.start()
      const access = (await f.sessions.open(terminal, project, root, bridge.getEnv().JANUSX_HOOK_PORT))!
      for (const headers of [{ authorization: 'Bearer wrong' },
        { authorization: 'Bearer ' + access.token, origin: 'https://example.invalid' }]) {
        const response = await fetch(access.url, { method: 'POST', headers, body: '{}' })
        expect(response.status).toBe(403)
      }
      expect((await fetch(access.url)).status).toBe(405)
    } finally { f.sessions.clear(); await bridge.stop() }
  })
})
