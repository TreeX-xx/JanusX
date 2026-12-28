import { createServer } from 'node:http'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function nativeConversationFixture(options: { imageTool?: boolean; subagent?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'janusx-native-dialog-'))
  const cwd = join(root, 'workspace'), config = join(root, 'config')
  await mkdir(cwd); await mkdir(config)
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(path|systemroot|windir|comspec|temp|tmp|pathext|programfiles.*)$/i.test(k)))
  Object.assign(env, { USERPROFILE: root, HOME: root, APPDATA: join(root, 'roaming'), LOCALAPPDATA: join(root, 'local'), XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: join(root, 'data'), XDG_STATE_HOME: join(root, 'state'), PI_CODING_AGENT_DIR: config, TERM: 'xterm-256color', NO_PROXY: 'localhost,127.0.0.1' })
  const requests: string[] = []
  const completedRequests: string[] = []
  const requestBodies: Record<string, unknown>[] = []
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part
    if (!raw) { res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'); return }
    const body = JSON.parse(raw), last = [...(body.messages ?? [])].reverse().find(m => m.role === 'user')
    requestBodies.push(body)
    const marker = JSON.stringify(last?.content ?? '').match(/NATIVE_[A-Z]+/)?.[0] ?? 'OTHER'
    requests.push(marker)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const tool = (id: string, name: string, args: object) => {
      const call = { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
      res.write(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0,
        delta: { role: 'assistant', tool_calls: [call] }, finish_reason: null }] })}\n\n`)
      res.end(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`)
    }
    if (options.subagent && marker === 'NATIVE_DELEGATE' && body.tools?.some((t: any) => t.function?.name === 'subagent') &&
      !body.messages.some((message: any) => message.tool_call_id === 'fixture_delegate')) {
      return tool('fixture_delegate', 'subagent', { agent: 'general', description: 'Inspect the fixture', prompt: 'NATIVE_LIVE' })
    }
    if (options.imageTool && marker === 'NATIVE_IMAGE' && !body.messages.some((message: any) => message.role === 'tool' && message.tool_call_id === 'fixture_image_call')) {
      return tool('fixture_image_call', 'fixture_image', {})
    }
    const delta = (content: string, finish_reason: string | null = null) => res.write(`data: ${JSON.stringify({ id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason }] })}\n\n`)
    delta(`First ${marker}`)
    await new Promise(resolve => setTimeout(resolve, ['NATIVE_CANCEL', 'NATIVE_LIVE'].includes(marker) ? 3000 : 300))
    delta(' final', 'stop'); res.end('data: [DONE]\n\n')
    completedRequests.push(marker)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`
  return { root, cwd, config, env, url, requests, completedRequests, requestBodies, close: () => { server.closeAllConnections(); server.close() } }
}
