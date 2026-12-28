// weave:agent-superagent-engines
// Opt-in protocol check with the real CLI. Only the model is simulated, on
// loopback with a disposable home and no inherited login or API credentials.
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runChatTurn, type ChatTurnPorts } from '@janus-agent/janus-agent'
import { z } from 'zod'
import { expect, it, vi } from 'vitest'
import { CodexEngine, codexEndpoint } from '../../src/main/janus/superagent/codex-engine'
import { CodexManagedTransport } from '../../src/main/terminal/codex-managed-transport'
import { CODEX_ENGINE } from '../../src/shared/superagent-engine'

function sendResponse(res: ServerResponse, step: number, model: string) {
  const item =
    step === 1
      ? {
          id: 'probe',
          type: 'function_call',
          name: 'janus_probe',
          call_id: 'probe',
          arguments: '{"key":"demo"}',
          status: 'completed',
        }
      : {
          id: 'message',
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: step === 2 ? 'FIXTURE_SUMMARY' : 'Got result' }],
          status: 'completed',
        }
  const input = step === 1 ? 13_000 : 300
  const response = {
    id: 'resp_' + step,
    object: 'response',
    status: 'completed',
    model,
    output: [item],
    usage: {
      input_tokens: input,
      output_tokens: 5,
      total_tokens: input + 5,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens_details: { reasoning_tokens: 0 },
    },
  }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const event = (type: string, value: object) =>
    res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...value }) + '\n\n')
  event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
  event('response.output_item.added', { output_index: 0, item })
  event('response.output_item.done', { output_index: 0, item })
  event('response.completed', { response })
  res.end()
}

it.runIf(process.env.JANUS_CODEX_LOCAL_SMOKE === '1').each([
  ['complete', 'high'], ['fail', 'high'], ['complete', 'max'], ['complete', 'ultra'], ['complete', 'persistent'],
] as const)(
  'uses real CLI compaction after a Janus receipt without replay (%s, %s)',
  async (mode, effort) => {
    const root = await mkdtemp(join(tmpdir(), 'janus-codex-compaction-'))
    const home = join(root, '.codex'),
      cwd = join(root, 'project')
    const prompts: string[] = []
    const settings: unknown[] = []
    const server = createServer(async (req, res) => {
      if (req.url !== '/v1/responses') {
        res.end('{"data":[]}')
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      prompts.push(JSON.stringify(body))
      if (prompts.length > 3 || (mode === 'fail' && prompts.length >= 2)) {
        res.writeHead(400).end()
        return
      }
      sendResponse(res, prompts.length, body.model)
    })
    const engine = new CodexEngine('gpt-6.3-astra', async (receive, fail) => {
      const cli = new CodexManagedTransport(event => {
        if (event.method === 'thread/settings/updated') settings.push(event.params?.threadSettings?.effort ?? event.params?.threadSettings?.reasoningEffort)
        receive(event)
      }, fail)
      try {
        await cli.start({
          command: process.env.JANUS_SUPERAGENT_CODEX_BINARY ?? 'codex',
          args: [],
          cwd,
          env: { PATH: process.env.PATH, HOME: root, CODEX_HOME: home, NO_PROXY: '127.0.0.1,localhost' },
        })
      } catch (error) {
        await cli.stop()
        throw error
      }
      return {
        stop: () => cli.stop(),
        send: (message) => cli.send(message),
        async call(method, params) {
          if (method === 'turn/start') expect(params.effort).toBe(effort)
          if (method !== 'thread/start') return cli.call(method, params)
          // Substitute only the provider in this injected test transport. Assert
          // that the CLI actually selected the local fixture before proceeding.
          const reply = await cli.call(method, { ...params, cwd, modelProvider: 'local' })
          expect(reply.modelProvider).toBe('local')
          return { ...reply, modelProvider: params.modelProvider }
        },
      }
    }, effort)
    const compact = (engine.onCompaction = vi.fn())
    const execute = vi.fn(async () => ({ content: 'host-approved-42' }))
    const ports: ChatTurnPorts = {
      model: { resolve: async () => codexEndpoint('gpt-6.3-astra'), getMaxTurns: () => 5 },
      sessions: { getSession: () => null },
      tools: { registry: { list: () => [] }, executeFunctionCall: vi.fn() },
      streamTextFn: engine.stream,
      localTools: [
        {
          name: 'janus_probe',
          coordinatorAccess: 'read',
          description: 'Test a value',
          parameters: z.object({ key: z.string() }),
          execute,
        },
      ],
    }
    try {
      await mkdir(home)
      await mkdir(cwd)
      await writeFile(join(cwd, 'AGENTS.md'), 'TEST_INHERITED_NOTE')
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('Missing fixture port')
      await writeFile(
        join(home, 'config.toml'),
        [
          'model="gpt-6.3-astra"',
          'model_provider="local"',
          'model_context_window=32000',
          'model_auto_compact_token_limit=10000',
          'check_for_update_on_startup=false',
          'features.plugins=false',
          '[model_providers.local]',
          'name="Local fixture"',
          'base_url="http://127.0.0.1:' + address.port + '/v1"',
          'wire_api="responses"',
          'requires_openai_auth=false',
        ].join('\n'),
      )
      const turn = runChatTurn(
        {
          requestId: 'smoke',
          providerId: CODEX_ENGINE,
          agentMode: 'superagent',
          systemPromptPrefix: 'JANUS_INSTRUCTIONS',
          messages: [
            { role: 'user', content: 'HISTORIC_DATA' },
            { role: 'assistant', content: 'HISTORIC_ANSWER' },
            { role: 'user', content: 'test host callback' },
          ],
        },
        ports,
        {},
        AbortSignal.timeout(15000),
      )
      if (mode === 'fail') {
        await expect(turn).rejects.toThrow(/receipts/)
        expect(prompts).toHaveLength(2)
        expect(compact).not.toHaveBeenCalled()
      } else {
        expect((await turn).text).toContain('Got result')
        expect(prompts).toHaveLength(3)
        expect(compact).toHaveBeenCalledOnce()
        expect(prompts[2]).toContain('FIXTURE_SUMMARY')
        expect(prompts[2]).not.toContain('host-approved-42')
      }
      expect(prompts[0]).toContain('HISTORIC_DATA')
      expect(settings).toContain(effort)
      const wire = JSON.parse(prompts[0]).reasoning?.effort
      // Codex 0.180.0 implements these modes above the local Responses API.
      // Check native acknowledgement separately from the underlying request.
      if (effort === 'persistent') expect(['persistent', 'disabled']).toContain(wire)
      else if (effort === 'ultra') expect(['ultra', 'xhigh']).toContain(wire)
      else expect(wire).toBe(effort)
      expect(prompts[0]).toContain('JANUS_INSTRUCTIONS')
      expect(prompts[1]).toContain('host-approved-42')
      expect(prompts.join('')).not.toContain('TEST_INHERITED_NOTE')
      expect(execute).toHaveBeenCalledOnce()
    } finally {
      try {
        await engine.close()
      } finally {
        server.closeAllConnections()
        server.close()
        await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 })
      }
    }
  },
  25_000,
)
