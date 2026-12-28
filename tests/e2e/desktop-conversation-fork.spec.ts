// weave:workbench-conversation-fork
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join, resolve } from 'node:path'
import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { seedIntroducedLearning } from './desktop-test-env'
import { hookCliFixture } from '../helpers/hook-cli-fixture'

const binary = process.env.JANUSX_TEST_CODEX_BIN

// A deterministic model drives the actual desktop tools and receives their receipts.
function janusFixture() {
  const turns: { tools: string[]; messages: string }[] = []
  const server = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body.stream) {
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ id: 'check', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] }))
      return
    }
    const messages = body.messages.map((message: { content: unknown }) =>
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content)).join('\n')
    const tools = (body.tools ?? []).map((tool: { function: { name: string } }) => tool.function.name)
    turns.push({ tools, messages })
    const previewId = [...messages.matchAll(/"previewId"\s*:\s*"([a-f0-9-]+)"/g)].at(-1)?.[1]
    const step = turns.length % 3
    const name = step === 1 ? 'conversation_fork_inspect' : step === 2 && previewId ? 'conversation_fork_request' : undefined
    const args = name === 'conversation_fork_request' ? { previewId, action: 'merge' } : {}
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const emit = (delta: object, finish_reason: string | null) => response.write('data: ' + JSON.stringify({
      id: 'fork-' + turns.length, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }],
    }) + '\n\n')
    emit(name ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call-' + turns.length, type: 'function',
      function: { name, arguments: JSON.stringify(args) } }] } : { role: 'assistant',
        content: messages.includes('"status":"merged"') ? 'Merge completed.' : 'Fork tool result received.' }, null)
    emit({}, name ? 'tool_calls' : 'stop')
    response.end('data: [DONE]\n\n')
  })
  return { turns, server }
}

