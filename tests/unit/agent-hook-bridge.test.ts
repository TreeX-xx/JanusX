import http from 'http'
import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { AgentHookBridge } from '../../src/main/notifications/agent-hook-bridge'
import type { AgentHookPayload } from '../../src/main/notifications/agent-hook-types'

function post(port: string, token: string, payload: AgentHookPayload): Promise<number> {
  const body = JSON.stringify(payload)

  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: Number(port),
        path: '/api/agent-hook',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
      },
      (response) => {
        response.resume()
        response.on('end', () => resolve(response.statusCode ?? 0))
      },
    )

    request.on('error', reject)
    request.end(body)
  })
}

describe('AgentHookBridge', () => {
  it('limits design requests to the command fields and the authenticated terminal', async () => {
    const calls: string[] = []
    const bridge = new AgentHookBridge({ onPayload: () => {}, onDesign: async (id, token, command) => {
      if (id !== 'terminal' || token !== 'session') return false
      calls.push(command.action)
      return []
    } })
    await bridge.start()
    const { JANUSX_HOOK_PORT: port, JANUSX_HOOK_TOKEN: hookToken } = bridge.getEnv()
    const send = async (action: string, body: unknown, headers = {}) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/design/${action}`, {
        method: 'POST', body: JSON.stringify(body),
        headers: { authorization: 'Bearer session', 'x-janusx-terminal': 'terminal', ...headers },
      })
      await response.text()
      return response.status
    }
    try {
      expect(await send('list', {}, { origin: 'http://localhost' })).toBe(403)
      expect(await send('list', {}, { authorization: 'Bearer ' + hookToken })).toBe(403)
      expect(await send('list', { worktree: '/other' })).toBe(400)
      expect(await send('list', { action: 'save' })).toBe(400)
      expect(await send('save', { name: '   ', source: 'Phone.tsx' })).toBe(400)
      expect(await send('save', { name: 'X'.repeat(161), source: 'Phone.tsx' })).toBe(400)
      expect(await send('save', { name: 'Phone', source: null })).toBe(400)
      expect(await send('selection', { selector: 'input' })).toBe(400)
      expect(await send('screenshot', { output: 'panel.png', region: { x: 0, y: 0, width: 640, height: 480 } })).toBe(400)
      expect(await send('viewport', { viewport: { width: 3840, height: 3840 } })).toBe(400)
      expect(await send('export', { output: 'page.js' })).toBe(400)
      expect(await send('click', { ref: 'document.body' })).toBe(400)
      expect(await send('click', { ref: 'abc123456789-1', x: 0 })).toBe(400)
      expect(await send('apply', { settings: { props: { dangerouslySetInnerHTML: 'data' } } })).toBe(400)
      expect(await send('batch', { source: 'Phone.tsx', output: 'copies', sizes: [{width: 10000,height: 10}] })).toBe(400)
      expect(await send('restore', { source: 'Phone.tsx', revision: '123' })).toBe(400)
      expect(await send('compare', { baseline: 'other.jpg' })).toBe(400)
      expect(await send('remove', { source: 'Phone.tsx' })).toBe(404)
      expect(calls).toEqual([])
    } finally { await bridge.stop() }
  })

  it('returns searchable JSON to the Design client and never guesses between duplicate names', async () => {
    const entries = ['a', 'b'].map(dir => ({ name: '手机图', source: dir + '/Phone.tsx', updated: new Date().toISOString() }))
    const service = { project: '.', config: 'Website', origin: 'http://localhost:3000', managed: true }
    const bridge = new AgentHookBridge({ onPayload: () => {}, onDesign: async (id, token, command) => {
      if (id !== 'terminal' || token !== 'session') return false
      switch (command.action) {
        case 'list': return entries
        case 'sources': return ['Design/Phone.tsx', 'Other.vue']
        case 'services': return [service]
        default: return true
      }
    } })
    await bridge.start()
    const env = { JANUSX_HOOK_PORT: bridge.getEnv().JANUSX_HOOK_PORT, JANUSX_HOOK_TERMINAL_ID: 'terminal', JANUSX_HOOK_DESIGN_TOKEN: 'session' }
    const run = (...args: string[]) => promisify(execFile)(process.execPath, [resolve('scripts/design-preview.mjs'), ...args], { env })
    try {
      expect(JSON.parse((await run('list', 'A/phone')).stdout)).toEqual([entries[0]])
      expect(JSON.parse((await run('sources', 'phone')).stdout)).toEqual(['Design/Phone.tsx'])
      expect(JSON.parse((await run('services')).stdout)).toEqual([service])
      await expect(run('open-name', '手机图')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('Multiple designs') })
      await expect(run('open-name', '手机')).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('No exact match') })
      await expect(run('save', 'Phone.tsx')).rejects.toMatchObject({ code: 2 })
    } finally { await bridge.stop() }
  })

  it('accepts authorized hook payloads on localhost', async () => {
    const payloads: AgentHookPayload[] = []
    const bridge = new AgentHookBridge({
      onPayload: (payload) => payloads.push(payload),
    })

    await bridge.start()
    const env = bridge.getEnv()

    try {
      const status = await post(env.JANUSX_HOOK_PORT, env.JANUSX_HOOK_TOKEN, {
        source: 'codex',
        event: 'Stop',
        terminalId: 'term-1',
      })

      expect(status).toBe(200)
      expect(payloads).toEqual([
        {
          source: 'codex',
          event: 'Stop',
          terminalId: 'term-1',
        },
      ])
    } finally {
      await bridge.stop()
    }
  })
})
