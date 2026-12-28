// weave:workbench-conversation-agent-monitor
import { once } from 'node:events'
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { findCliPackage } from '../../src/main/external-cli/package-location'
import { nativeConversationFixture } from './native-conversation-fixture'

export async function openCodeChildFixture() {
  const f = await nativeConversationFixture({ subagent: true })
  f.env.OPENCODE_TEST_HOME = f.root
  f.env.OPENCODE_DISABLE_MODELS_FETCH = '1'
  f.env.OPENCODE_DISABLE_AUTOUPDATE = '1'
  f.env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ model: 'fixture/fixture', update: 'disable', share: 'disabled', snapshots: false,
    providers: { fixture: { package: '@ai-sdk/openai-compatible', settings: { baseURL: f.url, apiKey: 'fixture' }, models: {
      fixture: { limit: { context: 64000, output: 2000 }, capabilities: { input: ['text'], output: ['text'], tools: true } },
    } } } })
  return f
}

export async function dshChildFixture(command: string) {
  const f = await nativeConversationFixture()
  const binary = await realpath(command)
  const modules = dirname(dirname(findCliPackage(binary, '@deepseek-ai/dsh')!))
  f.env.DSH_HOME = join(f.root, 'dsh')
  f.env.DSH_TELEMETRY_DISABLED = '1'
  f.env.DEEPSEEK_API_KEY = 'fixture'
  f.env.DEEPSEEK_BASE_URL = f.url
  const profile = join(f.env.DSH_HOME, 'profiles/dsh-tui'), fixture = join(f.root, 'agent.mjs')
  await mkdir(profile, { recursive: true })
  await symlink(modules, join(profile, 'node_modules'), 'junction')
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'fixture', private: true, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } }))
  await writeFile(join(profile, 'cordis.yml'), '[]')
  await writeFile(fixture, `import { randomUUID } from 'node:crypto'
export const inject = ['llm', 'agents', 'agentLoop']
export function apply(ctx) {
  let delegated = false
  ctx.on('llm/stream', options => (async function* () {
    const all = JSON.stringify(options.messages)
    const marker = all.match(/NATIVE_[A-Z]+/g)?.at(-1)
    if (!delegated && marker === 'NATIVE_DELEGATE') {
      delegated = true
      const block = { type: 'tool-call', id: 'fixture-call', name: 'subagent',
        arguments: JSON.stringify({ description: 'Inspect the fixture', prompt: 'NATIVE_LIVE' }) }
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
      return
    }
    const text = 'Answer ' + marker
    yield { type: 'block-start', index: 0, blockType: 'text' }
    yield { type: 'text-delta', index: 0, text }
    await new Promise(resolve => setTimeout(resolve, marker === 'NATIVE_LIVE' ? 3000 : 100))
    yield { type: 'block-end', index: 0, block: { type: 'text', text } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  })())
  void ctx.agents.create({ sessionId: 'session-' + randomUUID(), meta: { cwd: process.cwd() },
    agentOptions: { provider: 'deepseek', model: 'deepseek-v4-flash' } }).catch(error => process.stderr.write(String(error)))
  process.stdin.resume()
}`)
  await writeFile(join(profile, 'cordis.patch.yml'), JSON.stringify([{ insert: [{ id: 'fixture-agent', name: pathToFileURL(fixture).href }] }]))
  return { ...f, binary }
}

export async function agyChildFixture() {
  const home = await mkdtemp(join(tmpdir(), 'janusx-agy-child-'))
  const storage = join(home, '.gemini', 'antigravity-cli')
  const cwd = join(home, 'project')
  await mkdir(cwd); await mkdir(storage, { recursive: true })
  await writeFile(join(storage, 'settings.json'), JSON.stringify({ modelProvider: 'gemini' }))
  let delegated = false, release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const history: string[] = []
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = JSON.parse(raw)
    const messages = JSON.stringify(body.contents)
    history.push(messages)
    const invoke = body.tools?.flatMap((tool: any) => tool.functionDeclarations ?? []).find((tool: any) => tool.name === 'invoke_subagent')
    const args = { Prompt: 'NATIVE_LIVE', Role: 'Inspect the fixture', TypeName: 'self' }
    let part: object
    if (!delegated && invoke) {
      delegated = true
      part = { functionCall: { name: 'invoke_subagent', args: invoke.parameters?.properties?.Subagents ? { Subagents: [args] } : args } }
    } else if (messages.includes('DIRECT_FOLLOW')) part = { text: 'Child follow-up done' }
    else if (messages.includes('NATIVE_LIVE') && !messages.includes('NATIVE_DELEGATE')) {
      await gate
      part = { text: 'Child work done' }
    } else part = { text: 'Main reply' }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end('data: ' + JSON.stringify({ candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP', index: 0 }],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 5, totalTokenCount: 105 } }) + '\n\n')
  })
  server.listen(0, '127.0.0.1'); await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('fixture failed')
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, USERPROFILE: home, GEMINI_API_KEY: 'local-fixture-only',
    GOOGLE_GEMINI_BASE_URL: 'http://127.0.0.1:' + address.port, NO_PROXY: 'localhost,127.0.0.1' }
  return { root: home, config: storage, cwd, env, release, history, close: () => { release(); server.closeAllConnections(); server.close() } }
}