test.skip(!binary, 'Requires the explicitly selected local Codex CLI')
test('native fork through desktop IPC restores the selected history, reviews a commit and returns a draft', async () => {
  test.setTimeout(90_000)
  const f = await hookCliFixture()
  const janus = janusFixture()
  await new Promise<void>(resolve => janus.server.listen(0, '127.0.0.1', resolve))
  const cwd = await realpath(f.cwd)
  const git = (path: string, ...args: string[]) => execFileSync('git', args, { cwd: path, encoding: 'utf8' }).trim()
  let app: ElectronApplication | undefined
  try {
    git(cwd, 'init', '-q', '-b', 'main')
    git(cwd, 'config', 'user.name', 'Fixture')
    git(cwd, 'config', 'user.email', 'fixture@local')
    await writeFile(join(cwd, 'README.md'), 'Original\n')
    git(cwd, 'add', 'README.md')
    git(cwd, 'commit', '-qm', 'initial')
    await writeFile(join(f.env.CODEX_HOME!, 'config.toml'), [
      'model="probe"', 'model_provider="local"', 'check_for_update_on_startup=false',
      '[model_providers.local]', 'name="Fixture"', `base_url="${f.url}/v1"`, 'wire_api="responses"', 'requires_openai_auth=false',
      `[projects.${JSON.stringify(cwd)}]`, 'trust_level="trusted"', '[analytics]', 'enabled=false', '[feedback]', 'enabled=false',
    ].join('\n'))
    const env = { ...f.env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', GIT_ALLOW_PROTOCOL: 'file',
      PATH: dirname(binary!) + delimiter + f.env.PATH, JANUSX_KNOWLEDGE_ROOT: join(f.root, 'knowledge') }
    app = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'),
      '--user-data-dir=' + join(f.root, 'profile')], env })
    const page = await app.firstWindow()
    await seedIntroducedLearning(page)
    await page.waitForLoadState('domcontentloaded')
    const workspaceId = await page.evaluate(async cwd => {
      await window.electron.system.setLanguage('en')
      const workspace = await window.electron.workspace.create({ name: 'Fork workspace', path: cwd })
      await window.electron.workspace.load(workspace.id)
      return workspace.id
    }, cwd)
    await page.evaluate(async baseURL => {
      const saved = await window.electron.llm.saveTerminalProvider('janus', { id: 'openai-compatible', name: 'Local fork fixture',
        authType: 'api-key' as never, enabled: true, apiKey: 'fixture-key', baseURL, modelId: 'fixture-model', models: ['fixture-model'],
        extra: { protocol: 'chat-completions', chatModelLimits: { 'fixture-model': { contextWindow: 128000, maxOutputTokens: 4096 } } } })
      if (!saved.success) throw new Error(saved.error)
      await window.electron.llm.setTerminalDefault('janus', 'openai-compatible')
    }, 'http://127.0.0.1:' + (janus.server.address() as { port: number }).port + '/v1')
    await page.reload()
    const original = 'original-fork-test'
    await expect(page.getByRole('button', { name: /Run · Fork workspace/ }).first()).toBeVisible({ timeout: 15000 })
    await page.evaluate(async config => {
      await window.electron.terminal.create({ ...config, preset: 'codex', conversationEnabled: true, initialView: 'conversation',
        cols: 120, rows: 38 })
    }, { cwd, id: original, workspaceId, shell: process.platform === 'win32' ? 'powershell.exe' : process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash' })
    const state = (id: string) => page.evaluate(id => window.electron.terminal.conversation(id), id)
    const ready = async (id: string) => {
      await expect.poll(async () => {
        const snapshot = await state(id)
        const startup = snapshot?.startup
        if (snapshot && startup?.status === 'pending' && (startup.kind === 'hooks' || startup.kind === 'trust')) {
          // Only authorize our disposable local fixture and its own linked worktree.
          await page.evaluate(({ id, startupId, controlEpoch }) => window.electron.terminal.conversationCommand(id,
            { type: 'startup', startupId, action: 'trust', controlEpoch }), { id, startupId: startup.id, controlEpoch: snapshot.controlEpoch })
        }
        return snapshot?.connection
      }, { timeout: 22000 }).toBe('ready')
    }
    const send = async (id: string, text: string) => {
      const previous = (await state(id))!
      await page.evaluate(({ id, text, controlEpoch }) => window.electron.terminal.conversationCommand(id,
        { type: 'send', commandId: text, text, controlEpoch }), { id, text, controlEpoch: previous.controlEpoch })
      await expect.poll(async () => {
        const next = await state(id)
        return !next?.turnId && next?.items.filter(i => i.type === 'agentMessage' && i.status === 'completed').length
      }, { timeout: 12000 }).toBeGreaterThan(previous.items.filter(i => i.type === 'agentMessage').length)
    }
    await ready(original)
    await send(original, 'FORK_START')
    await send(original, 'LATER_MAIN_ONLY')
    const parent = page.locator('[data-agent-session="' + original + '"]')
    await parent.getByRole('button', { name: 'Fork from this reply' }).first().click({ timeout: 8000 })
    const dialog = page.getByRole('dialog', { name: 'Create a fork' })
    await dialog.getByLabel('Fork name').fill('Desktop fork')
    await dialog.getByRole('button', { name: /Separate worktree/ }).click()
    await dialog.getByRole('button', { name: 'Create and open' }).click()
    await expect(dialog).toHaveCount(0, { timeout: 15000 })
    const childPane = page.locator('[data-agent-session]:not([data-agent-session="' + original + '"]):visible').first()
    const id = (await childPane.getAttribute('data-agent-session'))!
    expect(id).not.toBe(original)
    await ready(id)
    await expect.poll(async () => (await state(id))?.items.some(item => item.text.includes('FORK_START'))).toBe(true)
    const child = (await state(id))!
    expect(JSON.stringify(child.items)).not.toContain('LATER_MAIN_ONLY')
    const family = await page.evaluate(owner => window.electron.terminal.fork!({ action: 'family', owner }),
      { terminalId: id, threadId: child.threadId!, controlEpoch: child.controlEpoch })
    expect(family.parent?.terminalId).toBe(original)
    expect(family.current.title).toBe('Desktop fork')
    expect(family.current.cwd).not.toBe(cwd)
    expect(family.current.fork?.checkout?.targetBranch).toBe('main')
    expect(family.current.fork?.sourceReply?.excerpt).toContain('OK')
    await send(id, 'CHILD_WORK')
    expect(f.responseRequests.at(-1)?.input).toContain('FORK_START')
    expect(f.responseRequests.at(-1)?.input).not.toContain('LATER_MAIN_ONLY')
    const branch = family.current.cwd
    await writeFile(join(branch, 'feature.txt'), 'Branch result\n')
    git(branch, 'add', 'feature.txt')
    git(branch, 'commit', '-qm', 'branch result')
    await childPane.getByRole('button', { name: 'Review forks' }).click()
    const review = page.locator('[data-pane-region="tools"]').getByRole('region', { name: 'Review forks' })
    await expect(review).toBeVisible()
    await expect(childPane).toBeVisible()
    await expect(page.getByRole('dialog', { name: 'Review forks' })).toHaveCount(0)
    await page.locator('button[data-tools-toggle][aria-expanded=true]').first().click()
    await expect(review).not.toBeInViewport()
    await page.locator('button[data-id="tool-menu"]').click()
    await page.locator('[role="menuitem"][data-id="fork-review"]').click()
    await expect(review).toBeInViewport()
    await expect(review).toHaveCount(1)
    await review.getByRole('button', { name: /Code changes/ }).click()
    await review.getByRole('button', { name: /feature.txt/ }).click()
    await expect(review.locator('pre')).toContainText('+Branch result')
    await review.getByRole('button', { name: 'Merge into original' }).click()
    await review.getByRole('button', { name: 'Confirm merge' }).click()
    await expect(review).toContainText('Merged into the original branch')
    expect(await readFile(join(cwd, 'feature.txt'), 'utf8')).toBe('Branch result\n')
    // A second change is handled by Janus with the very same checkout and a real human gate.
    const before = git(cwd, 'rev-parse', 'HEAD')
    await writeFile(join(branch, 'feature.txt'), 'Reviewed by Janus\n')
    git(branch, 'commit', '-qam', 'follow-up')
    await review.getByRole('button', { name: 'Refresh review' }).click()
    await review.getByRole('button', { name: 'Ask Janus' }).click()
    const composer = page.locator('.janus-chat-input')
    await expect(composer).toHaveValue(/merge the fork branch/)
    expect(janus.turns).toHaveLength(0)
    await composer.press('Enter')
    await expect.poll(() => janus.turns.length, { timeout: 12000 }).toBeGreaterThan(0)
    expect(janus.turns[0].tools).toEqual(expect.arrayContaining(['conversation_fork_inspect', 'conversation_fork_request']))
    expect(janus.turns[0].tools).not.toContain('command_run')
    const gate = page.locator('.janus-question-gate')
    await expect(gate).toContainText(git(branch, 'rev-parse', 'HEAD').slice(0, 12), { timeout: 10000 })
    await expect(gate).toContainText(before.slice(0, 12))
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(before)
    await gate.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.locator('.janus-chat')).toContainText('Fork tool result received.')
    expect(janus.turns.at(-1)?.messages).toContain('"status":"cancelled"')
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(before)
    expect(await readFile(join(cwd, 'feature.txt'), 'utf8')).toBe('Branch result\n')
    // A direct chat request must obtain a fresh preview and a new confirmation.
    await composer.fill('Please merge this fork into the original branch.')
    await composer.press('Enter')
    await expect(gate).toContainText(git(branch, 'rev-parse', 'HEAD').slice(0, 12), { timeout: 10000 })
    expect(git(cwd, 'rev-parse', 'HEAD')).toBe(before)
    await gate.getByRole('button', { name: 'Cancel' }).focus()
    await page.keyboard.press('Tab')
    await expect(gate.getByRole('button', { name: 'Confirm merge' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.janus-chat')).toContainText('Merge completed.')
    expect(janus.turns.at(-1)?.messages).toContain('"status":"merged"')
    expect(await readFile(join(cwd, 'feature.txt'), 'utf8')).toBe('Reviewed by Janus\n')
    await page.keyboard.press('Escape')
    await expect(review.getByRole('button', { name: 'Merge into original' })).toBeDisabled()
    await review.getByRole('button', { name: 'Bring back findings' }).click()
    await review.getByLabel('Text to bring back').fill('Adopt the reviewed approach.')
    const calls = f.responseRequests.length
    await review.getByRole('button', { name: 'Add to original draft' }).click()
    await expect(parent.getByRole('combobox').first()).toContainText('Adopt the reviewed approach.')
    expect(f.responseRequests).toHaveLength(calls)
    // A closed branch is still reviewable and can be resumed from the parent.
    await page.evaluate(id => window.electron.terminal.kill(id), id)
    const parentState = (await state(original))!
    const owner = { terminalId: original, threadId: parentState.threadId!, controlEpoch: parentState.controlEpoch }
    const afterClose = await page.evaluate(({ owner, sessionId }) =>
      window.electron.terminal.fork!({ action: 'review', owner, sessionId }), { owner, sessionId: family.current.id })
    expect(afterClose.answers[0]?.text).toContain('OK')
    const reopened = await page.evaluate(({ owner, sessionId }) =>
      window.electron.terminal.fork!({ action: 'open', owner, sessionId }), { owner, sessionId: family.current.id })
    expect(reopened.terminalId).not.toBe(id)
    expect(reopened.threadId).toBe(child.threadId)
    await ready(reopened.terminalId)
    await expect.poll(async () => (await state(reopened.terminalId))?.items.some(item => item.text.includes('CHILD_WORK'))).toBe(true)
    expect(f.responseRequests).toHaveLength(calls)

    // Promote an actual ephemeral side chat. The user keeps their original
    // draft, while only the new persistent session inherits the side exchange.
    const question = 'SIDE_PATH'
    const answer = await page.evaluate(({ owner, question }) => window.electron.terminal.sideChat!({
      type: 'ask', owner, requestId: 'side-qa', text: question,
    }), { owner, question })
    expect(answer?.status).toBe('done')
    const callsAfterSide = f.responseRequests.length
    const promoted = await page.evaluate(owner => window.electron.terminal.fork!({
      action: 'create', owner, point: { kind: 'side', requestId: 'side-qa' }, name: 'Side fork',
    }), owner)
    await ready(promoted.terminalId)
    expect(promoted.cwd).toBe(cwd)
    expect(promoted.threadId).not.toBe(owner.threadId)
    const sideReview = await page.evaluate(({ owner, sessionId }) =>
      window.electron.terminal.fork!({ action: 'review', owner, sessionId }), { owner, sessionId: promoted.sessionId })
    expect(sideReview.quotes).toEqual([{ question, answer: answer!.text }])
    expect(sideReview.origin?.threadId).toBe(owner.threadId)
    expect(sideReview.git).toBeUndefined()
    expect(f.responseRequests).toHaveLength(callsAfterSide)
    await send(promoted.terminalId, 'AFTER_PROMOTION')
    const input = f.responseRequests.at(-1)?.input
    expect(input).toContain(question)
    expect(input).toContain('LATER_MAIN_ONLY')
    expect(input).not.toContain('CHILD_WORK')
    expect(JSON.stringify((await state(original))!.items)).not.toContain(question)
  } finally {
    janus.server.closeAllConnections()
    janus.server.close()
    await app?.close().catch(() => {})
    await f.close()
    await rm(f.root, { force: true, recursive: true, maxRetries: 3 })
  }
})
