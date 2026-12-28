import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PNG_PIXEL } from './image-fixture'

interface SubagentProbe {
  tasks: string[]
  gate: Promise<void>
  steps?: string[]
  reply?(input: string): string
}

/** Local-only models: no credentials or provider network access in CLI acceptance. */
export async function hookCliFixture(options: { codexSubagentProbe?: SubagentProbe; codexElementEditProbe?: boolean; codexStatusProbe?: boolean; codexRetryProbe?: boolean; codexAsyncQuestionProbe?: boolean; codexQuestionProbe?: boolean; codexImageProbe?: boolean; codexCommandProbe?: boolean; codexToolApprovalProbe?: boolean; codexPlanProbe?: boolean; codexLiveProbe?: boolean } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'janusx-hook-cli-'))
  const home = join(root, "home space's 中文")
  const cwd = join(root, "workspace space's 中文")
  for (const path of [home, cwd, join(home, '.codex'), join(home, '.claude')]) await mkdir(path, { recursive: true })
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'PATHEXT', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'CLAUDE_CODE_GIT_BASH_PATH']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  Object.assign(env, {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'AppData/Roaming'), LOCALAPPDATA: join(home, 'AppData/Local'),
    CODEX_HOME: join(home, '.codex'), CLAUDE_CONFIG_DIR: join(home, '.claude'), PI_CODING_AGENT_DIR: join(home, '.pi/agent'),
    XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local/share'), XDG_CACHE_HOME: join(home, '.cache'), XDG_STATE_HOME: join(home, '.local/state'),
    OPENCODE_TEST_HOME: home, OPENCODE_DISABLE_MODELS_FETCH: '1', OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
    PI_OFFLINE: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', NO_PROXY: '127.0.0.1,localhost', NO_COLOR: '1',
  })
  const responseRequests: Array<{ model: string; effort: string | undefined; input: string }> = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const event = (type: string, value: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
    if (req.url?.includes('messages')) {
      const msg = { id: 'msg_probe', type: 'message', role: 'assistant', model: 'probe', content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 8, output_tokens: 1 } }
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        event('message_start', { message: { ...msg, content: [], stop_reason: null, usage: { input_tokens: 8, output_tokens: 0 } } })
        event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
        event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'OK' } })
        event('content_block_stop', { index: 0 })
        event('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
        event('message_stop', {}); res.end()
      } else { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(msg)) }
    } else if (req.url?.includes('responses')) {
      const sequence = responseRequests.push({ model: body.model, effort: body.reasoning?.effort, input: JSON.stringify(body.input) })
      if (options.codexRetryProbe && responseRequests.length === 1) {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'Temporary fixture outage', type: 'server_error' } }))
        return
      }
      const lastUser = (body.input ?? []).filter((item: any) => item.role === 'user').at(-1)
      if (options.codexStatusProbe) {
        const prompt = JSON.stringify(lastUser ?? '')
        if (prompt.includes('STATUS_FAIL')) {
          res.writeHead(503).end('Service unavailable')
          return
        }
        if (prompt.includes('STATUS_HOLD')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' })
          res.flushHeaders()
          return // The client closes this stream when the user interrupts.
        }
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      if (options.codexSubagentProbe) {
        const { tasks, gate, steps } = options.codexSubagentProbe
        if (responseRequests.length === 1) {
          const output = tasks.map((message, i) => ({ id: 'fixture_spawn_' + i, type: 'function_call', name: 'spawn_agent', status: 'completed',
            namespace: body.tools?.find((t: { name: string }) => t.name === 'multi_agent_v1')?.name,
            call_id: 'call_spawn_' + i, arguments: JSON.stringify({ message, agent_type: 'default' }) }))
          if (steps) output.unshift({ id: 'fixture_plan', type: 'function_call', name: 'update_plan', status: 'completed',
            namespace: undefined, call_id: 'call_plan', arguments: JSON.stringify({
              plan: steps.map((step, i) => ({ step, status: ['completed', 'in_progress'][i] ?? 'pending' })),
            }) })
          const response = { id: 'spawn_response', object: 'response', status: 'completed', model: body.model, output }
          event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
          output.forEach((item, index) => {
            event('response.output_item.added', { output_index: index, item })
            event('response.output_item.done', { output_index: index, item })
          })
          event('response.completed', { response }); res.end(); return
        }
        if (tasks.some(task => JSON.stringify(lastUser ?? '').includes(task))) {
          res.flushHeaders()
          await gate
        }
      }
      if (options.codexElementEditProbe && !body.input?.some((item: any) => item.call_id === 'call_pick_edit' && item.type.endsWith('_output'))) {
        const prompt = lastUser?.content?.map((part: any) => part.text ?? '').join('') ?? ''
        const target = /section#(basic|pro)\b/.exec(prompt)?.[1]
        // Deterministic local model: edit the card identified by the actual user selection.
        if (target && prompt.includes('Rename only this button')) {
          const patch = ['*** Begin Patch','*** Update File: cards.html','@@','-<section id="' + target + '"><button>Buy</button></section>',
            '+<section id="' + target + '"><button>Subscribe</button></section>','*** End Patch'].join('\n')
          const tool = {id:'tool_pick_edit',type:'custom_tool_call',name:'exec',call_id:'call_pick_edit',status:'completed',
            input:'text(await tools.apply_patch(' + JSON.stringify(patch) + '))'}
          const response = {id:'resp_pick_edit',object:'response',status:'completed',model:body.model,output:[tool]}
          event('response.created',{response:{...response,status:'in_progress',output:[]}})
          event('response.output_item.added',{output_index:0,item:tool})
          event('response.output_item.done',{output_index:0,item:tool})
          event('response.completed',{response}); res.end(); return
        }
      }
      if ((options.codexAsyncQuestionProbe || options.codexQuestionProbe && body.tools?.some((tool: any) => tool.name === 'request_user_input')) && !body.input?.some((item: any) => item.call_id === 'fixture_question')) {
        const tool = { id: 'question_fixture', type: 'function_call', name: options.codexAsyncQuestionProbe ? 'request_user_input_async' : 'request_user_input', call_id: 'fixture_question', status: 'completed',
          arguments: JSON.stringify({ questions: options.codexAsyncQuestionProbe ? [{ title: 'Choose async', options: ['First', 'Second'] }, { title: 'Async notes' }] : [
            { id: 'choice', header: 'Confirm', question: 'Proceed?', options: [{ label: 'Yes', description: 'Proceed once' }, { label: 'No', description: 'Keep current state' }] },
            { id: 'notes', header: 'Notes', question: 'Type something', options: [{ label: 'None', description: 'No notes' }, { label: 'Later', description: 'Add later' }] },
          ] }) }
        const response = { id: 'question_response', object: 'response', status: 'completed', model: body.model, output: [tool] }
        event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
        event('response.output_item.added', { output_index: 0, item: tool })
        event('response.output_item.done', { output_index: 0, item: tool })
        event('response.completed', { response }); res.end(); return
      }
      if (options.codexPlanProbe && body.tools?.some((tool: any) => tool.name === 'update_plan')
        && JSON.stringify(lastUser).includes('TERMINAL_FIRST') && body.input?.at(-1)?.type !== 'function_call_output') {
        const tool = { id: 'plan_fixture', type: 'function_call', name: 'update_plan', call_id: 'fixture_plan', status: 'completed',
          arguments: JSON.stringify({ plan: [{ step: 'Inspect', status: 'completed' }, { step: 'Implement', status: 'in_progress' }, { step: 'Verify', status: 'pending' }] }) }
        const response = { id: 'plan_response', object: 'response', status: 'completed', model: body.model, output: [tool] }
        event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
        event('response.output_item.added', { output_index: 0, item: tool })
        event('response.output_item.done', { output_index: 0, item: tool })
        event('response.completed', { response }); res.end(); return
      }
      const mcp = options.codexToolApprovalProbe && body.tools?.some((tool: any) => tool.name === 'mcp__probe')
      if ((mcp || options.codexCommandProbe && body.tools?.some((tool: any) => tool.name === 'exec_command'))
        && JSON.stringify(lastUser).includes('FIXTURE_COMMAND') && body.input?.at(-1)?.type !== 'function_call_output') {
        const tool = mcp ? { id: 'tool_fixture', type: 'function_call', namespace: 'mcp__probe', name: 'hello',
          call_id: 'fixture_command', status: 'completed', arguments: '{}' }
          : { id: 'tool_fixture', type: 'function_call', name: 'exec_command', call_id: 'fixture_command', status: 'completed',
          arguments: JSON.stringify({ cmd: 'Write-Output MANAGED_COMMAND_OK', shell: 'powershell.exe', login: false, sandbox_permissions: 'require_escalated', justification: 'Local fixture command approval verification' }) }
        const response = { id: 'tool_response', object: 'response', status: 'completed', model: 'probe', output: [tool] }
        event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
        event('response.output_item.added', { output_index: 0, item: tool })
        event('response.output_item.done', { output_index: 0, item: tool })
        event('response.completed', { response }); res.end(); return
      }
      if (options.codexImageProbe) await writeFile(join(cwd, 'generated.png'), Buffer.from(PNG_PIXEL, 'base64'))
      const outputText = options.codexSubagentProbe?.reply?.(JSON.stringify(lastUser ?? '')) ??
        (options.codexImageProbe ? '![Fixture image](generated.png)' : 'OK')
      // A steer may produce a second answer in the same native turn.
      const suffix = options.codexSubagentProbe ? '_' + sequence : ''
      const item = { id: 'msg_probe' + suffix, type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: outputText, annotations: [] }] }
      const response = { id: 'resp_probe' + suffix, object: 'response', created_at: 1, status: 'completed', model: 'probe', output: [item], usage: { input_tokens: 8, output_tokens: 1, total_tokens: 9, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } }
      event('response.created', { response: { ...response, status: 'in_progress', output: [] } })
      event('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', content: [] } })
      event('response.content_part.added', { item_id: item.id, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } })
      event('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: outputText })
      if (options.codexLiveProbe && responseRequests.length === (options.codexAsyncQuestionProbe ? 2 : 1)) await new Promise(resolve => setTimeout(resolve, 5000))
      event('response.output_item.done', { output_index: 0, item })
      event('response.completed', { response }); res.end()
    } else if (req.url?.includes('chat/completions')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const chunk of [{ delta: { role: 'assistant', content: 'OK' }, finish_reason: null }, { delta: {}, finish_reason: 'stop' }]) {
        res.write(`data: ${JSON.stringify({ id: 'chat_probe', object: 'chat.completion.chunk', created: 1, model: 'probe', choices: [{ index: 0, ...chunk }], usage: { prompt_tokens: 8, completion_tokens: 1, total_tokens: 9 } })}\n\n`)
      }
      res.end('data: [DONE]\n\n')
    } else { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"data":[]}') }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`
  return { root, home, cwd, env, url, server, responseRequests, close: async () => {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  } }
}

export function runHookCli(bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, input?: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(bin.endsWith('.js') ? process.execPath : bin, bin.endsWith('.js') ? [bin, ...args] : args, { cwd, env, windowsHide: true, timeout: 45000 })
    let stdout = '', stderr = ''
    child.stdout.on('data', bytes => { stdout += bytes.toString() })
    child.stderr.on('data', bytes => { stderr += bytes.toString() })
    child.on('error', reject)
    child.on('close', code => resolve({ code, stdout, stderr }))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

export async function filesIn(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
  return (await Promise.all(entries.map(async entry => entry.isDirectory()
    ? (await filesIn(join(path, entry.name))).map(name => `${entry.name}/${name}`) : [entry.name]))).flat().sort()
}
