// weave:workbench-conversation-agent-monitor
import { mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join, resolve } from 'node:path'
import { electron, expect, test, type ElectronApplication } from './fixtures/desktop-test'
import { seedIntroducedLearning } from './desktop-test-env'
import { hookCliFixture } from '../helpers/hook-cli-fixture'
import { nativeConversationFixture } from '../helpers/native-conversation-fixture'
import { agyChildFixture, dshChildFixture, openCodeChildFixture } from '../helpers/native-subagent-fixture'
import { claudeConversationFixture } from '../helpers/claude-conversation-fixture'

type Preset = 'codex' | 'opencode' | 'claude' | 'dsh' | 'agy' | 'pi'
async function launch(preset: Preset, binary: string, f: { env: NodeJS.ProcessEnv; root: string }) {
  const dir = join(f.root, 'profile', 'janusx')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'config.json'), JSON.stringify({ registeredCLIs: [{ id: preset === 'claude' ? 'claude-code' : preset, command: binary }] }))
  const env = { ...f.env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', GIT_ALLOW_PROTOCOL: 'file',
    PATH: dirname(binary) + delimiter + f.env.PATH, JANUSX_KNOWLEDGE_ROOT: join(f.root, 'knowledge') }
  return electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? 'out/main/index.js'),
    '--user-data-dir=' + join(f.root, 'profile')], env })
}

async function start(app: ElectronApplication, preset: Preset, cwd: string) {
  const page = await app.firstWindow()
  await seedIntroducedLearning(page)
  await page.waitForLoadState('domcontentloaded')
  const workspaceId = await page.evaluate(async cwd => {
    await window.electron.system.setLanguage('zh-CN')
    const workspace = await window.electron.workspace.create({ name: '登录体验', path: cwd })
    await window.electron.workspace.load(workspace.id)
    return workspace.id
  }, cwd)
  await page.reload()
  await expect(page.getByRole('button', { name: /登录体验/ }).first()).toBeVisible({ timeout: 15000 })
  const id = 'native-children'
  await page.evaluate(async config => {
    await window.electron.terminal.create({ ...config, conversationEnabled: true, initialView: 'conversation',
      cols: 120, rows: 38 })
  }, { cwd, id, workspaceId, preset, shell: process.platform === 'win32' ? 'powershell.exe' : process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash' })
  const state = () => page.evaluate(id => window.electron.terminal.conversation(id), id)
  await expect.poll(async () => {
    const snapshot = await state()
    const startup = snapshot?.startup
    if (snapshot && startup?.status === 'pending' && (startup.kind === 'hooks' || startup.kind === 'trust')) {
      // This process only owns the disposable fixture workspace and home.
      await page.evaluate(({ id, startupId, controlEpoch }) => window.electron.terminal.conversationCommand(id,
        { type: 'startup', startupId, action: 'trust', controlEpoch }), { id, startupId: startup.id, controlEpoch: snapshot.controlEpoch })
    }
    return snapshot?.connection
  }, { timeout: 22000 }).toBe('ready')
  const original = (await state())!.threadId
  const pane = page.locator('[data-agent-session="' + id + '"]')
  const prompt = pane.locator('[data-conversation-input]').first()
  return { page, state, pane, prompt, original }
}

const binary = process.env.JANUSX_TEST_CODEX_BIN
test('native child runs, receives a steer and continues from the same desktop conversation card', async () => {
  test.skip(!binary, 'Requires the explicitly selected local Codex CLI')
  let release!: () => void
  const mainTask = '修复登录失败后无法重试的问题，并补充回归测试。'
  const tasks = ['检查登录表单的重试交互', '补充会话过期和网络超时的回归测试']
  const steer = '也请检查连续点击两次的情况。'
  const followup = '网络恢复后，用户需要重新填写表单吗？'
  const f = await hookCliFixture({ codexSubagentProbe: {
    tasks, gate: new Promise<void>(resolve => { release = resolve }),
    steps: ['复现登录失败', '修复重试逻辑并补充测试', '检查完整登录流程'],
    reply: input => input.includes(mainTask) ? '我会并行检查表单的重试逻辑和会话过期的测试用例。'
      : input.includes(followup) ? '不需要。保留已填写的内容，用户可以直接点击重试。'
        : input.includes(steer) ? '连续点击只应发出一次请求。我会同时检查按钮禁用和恢复的时机。'
          : input.includes(tasks[0]) ? '请求失败时，重试按钮没有恢复为可用状态。' : '已检查会话过期和网络超时的场景。',
  } })
  const cwd = await realpath(f.cwd)
  let app: ElectronApplication | undefined
  try {
    await writeFile(join(f.env.CODEX_HOME!, 'config.toml'), [
      'model="probe"', 'model_provider="local"', 'check_for_update_on_startup=false',
      '[model_providers.local]', 'name="Fixture"', `base_url="${f.url}/v1"`, 'wire_api="responses"', 'requires_openai_auth=false',
      `[projects.${JSON.stringify(cwd)}]`, 'trust_level="trusted"', '[analytics]', 'enabled=false', '[feedback]', 'enabled=false',
    ].join('\n'))
    app = await launch('codex', binary!, f)
    const { page, state, pane, prompt, original } = await start(app, 'codex', cwd)
    await prompt.fill(mainTask)
    await prompt.press('Enter')
    const card = pane.locator('[data-turn-plan]')
    await expect(card.getByRole('button', { name: '执行计划', exact: true })).toBeVisible()
    await card.getByRole('button', { name: '子智能体', exact: true }).click()
    await expect(card.locator('[data-subagent]')).toHaveCount(2)
    await expect(card.locator('[data-current=true]')).toHaveCount(2)
    const tabs = card.locator('button[aria-pressed]')
    await expect.poll(() => tabs.evaluateAll(buttons => new Set(buttons.map(b => getComputedStyle(b).color)).size)).toBe(2)
    await expect.poll(async () => (await state())?.turnId).toBeNull()
    const row = card.locator('[data-subagent]').filter({ hasText: tasks[0] })
    await page.mouse.move(0, 0)
    await pane.screenshot({ path: 'artifacts/native-children-dev/desktop-card.png', animations: 'disabled' })
    await prompt.fill('还要检查移动端。')
    await row.click()
    const child = pane.locator('[data-subagent-thread]')
    const direct = child.getByRole('textbox')
    await expect(direct).toHaveAttribute('aria-disabled', 'false')
    await expect(child.locator('[data-user-message]').first()).toContainText(tasks[0])
    await direct.fill(steer)
    await direct.press('Enter')
    await expect(child).toContainText('子智能体已接收消息')
    release()
    await expect(child.locator('[data-user-message]').last()).toContainText(steer)
    await expect(child.locator('header')).toContainText('已完成')
    await direct.fill(followup)
    await child.getByRole('button', { name: '发送', exact: true }).click()
    await expect(child.locator('[data-user-message]').last()).toContainText(followup)
    await expect(child.locator('header')).toContainText('已完成')
    await expect(child).toContainText('保留已填写的内容')
    const transcript = await child.innerText()
    expect(transcript.indexOf(steer)).toBeLessThan(transcript.indexOf('连续点击只应发出一次请求'))
    await direct.fill('请确认重试时会清除旧的错误提示。')
    await expect.poll(() => child.locator('button[type="submit"]').evaluate(button =>
      getComputedStyle(button.querySelector('svg')!).stroke !== getComputedStyle(button).backgroundColor)).toBe(true)
    await expect(child.getByText('加载较新内容')).toHaveCount(0)
    await pane.screenshot({ path: 'artifacts/native-children-dev/desktop-reader.png', animations: 'disabled' })
    await child.getByRole('button', { name: '切换同轮子智能体' }).click()
    await page.getByRole('option', { name: tasks[1] }).click()
    await expect(child.locator('[data-user-message]')).toHaveCount(1)
    await expect(child.locator('[data-user-message]')).toContainText(tasks[1])
    await expect(direct).toBeEmpty()
    await child.getByRole('button', { name: '返回主会话' }).click()
    await expect(prompt).toHaveText('还要检查移动端。')
    await expect(card).toContainText('已完成 2 / 2')
    await expect(row).toBeFocused()
    const root = await state()
    expect(root?.threadId).toBe(original)
    expect(root?.items.filter(item => item.type === 'userMessage').map(item => item.text)).toEqual([mainTask])
    await page.screenshot({ path: 'artifacts/native-children-dev/desktop.png' })
  } finally {
    release()
    await app?.close()
    await f.close()
    await rm(f.root, { recursive: true, force: true, maxRetries: 3 })
  }
})

for (const [engine, command, task, initial, follow, answer] of [
  ['opencode', process.env.JANUSX_TEST_OPENCODE_BIN, 'NATIVE_DELEGATE', 'NATIVE_LIVE', 'NATIVE_FOLLOW', 'First NATIVE_FOLLOW final'],
  ['claude', process.env.JANUSX_TEST_CLAUDE_BIN, 'CC_DELEGATE', 'CC_STAGES', 'CC_FOLLOW', 'First CC_FOLLOW final'],
  ['dsh', process.env.JANUSX_TEST_DSH_BIN, 'NATIVE_DELEGATE', 'NATIVE_LIVE', 'NATIVE_FOLLOW', 'Answer NATIVE_FOLLOW'],
  ['agy', process.env.JANUSX_TEST_AGY_CLI, 'NATIVE_DELEGATE', 'NATIVE_LIVE', 'DIRECT_FOLLOW', 'Child follow-up done'],
] as const) {
  test(engine + ' opens and follows up with the real child in the desktop reader', async () => {
    test.skip(!command || engine === 'claude' && !['darwin', 'win32'].includes(process.platform), 'Requires an explicitly selected CLI')
    test.setTimeout(90_000)
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const f = engine === 'opencode' ? await openCodeChildFixture() : engine === 'agy' ? await agyChildFixture() :
      engine === 'dsh' ? await dshChildFixture(command!) : await claudeConversationFixture(gate)
    if ('release' in f) release = f.release
    const cwd = await realpath(f.cwd)
    let app: ElectronApplication | undefined
    try {
      if (engine === 'claude') {
        f.env.ANTHROPIC_MODEL = 'claude-sonnet-4-6'
        await writeFile(join(f.config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark',
          customApiKeyResponses: { approved: ['local-fixture-only'], rejected: [] }, projects: { [cwd.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }))
      }
      app = await launch(engine, command!, f)
      const { pane, state, prompt, original } = await start(app, engine, cwd)
      await prompt.fill(task)
      await prompt.press('Enter')
      const card = pane.locator('[data-turn-plan]')
      await expect(card).toContainText('子智能体', { timeout: 20_000 })
      const collapsed = card.locator('button[aria-expanded="false"]')
      if (await collapsed.count()) await collapsed.click()
      await card.locator('[data-subagent]').first().click()
      const child = pane.locator('[data-subagent-thread]')
      await expect(child.locator('[data-user-message]').first()).toContainText(initial, { timeout: 15_000 })
      release()
      await expect(child.locator('header')).toContainText('已完成', { timeout: 20_000 })
      await expect(child.getByRole('textbox')).toHaveAttribute('aria-disabled', 'false')
      await child.getByRole('textbox').fill(follow)
      await child.getByRole('textbox').press('Enter')
      await expect(child).toContainText('子智能体已接收消息')
      await expect(child).toContainText(answer, { timeout: 20_000 })
      await pane.screenshot({ path: 'artifacts/native-children-dev/desktop-' + engine + '.png', animations: 'disabled' })
      await child.getByRole('button', { name: '返回主会话' }).click()
      expect((await state())?.threadId).toBe(original)
      expect((await state())?.items.filter(item => item.type === 'userMessage').map(item => item.text)).toEqual([task])
    } finally {
      release()
      await app?.close()
      await f.close()
      await rm(f.root, { recursive: true, force: true, maxRetries: 5 })
    }
  })
}

test('Pi keeps normal input working and has no synthetic child rows', async () => {
  const command = process.env.JANUSX_TEST_PI_BIN
  test.skip(!command, 'Requires the explicitly selected Pi CLI')
  const f = await nativeConversationFixture()
  let app: ElectronApplication | undefined
  try {
    await writeFile(join(f.config, 'models.json'), JSON.stringify({ providers: {
      fixture: { baseUrl: f.url, api: 'openai-completions', apiKey: 'fixture', models: [{ id: 'fixture', contextWindow: 32000, maxTokens: 1000 }] },
    } }))
    await writeFile(join(f.config, 'settings.json'), JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'fixture' }))
    app = await launch('pi', command!, f)
    const { pane, state, prompt } = await start(app, 'pi', await realpath(f.cwd))
    await prompt.fill('NATIVE_DELEGATE')
    await prompt.press('Enter')
    await expect(pane).toContainText('First NATIVE_DELEGATE final', { timeout: 20_000 })
    await expect(pane.locator('[data-turn-plan], [data-subagent], [data-subagent-thread]')).toHaveCount(0)
    expect((await state())?.subagents).toBeUndefined()
  } finally {
    await app?.close()
    f.close()
    await rm(f.root, { recursive: true, force: true, maxRetries: 5 })
  }
})

