import { enableSuperAgentPlugin } from './superagent-plugin'
import { electron, expect, test, type ElectronApplication, type Page } from './fixtures/desktop-test'
import { randomUUID } from 'node:crypto'
import { fixtureWorkerReport } from '../helpers/worker-report'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:http'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join, resolve } from 'node:path'
import { controlledGit } from '../../src/main/git/controlled-worktree'
import { hookCliFixture } from '../helpers/hook-cli-fixture'
import { seedIntroducedLearning } from './desktop-test-env'

async function openToolTab(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name: 'Choose a tool to open', exact: true }).click()
  await page.getByRole('menuitem', { name, exact: true }).click()
}

async function openWorkers(page: Page) {
  const toggle = page.locator('#superagent-workers-toggle')
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
}

function releaseDesktopPipes(application: ElectronApplication) {
  // macOS Crashpad can inherit the output pipes after the isolated Electron process exits.
  const child = application.process()
  child.once('exit', () => { child.stderr?.destroy(); child.stdout?.destroy() })
}

test.skip(!process.env.JANUS_SUPERAGENT_CODEX_BINARY || !(process.platform === 'win32' || process.platform === 'darwin' && process.arch === 'arm64'), 'Requires the explicitly selected local Codex binary')

test('Island starts the shared workspace in the light theme without starting work', async () => {
  const cli = await hookCliFixture()
  let application: ElectronApplication | undefined
  let startup = ''
  try {
    application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), `--user-data-dir=${join(cli.root, 'profile')}`],
      env: { ...cli.env, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(cli.root, 'knowledge') } })
    releaseDesktopPipes(application)
    application.process().stderr?.on('data', data => { startup = (startup + data.toString()).slice(-12000) })
    application.process().stdout?.on('data', data => { startup = (startup + data.toString()).slice(-12000) })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow().catch(error => { throw new Error(`${String(error)}\n${startup}`) })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1800, 1000))
    await page.waitForFunction(() => Boolean(window.electron?.superAgent))
    const workspaceId = await page.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      await window.electron.theme.update('white')
      const workspace = await window.electron.workspace.create({ name: 'Island launch fixture', path })
      await window.electron.workspace.load(workspace.id)
      return workspace.id
    }, cli.cwd)
    await page.reload()
    await page.locator('.ws').filter({ hasText: 'Island launch fixture' }).first().click()
    await enableSuperAgentPlugin(application, page)
    await page.locator('.janus-island').dblclick()
    await page.locator('.janus-island-shell').getByRole('button', { name: 'Super Agent', exact: true }).click()
    const surface = page.locator('[data-superagent-workspace]')
    const toolbar = page.locator('[data-superagent-toolbar]')
    await expect(surface).toBeVisible()
    await expect(surface).toHaveCount(1)
    await expect(toolbar.getByRole('combobox', { name: 'Agent mode (next message)' })).toHaveCount(0)
    await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-stage', 'collapsed')
    const prompt = surface.locator('[data-conversation-input]')
    await prompt.fill('Keep this draft while toggling the terminal launcher')
    await openToolTab(page, /Git/i)
    const git = page.locator('[data-tab-id*="extension:janusx.git/panel"]')
    await expect(git).toHaveAttribute('aria-selected', 'true')
    const agentTab = page.getByRole('tab', { name: 'SuperAgent', exact: true })
    await agentTab.click()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    const workerToggle = toolbar.locator('#superagent-workers-toggle')
    const workers = surface.locator('#superagent-workers')
    await workerToggle.click()
    await expect(workers).toBeVisible()
    await expect(git).toBeVisible()
    await expect(surface.locator('[data-worker-panel-header]')).toBeVisible()
    await expect(page.locator('#right-tool-panel [data-rail-tool="workers"]')).toHaveCount(0)
    await git.click()
    await expect(workers).toBeHidden()
    await agentTab.click()
    await expect(workers).toBeVisible()
    await toolbar.getByRole('button', { name: 'Show terminals', exact: true }).click()
    await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toBeVisible()
    await toolbar.getByRole('button', { name: 'Hide terminal launcher', exact: true }).click()
    await expect(page.locator('[data-pane-region="project"]')).not.toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    await expect(prompt).toBeFocused()
    await toolbar.getByRole('button', { name: 'Show terminals', exact: true }).click()
    await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toBeVisible()
    const toggle = page.locator('.workbench-titlebar [data-tools-toggle]')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const run = (await page.locator('.workbench-titlebar [data-id="run-project"]').boundingBox())!
    const visibility = (await toggle.boundingBox())!
    const chooser = (await page.getByRole('button', { name: 'Choose a tool to open', exact: true }).boundingBox())!
    expect(run.x + run.width).toBeLessThanOrEqual(chooser.x)
    expect(chooser.x + chooser.width).toBeLessThanOrEqual(visibility.x)
    await expect(workerToggle).toHaveAccessibleName('Hide Workers')
    await expect(workerToggle).toHaveCount(1)
    await workerToggle.click()
    await expect(surface).toBeVisible()
    await expect(workers).not.toBeVisible()
    await openWorkers(page)
    await toggle.click()
    await expect(surface).not.toBeVisible()
    await expect(workerToggle).toBeHidden()
    await expect(workers).toBeHidden()
    await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toBeVisible()
    await toggle.click()
    await expect(surface).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    await expect(page.getByRole('button', { name: 'Hide Workers', exact: true })).toHaveAttribute('aria-expanded', 'true')
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 850))
    await expect(surface.locator('[data-worker-layout]')).toHaveAttribute('data-compact', 'true')
    await openWorkers(page)
    await expect(workers).toBeVisible()
    await expect(prompt).toBeHidden()
    await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toBeVisible()
    await workerToggle.click()
    await expect(workers).toBeHidden()
    await expect(prompt).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1800, 1000))
    await expect(surface.locator('[data-worker-layout]')).toHaveAttribute('data-compact', 'false')
    await expect(page.getByRole('button', { name: 'Hide Workers', exact: true })).toHaveAttribute('aria-expanded', 'true')
    const mountedSurface = await surface.elementHandle()
    const tools = page.locator('[data-pane-region="tools"]')
    const launcher = page.getByRole('button', { name: 'Choose a tool to open', exact: true })
    await openToolTab(page, 'Open the workspace browser')
    // The isolated official SuperAgent package has no bundled Design plugin.
    // The built-in Git tab and browser exercise the same multi-tab strip.
    const secondary = process.env.JANUSX_LOCAL_PLUGIN_DIRECTORY ? 'Git' : 'Design'
    if (secondary === 'Design') await openToolTab(page, secondary)
    const strip = tools.locator('[data-tab-strip]')
    const divider = page.getByRole('separator', { name: 'Resize project and tools' })
    await divider.press('End')
    const fullyVisible = () => strip.evaluate(el => [...el.querySelectorAll('[data-tab-id]')].every(tab => {
      const rect = tab.getBoundingClientRect()
      const viewport = el.getBoundingClientRect()
      return rect.width > 0 && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1
    }))

    for (const name of ['Browser', secondary, 'SuperAgent']) {
      const tab = strip.getByRole('tab', { name, exact: true })
      await tab.click()
      await expect(tab).toHaveAttribute('aria-selected', 'true')
      await expect.poll(fullyVisible).toBe(true)
    }
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    await page.screenshot({ animations: 'disabled', path: test.info().outputPath('three-open-tools.png') })
    await divider.press('Home')
    await launcher.click()
    await page.getByRole('menuitem', { name: 'Open a Markdown document', exact: true }).click()
    await expect(workers).toBeHidden()
    const markdown = tools.locator('[data-tab-id="markdown:global-markdown"]')
    await expect(markdown).toBeVisible()
    const janus = tools.getByRole('tab', { name: 'SuperAgent', exact: true })
    await janus.click()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    const source = (await janus.boundingBox())!
    const destination = (await tools.locator('[data-pane-id]').boundingBox())!
    const startX = source.x + source.width / 3
    const startY = source.y + source.height / 2
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    try {
      await page.mouse.move(startX + 12, startY)
      await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height - 35, { steps: 8 })
      await expect(page.locator('[data-tab-drag-hint]')).toHaveAttribute('data-zone', 'bottom')
    } finally {
      await page.mouse.up()
    }
    const panes = tools.locator('[data-pane-id]')
    await expect(panes).toHaveCount(2)
    await expect(panes.first().locator('[data-tab-id="markdown:global-markdown"]')).toBeVisible()
    await expect(panes.last().locator('[data-tab-id="superagent"]')).toBeVisible()
    await expect(panes.last().locator('[data-superagent-toolbar] #superagent-workers-toggle')).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    expect(await mountedSurface?.evaluate(element => element.isConnected)).toBe(true)
    const snapshot = await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)
    expect(snapshot.works).toHaveLength(0)
    await mkdir('artifacts/superagent-p7', { recursive: true })
    await page.screenshot({ path: 'artifacts/superagent-p7/desktop-light.png' })
    await mkdir('artifacts/superagent-controls', { recursive: true })
    await panes.last().screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/light-expanded.png' })
  } finally {
    await mkdir('artifacts/superagent-migration', { recursive: true })
    await writeFile('artifacts/superagent-migration/desktop-startup.log', startup)
    if (application?.process().pid && application.process().exitCode === null) {
      if (process.platform === 'win32') await promisify(execFile)('taskkill', ['/PID', String(application.process().pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined)
      else await application.close()
    }
    await cli.close()
  }
})

// Real desktop scheduler, native CLI and tool transport. Only the two model
// endpoints are scripted. Release each reply explicitly to observe the handoff.
const releaseSteps = [
  { key: 'hero', title: '首页视觉改版', goal: '调整主标题的左对齐样式。', summary: '主标题已左对齐，保留原有字重。',
    command: 'echo ".hero { text-align: left; }" > hero.css', dependencies: [] },
  { key: 'image', title: '首屏加载优化', goal: '只为首张封面设置高优先级。', summary: '首张封面已提高加载优先级。',
    command: 'echo "<img fetchpriority=high alt=Alpine>" > index.html', dependencies: [] },
  { key: 'review', title: '发布前验收', goal: '核对样式和首图加载策略。', summary: '标题样式和首图优先级均已核对。',
    command: 'cat hero.css index.html', dependencies: ['hero', 'image'] },
]

function nativeRelease() {
  const started = new Set<string>()
  const steps = releaseSteps.map(row => {
    let resume!: () => void
    const wait = new Promise<void>(resolve => { resume = resolve })
    return { ...row, wait, resume, reportId: randomUUID() }
  })
  return {
    started, steps,
    nodes: steps.map(({ key, title, goal, dependencies }) => ({
      key, title, label: title, goal, dependencies, role: dependencies.length ? 'test' : 'develop', workerBackend: 'codex',
    })),
    async reply(input: unknown, name: string | undefined) {
      const prompt = JSON.stringify(input)
      const step = [...steps].reverse().find(row => prompt.includes(row.goal))
      if (!step) throw new Error('Native Worker did not receive the assigned goal')
      started.add(step.key)
      await step.wait
      if (name !== 'exec_command') return { reportId: step.reportId, kind: 'ready', summary: step.summary, report: fixtureWorkerReport(step.summary) }
      if (process.platform !== 'win32') return { cmd: step.command, shell: '/bin/sh', login: false }
      return { cmd: step.key === 'review' ? 'Get-Content hero.css,index.html' : step.command, shell: 'powershell.exe', login: false }
    },
  }
}

async function verifyRelease(page: Page, workspaceId: string, repo: string, release: ReturnType<typeof nativeRelease>) {
  const surface = page.locator('[data-superagent-workspace]')
  await page.locator('[data-superagent-toolbar] #superagent-workers-toggle').waitFor()
  const draft = surface.locator('[data-conversation-input]:visible')
  await draft.fill('首页标题左对齐，优化首图加载。两项并行修改，最后一起验收。')
  await draft.press('Enter')
  const board = surface.locator('[data-superagent-board][data-board-open=true]')
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3, { timeout: 20_000 })
  await expect(board.locator('[data-board-line]')).toHaveCount(2)
  await expect(board.locator('[data-board-count]')).toHaveText('0/3')
  await expect.poll(() => [...release.started].sort(), { timeout: 30_000 }).toEqual(['hero', 'image'])
  await expect(board.locator('[data-board-state=waiting]')).toContainText('发布前验收')
  await expect(surface.locator('#superagent-workers')).not.toBeVisible()
  await draft.fill('窄屏也要能看清主峰。')
  const capture = (phase: string) => page.screenshot({ path: test.info().outputPath('native-board-' + phase + '.png'), animations: 'disabled' })
  await capture('parallel')
  await board.locator('[data-board-limit="2"]').click()
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(2)
  await board.locator('[data-board-limit="2"]').click()
  release.steps[0].resume()
  await expect(board.locator('[data-board-count]')).toHaveText('1/3', { timeout: 25_000 })
  expect(release.started.has('review')).toBe(false)
  await capture('handoff')
  release.steps[1].resume()
  await expect.poll(() => release.started.has('review'), { timeout: 25_000 }).toBe(true)
  await expect(board.locator('[data-board-count]')).toHaveText('2/3')
  await capture('verification')
  release.steps[2].resume()
  await expect(board.locator('[data-board-count]')).toHaveText('3/3', { timeout: 25_000 })
  const [plan] = await page.evaluate(async id => (await window.electron.superAgent.workflows(id)).workflows, workspaceId)
  expect(plan.nodes.map(node => node.state)).toEqual(['done','done','done'])
  expect(plan.nodes[2].dependencies).toEqual(['hero','image'])
  for (const row of release.steps) await expect(board).toContainText(row.summary)
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  expect(await readFile(join(repo, 'hero.css'), 'utf8')).toContain('text-align: left')
  expect(await readFile(join(repo, 'index.html'), 'utf8')).toContain('fetchpriority=high')
  await capture('complete')
  const command = board.locator('[data-board-last-command]').first()
  await expect(command.locator('code')).toBeHidden()
  await command.locator('summary').click()
  await expect(command.locator('code')).toBeVisible()
  await expect(command.locator('code')).toContainText('hero.css')
}

const desktopCases = {
  navigation: 'ordinary chat recalls, continues and stops work; app quit restores history without executing until explicitly continued',
  budget: 'context budget routes long originals once and preserves continuation, stop and restart',
  release: 'native board runs two parallel Workers and waits for both before verification',
}

for (const [scenario, title] of Object.entries(desktopCases)) test(title, async () => {
  const checkNavigation = scenario === 'navigation'
  const release = scenario === 'release' ? nativeRelease() : undefined
  test.setTimeout(300000)
  const cli = await hookCliFixture(), f = { repo: '' }
  f.repo = await realpath(cli.cwd)
  await controlledGit(f.repo, ['init', '-b', 'main'])
  await controlledGit(f.repo, ['config', 'user.name', 'P4 Desktop'])
  await controlledGit(f.repo, ['config', 'user.email', 'p4@example.invalid'])
  await writeFile(join(f.repo, 'baseline.txt'), 'fixture\n')
  await controlledGit(f.repo, ['add', 'baseline.txt']); await controlledGit(f.repo, ['commit', '-m', 'Fixture'])
  let application: ElectronApplication | undefined
  let startup = ''
  const errors: string[] = [], reportId = randomUUID()
  const janusRequests: any[] = [], nativeRequests: any[] = [], steps = new Map<string, number>()
  const janusCalls: unknown[] = []
  const markersByInput = new Map<string, string>(), previousTools = new Map<string, string>()
  // Stay inside the editor's character limit while exceeding the old 8k-token business window.
  const longInput = 'P4_NEW: implement the isolated desktop fixture. ' + '保留需求和来源。'.repeat(3500) + 'P5_DESKTOP_TAIL'
  let workId = '', hold: import('node:http').ServerResponse | undefined
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
      if (req.url?.startsWith('/janus/')) {
        if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'health', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] })); return }
        if (body.tools?.some((tool: any) => (tool.name ?? tool.function?.name) === 'submit_review')) {
          // The scripted provider does not evaluate model quality. Let the host record an unverified review.
          const message = 'This local fixture has no independent review verdict.'
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          const emit = (value: unknown) => res.write('data: ' + JSON.stringify(value) + '\n\n')
          if (req.url.endsWith('/responses')) {
            const item = { type: 'message', id: 'review' }
            emit({ type: 'response.created', response: { id: 'review', created_at: 1, model: 'fixture-model' } })
            emit({ type: 'response.output_item.added', output_index: 0, item })
            emit({ type: 'response.output_text.delta', item_id: item.id, delta: message })
            emit({ type: 'response.output_item.done', output_index: 0, item })
            emit({ type: 'response.completed', response: { usage: { input_tokens: 1, output_tokens: 1 } } })
          } else {
            emit({ id: 'review', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: message }, finish_reason: 'stop' }] })
            res.write('data: [DONE]\n\n')
          }
          res.end(); return
        }
        janusRequests.push(body)
        let context: any, card: any
        const walk = (value: any) => {
          if (typeof value === 'string') {
            const line = value.split('\n').find(line => line.startsWith('Current host input: '))
            if (line) context = JSON.parse(line.slice('Current host input: '.length))
            // Continuations can start in another topic. Recover the real ID from
            // the coordinator's compact work directory, then read its revision.
            if (line) {
              const inline = value.split('\n').find(row => row.startsWith('SuperAgent Inline: '))
              if (inline) walk(JSON.parse(inline.slice('SuperAgent Inline: '.length)))
            }
            try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') walk(parsed) } catch {}
          } else if (Array.isArray(value)) value.forEach(walk)
          else if (value && typeof value === 'object') {
            if (Array.isArray(value.works)) {
              const current = value.works.find((row: { title: string }) => row.title === 'Desktop feature')
              if (current?.id) workId = current.id
            }
            if (value.work?.id && Number.isInteger(value.work.revision)) { card = value; workId = value.work.id }
            Object.values(value).forEach(walk)
          }
        }
        walk(body)
        if (!context?.inputId) throw new Error('The real Janus prompt did not contain its persisted input identity')
        const step = steps.get(context.inputId) ?? 0; steps.set(context.inputId, step + 1)
        const text = JSON.stringify(body.input ?? body.messages)
        // Use the latest user marker, not historical instructions.
        const markers = ['P4_NEW', 'P4_HISTORY', 'P4_CONTINUE', 'P4_GENERAL', 'P4_STOP', 'P6_STOP_ALL']
        const marker = markersByInput.get(context.inputId) ?? markers.map(marker => ({ marker, index: text.lastIndexOf(marker) })).sort((a, b) => b.index - a.index)[0].marker
        markersByInput.set(context.inputId, marker)
        let result: any
        const readResult = (value: any) => {
          if (typeof value === 'string') { try { readResult(JSON.parse(value)) } catch {} }
          else if (Array.isArray(value)) value.forEach(readResult)
          else if (value && typeof value === 'object') {
            if (value.blocked || value.work?.id || (value.resourceId && value.status)) result = value
            else Object.values(value).forEach(readResult)
          }
        }
        const outputs = body.input ? body.input.filter((row: any) => row.type === 'function_call_output') : body.messages.filter((row: any) => row.role === 'tool')
        outputs.forEach(readResult)
        const previous = previousTools.get(context.inputId)
        let name: string | undefined, args: unknown, reply = 'General chat still available'
        if (release) {
          if (!step) {
            name = 'work_plan'
            args = { inputId: context.inputId, key: 'alpine', title: '首页发布', goal: '更新首页并验收', nodes: release.nodes,
              maxRepairRounds: 1, environmentSelection: { mode: 'reuse', path: f.repo, branch: 'main', includeChanges: true } }
          }
          reply = '两项改动并行进行，完成后一起验收。'
        } else if (marker === 'P4_NEW') {
          if (!step || previous === 'work_read_resource') { name = 'work_route'; args = { inputId: context.inputId, action: 'new', key: 'desktop-feature', title: 'Desktop feature', goal: 'Implement the isolated desktop fixture' } }
          reply = 'Desktop feature arranged'
        } else if (marker === 'P4_HISTORY') {
          if (!step) { name = 'work_list'; args = {} }
          reply = 'History only; no work started'
        } else if (marker === 'P4_GENERAL') {
          // The coordinator answers ordinary discussion directly; engineering tools belong to Workers.
        } else if (marker === 'P6_STOP_ALL') {
          if (!step) { name = 'work_route'; args = { inputId: context.inputId, action: 'stop-all', scope: 'workspace' } }
          reply = 'Workspace stop requested'
        } else if (marker === 'P4_CONTINUE' || marker === 'P4_STOP') {
          if (!step) { name = 'work_read'; args = { workId } }
          else if (previous === 'work_read' || previous === 'work_read_resource') {
            if (card?.work.id !== workId) throw new Error('Missing real work card before action')
            name = 'work_route'; args = { inputId: context.inputId, action: marker === 'P4_STOP' ? 'stop' : 'continue', workId, expectedRevision: card.work.revision }
          }
          reply = marker === 'P4_STOP' ? 'Stop requested' : 'Supplement arranged'
        }
        if (name === 'work_route' && ['new', 'continue', 'reopen'].includes((args as { action: string }).action)) {
          args = { ...args as object, context: { goal: 'Create worker-desktop.txt in the isolated desktop fixture',
            constraints: [], backgroundInputIds: [], outcome: { target: 'worker-desktop.txt', acceptance: ['The file contains DESKTOP_WORKER_EDIT'],
              assumptions: [], maxRepairRounds: 0 } } }
        }
        if (previous === 'work_route' && result?.blocked && (result.requiredCard || result.required?.length)) {
          name = result.requiredCard ? 'work_read' : 'work_read_resource'; args = result.requiredCard ?? result.required[0]
        }
        if (name && !body.tools.some((tool: any) => (tool.name ?? tool.function?.name) === name)) throw new Error('Janus tool missing: ' + name)
        janusCalls.push({ inputId: context.inputId, step, marker, name, tools: body.tools.map((tool: any) => tool.name ?? tool.function?.name) })
        if (name) previousTools.set(context.inputId, name)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        const emit = (value: unknown) => res.write(`data: ${JSON.stringify(value)}\n\n`)
        if (req.url?.endsWith('/responses')) {
          emit({ type: 'response.created', response: { id: randomUUID(), created_at: 1, model: 'fixture-model' } })
          const id = randomUUID()
          if (name) {
            const item = { type: 'function_call', id, call_id: id, name, arguments: JSON.stringify(args), status: 'completed' }
            emit({ type: 'response.output_item.added', output_index: 0, item: { ...item, arguments: '' } })
            emit({ type: 'response.function_call_arguments.delta', item_id: id, output_index: 0, delta: item.arguments })
            emit({ type: 'response.output_item.done', output_index: 0, item })
          } else {
            const item = { type: 'message', id }
            emit({ type: 'response.output_item.added', output_index: 0, item })
            emit({ type: 'response.output_text.delta', item_id: id, delta: reply })
            emit({ type: 'response.output_item.done', output_index: 0, item })
          }
          emit({ type: 'response.completed', response: { usage: { input_tokens: 100, output_tokens: 20 } } })
        } else {
          emit({ id: randomUUID(), object: 'chat.completion.chunk', choices: [{ index: 0, delta: name ? { role: 'assistant', tool_calls: [{ index: 0, id: randomUUID(), type: 'function', function: { name, arguments: JSON.stringify(args) } }] } : { role: 'assistant', content: reply }, finish_reason: null }] })
          emit({ id: randomUUID(), object: 'chat.completion.chunk', choices: [{ index: 0, delta: {}, finish_reason: name ? 'tool_calls' : 'stop' }] })
          res.write('data: [DONE]\n\n')
        }
        res.end(); return
      }
      if (!req.url?.includes('responses')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":[]}'); return }
      nativeRequests.push(body)
      const tools = (body.tools ?? []).flatMap((tool: any) => tool.type === 'namespace' ? tool.tools.map((row: any) => ({ ...row, namespace: tool.name })) : [tool])
      const completed = (id: string) => body.input?.some((row: any) => row.call_id === id && row.type === 'function_call_output')
      if (JSON.stringify(body.input).includes('P4_CONTINUE')) { hold = res; return }
      const name = !completed('desktop_edit') ? 'exec_command' : !completed('desktop_report') ? 'report_work' : undefined
      const tool = name && tools.find((row: any) => row.name === name)
      if (name && !tool) throw new Error(`Tool missing: ${name}`)
      const id = name === 'exec_command' ? 'desktop_edit' : 'desktop_report'
      const args = release ? await release.reply(body.input, name) : name === 'exec_command' ? (process.platform === 'win32' ? { cmd: 'Set-Content -LiteralPath worker-desktop.txt -Value DESKTOP_WORKER_EDIT', shell: 'powershell.exe', login: false } : { cmd: 'echo DESKTOP_WORKER_EDIT > worker-desktop.txt', shell: '/bin/sh', login: false })
        : { reportId, kind: 'ready', summary: 'Desktop work ready', report: fixtureWorkerReport('Desktop Worker report: created worker-desktop.txt through the managed native process.') }
      const item = tool ? { id, call_id: id, type: 'function_call', name: tool.name, namespace: tool.namespace, status: 'completed', arguments: JSON.stringify(args) }
        : { id: 'desktop_message', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: 'Done', annotations: [] }] }
      const response = { id: randomUUID(), object: 'response', status: 'completed', model: body.model, output: [item] }
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const emit = (type: string, value: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...value })}\n\n`)
      emit('response.created', { response: { ...response, status: 'in_progress', output: [] } })
      emit('response.output_item.added', { output_index: 0, item }); emit('response.output_item.done', { output_index: 0, item }); emit('response.completed', { response }); res.end()
    } catch (error) { errors.push(String(error)); res.destroy(error as Error) }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    let config = [
      'model="probe"', 'model_provider="local"', 'check_for_update_on_startup=false',
      '[model_providers.local]', 'name="Desktop P4 fixture"', `base_url="http://127.0.0.1:${(server.address() as { port: number }).port}/v1"`, 'wire_api="responses"', 'requires_openai_auth=false',
      `[projects.${JSON.stringify(f.repo)}]`, 'trust_level="trusted"',
    ].join('\n')
    await writeFile(join(cli.env.CODEX_HOME!, 'config.toml'), config)
    const env = { ...cli.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: process.env.JANUSX_LOCAL_PLUGIN_DIRECTORY, NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(cli.root, 'knowledge') }
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
    env[pathKey] = `${dirname(process.env.JANUS_SUPERAGENT_CODEX_BINARY!)}${delimiter}${env[pathKey] ?? ''}`
    application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), `--user-data-dir=${join(cli.root, 'profile')}`], env })
    releaseDesktopPipes(application)
    application.process().stderr?.on('data', data => { startup = (startup + data.toString()).slice(-12000) })
    application.process().stdout?.on('data', data => { startup = (startup + data.toString()).slice(-12000) })
    await seedIntroducedLearning(application.context())
    let page = await application.firstWindow({ timeout: 45000 }).catch(error => { throw new Error(`${String(error)}\n${startup}`) })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
    await page.waitForFunction(() => Boolean(window.electron?.superAgent))
    const workspaceId = await page.evaluate(async ({ path, board }) => {
      await window.electron.system.setLanguage(board ? 'zh-CN' : 'en')
      const workspace = await window.electron.workspace.create({ name: board ? 'Alpine Studio' : 'SuperAgent P4 fixture', path })
      await window.electron.workspace.load(workspace.id)
      return workspace.id
    }, { path: f.repo, board: !!release })
    if (process.env.JANUSX_LOCAL_PLUGIN_DIRECTORY) {
      expect(await page.evaluate(() => window.electron.plugins.request({ type: 'enable', id: 'official.superagent', projects: [] }))).toMatchObject({ ok: true })
    }
    const saved = await page.evaluate(baseURL => window.electron.llm.saveTerminalProvider('janus', {
      id: 'openai-compatible', name: 'P4 Janus fixture', authType: 'api-key' as never, enabled: true,
      apiKey: 'fixture-key', baseURL, modelId: 'fixture-model', models: ['fixture-model'],
      extra: { chatModelLimits: { 'fixture-model': { contextWindow: 128000, maxOutputTokens: 4096 } } },
    }), `http://127.0.0.1:${(server.address() as { port: number }).port}/janus/v1`)
    expect(saved.success).toBe(true)
    await page.reload()
    await page.locator('.ws').filter({ hasText: release ? 'Alpine Studio' : 'SuperAgent P4 fixture' }).first().click()
    await enableSuperAgentPlugin(application, page)
    if (!await page.getByRole('button', { name: 'Super Agent', exact: true }).isVisible()) await page.locator('.janus-island').dblclick()
    await page.getByRole('button', { name: 'Super Agent', exact: true }).click()
    if (release) {
      await verifyRelease(page, workspaceId, f.repo, release)
      expect(errors).toEqual([])
      expect(janusRequests).toHaveLength(2)
      return
    }
    await openWorkers(page)
    let work = page.getByRole('region', { name: 'SuperAgent work', exact: true })
    await expect(work).toBeVisible()
    const surface = page.locator('[data-superagent-workspace]')
    const toolbar = page.locator('[data-superagent-toolbar]')
    const draft = surface.locator('[data-conversation-input]')
    // Keep navigation/draft acceptance independent of the context/dispatch protocol regression.
    if (checkNavigation) {
    await draft.fill('P7 draft remains while panels change')
    await page.getByRole('button', { name: 'Hide Workers', exact: true }).click()
    await expect(work).not.toBeVisible()
    await expect(draft).toHaveText('P7 draft remains while panels change')
    await mkdir('artifacts/superagent-controls', { recursive: true })
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/dark-collapsed.png' })
    await openWorkers(page)
    await expect(work).toBeVisible()
    await page.locator('.janus-island').click()
    await page.getByRole('button', { name: 'Notifications', exact: true }).click()
    await expect(page.locator('.janus-island-shell')).toHaveAttribute('data-notif', 'true')
    await expect(surface).toBeVisible()
    await expect(page.locator('[data-superagent-workspace]')).toHaveCount(1)
    await page.keyboard.press('Escape')
    expect(nativeRequests).toHaveLength(0)
    expect(janusRequests).toHaveLength(0)
    await toolbar.getByRole('button', { name: 'Show terminals', exact: true }).click()
    const launcher = page.locator('[data-pane-region="project"] [data-session-launcher]')
    await launcher.getByRole('combobox', { name: /Choose terminal|选择终端/ }).click()
    await page.getByRole('option', { name: /Zsh|PowerShell|Bash/i }).first().click()
    await launcher.locator('button[type="submit"]').click()
    const terminalInput = page.locator('[data-pane-region="project"] .xterm-helper-textarea').first()
    await expect(terminalInput).toBeVisible({ timeout: 20000 })
    await expect(toolbar.getByRole('button', { name: /terminal/i })).toHaveCount(0)
    await terminalInput.focus()
    await page.keyboard.type('echo P7_TERMINAL_ALIVE')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-pane-region="project"] .xterm-rows').first()).toContainText('P7_TERMINAL_ALIVE', { timeout: 15000 })
    await expect(draft).toHaveText('P7 draft remains while panels change')
    expect(janusRequests).toHaveLength(0)
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 850))
    await expect(surface.locator('[data-worker-layout]')).toHaveAttribute('data-compact', 'true')
    await openWorkers(page)
    await expect(work).toBeVisible()
    await expect(draft).toBeHidden()
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/narrow-workers.png' })
    await page.getByRole('button', { name: 'Back to chat', exact: true }).click()
    await expect(work).toBeHidden()
    await expect(draft).toHaveText('P7 draft remains while panels change')
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/narrow-chat.png' })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1800, 1000))
    await expect(surface.locator('[data-worker-layout]')).toHaveAttribute('data-compact', 'false')
    await openWorkers(page)
    await expect(work).toBeVisible()
    await page.getByRole('separator', { name: 'Resize Worker panel' }).focus()
    await page.keyboard.press('End')
    await expect(page.getByRole('separator', { name: 'Resize Worker panel' })).toHaveAttribute('aria-valuenow', '440')
    await page.keyboard.press('Home')
    await expect(page.getByRole('separator', { name: 'Resize Worker panel' })).toHaveAttribute('aria-valuenow', '280')
    }
    const send = async (text: string) => {
      const input = page.locator('[data-superagent-workspace] [data-conversation-input]:visible')
      await input.fill(text); await expect(input).toHaveText(text); await input.press('Enter')
    }
    if (!checkNavigation) await page.getByRole('button', { name: 'Hide Workers', exact: true }).click()
    await send(longInput)
    await expect(page.locator('[data-superagent-workspace]')).toContainText('Desktop feature arranged', { timeout: 45000 })
    const board = surface.locator('[data-superagent-board][data-board-open="true"]')
    if (!checkNavigation) {
      await expect(board.locator('[data-board-key]:visible')).toHaveCount(1)
      await expect(board.locator('[data-board-key] > header')).toContainText('Desktop feature')
      await expect(draft).toBeVisible()
      await expect(work).not.toBeVisible()
      await page.screenshot({ path: 'artifacts/superagent-p7/desktop-inline.png' })
    }
    const trustedPaths = new Set([f.repo])
    await expect.poll(async () => {
      // Native folder consent is a prerequisite, separate from the host Git approval.
      // Seed only this test's isolated Codex profile for the concrete proposed checkout.
      for (const operation of (await page.evaluate(scope => window.electron.superAgent.environments(scope), workspaceId)).operations) {
        if (operation.status === 'pending' && operation.plan.kind === 'create' && !trustedPaths.has(operation.plan.targetPath)) {
          trustedPaths.add(operation.plan.targetPath)
          config += `\n[projects.${JSON.stringify(operation.plan.targetPath)}]\ntrust_level="trusted"\n`
          await writeFile(join(cli.env.CODEX_HOME!, 'config.toml'), config)
        }
      }
      for (const create of await page.getByRole('region', { name: 'Worker decisions' }).getByRole('button', { name: 'Create and start', exact: true }).all()) {
        if (await create.isEnabled().catch(() => false)) await create.click({ timeout: 1000 }).catch(() => undefined)
      }
      for (const form of await page.getByRole('region', { name: 'Worker decisions' }).locator('form').all()) {
        for (const group of await form.getByRole('radiogroup').all()) {
          const first = group.getByRole('radio').first()
          if (await first.isEnabled().catch(() => false)) await first.check({ timeout: 1000 }).catch(() => undefined)
        }
        const submit = form.getByRole('button', { name: 'Submit answer', exact: true })
        if (await submit.count() && await submit.isEnabled()) await submit.click()
      }
      for (const allow of await page.getByRole('region', { name: 'Worker decisions' }).getByRole('button', { name: 'Allow once', exact: true }).all()) {
        if (await allow.isEnabled().catch(() => false)) await allow.click({ timeout: 1000 }).catch(() => undefined)
      }
      return await page.evaluate(async scope => (await window.electron.superAgent.snapshot(scope)).reports.length, workspaceId)
    }, { timeout: 90000 }).toBe(1)
    if (!checkNavigation) {
      await expect(board.locator('[data-board-key]')).toBeVisible()
      await openWorkers(page)
    }
    await expect(work).toContainText('Desktop work ready')
    await expect(work.getByRole('status')).toHaveText('Reported ready', { timeout: 15000 })
    const checkout = (await page.evaluate(scope => window.electron.superAgent.environments(scope), workspaceId)).environments[0].checkout.path
    expect(await readFile(join(checkout, 'worker-desktop.txt'), 'utf8')).toContain('DESKTOP_WORKER_EDIT')
    await expect.poll(async () => (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0].stopConfirmed).toBe(true)
    if (checkNavigation) {
    const requestsBeforeNotice = janusRequests.length
    await draft.fill('Draft survives reading and locating a result')
    await page.locator('.janus-island').click()
    await page.getByRole('button', { name: 'Notifications', exact: true }).click()
    const notice = page.locator('.janus-notification-center .janus-notif-row').filter({ hasText: 'Desktop work ready' })
    await expect(notice).toContainText('SuperAgent P4 fixture')
    if (await notice.getAttribute('data-selected') !== 'true') await notice.locator('.janus-notif-summary').click()
    await expect(draft).toHaveText('Draft survives reading and locating a result')
    await notice.getByRole('button', { name: 'Go to work', exact: true }).click()
    await expect(page.locator('.janus-notification-center')).toHaveCount(0)
    await expect(surface).toHaveCount(1)
    await expect(draft).toHaveText('Draft survives reading and locating a result')
    expect(janusRequests).toHaveLength(requestsBeforeNotice)
    await draft.fill('')
    }
    const count = nativeRequests.length, janusCount = janusRequests.length
    await send('P4_HISTORY: what did the previous work change?')
    await expect(page.locator('[data-superagent-workspace]')).toContainText('History only; no work started', { timeout: 15000 })
    expect(nativeRequests).toHaveLength(count)
    expect(janusRequests.length - janusCount, JSON.stringify(janusCalls)).toBe(2)
    await send('P4_CONTINUE: continue the same feature with another check')
    await expect(page.locator('[data-superagent-workspace]')).toContainText('Supplement arranged', { timeout: 45000 })
    await expect.poll(() => !!hold, { timeout: 25000 }).toBe(true)
    await send('P4_GENERAL: answer an ordinary question while development is running')
    await expect(page.locator('[data-superagent-workspace]')).toContainText('General chat still available', { timeout: 15000 })
    expect(janusCalls.filter((call: any) => call.marker === 'P4_GENERAL').every((call: any) => !call.name)).toBe(true)
    await mkdir('artifacts/superagent-p7', { recursive: true })
    await page.screenshot({ path: 'artifacts/superagent-p7/desktop-chat.png' })
    await send('P4_STOP: stop the Desktop feature only')
    await expect(page.locator('[data-superagent-workspace]')).toContainText('Stop requested', { timeout: 15000 })
    await expect(work.getByRole('status')).toHaveText('Stopped', { timeout: 15000 })
    expect((await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0].stopConfirmed).toBe(true)
    expect(await readFile(join(cli.env.CODEX_HOME!, 'config.toml'), 'utf8')).toBe(config)
    expect(errors).toEqual([])
    // The full original fits the configured 128k model; no business preview forces rereads.
    expect([...steps.values()][0]).toBe(2)
    expect(janusCalls.some((call: any) => call.marker === 'P4_NEW' && call.name === 'work_read_resource')).toBe(false)
    const records = await page.evaluate(scope => window.electron.superAgent.snapshot(scope), workspaceId)
    expect(records.works).toHaveLength(1)
    const original = await page.evaluate(({ scope, resourceId }) => window.electron.superAgent.readResource(scope, resourceId), { scope: workspaceId, resourceId: records.inputs[0].resourceId })
    expect(original.text).toBe(longInput)
    hold = undefined
    await send('P4_CONTINUE: continue before closing the application')
    await expect.poll(() => !!hold, { timeout: 30000 }).toBe(true)
    const active = (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0]
    expect(active.stopConfirmed).toBe(false)
    // Exercise the actual AppShutdown path; only the finally fallback force-kills this test's PID.
    await Promise.all([application.waitForEvent('close'), application.evaluate(({ app }) => app.quit()).catch(() => undefined)])
    const nativeBeforeRestore = nativeRequests.length, janusBeforeRestore = janusRequests.length
    application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), `--user-data-dir=${join(cli.root, 'profile')}`], env })
    releaseDesktopPipes(application)
    page = await application.firstWindow({ timeout: 45000 })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
    await page.waitForFunction(() => Boolean(window.electron?.superAgent))
    await page.locator('.ws').filter({ hasText: 'SuperAgent P4 fixture' }).first().click()
    await expect(page.locator('[data-superagent-workspace]')).toBeVisible()
    await openWorkers(page)
    work = page.getByRole('region', { name: 'SuperAgent work', exact: true })
    await expect(work.getByRole('status')).toHaveText('Not running after restart')
    const restored = (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0]
    expect(restored).toMatchObject({ phase: 'interrupted', restored: true, stopConfirmed: true, executionId: active.executionId })
    expect(restored.conversation.connection).toBe('closed')
    const restoredRecords = await page.evaluate(scope => window.electron.superAgent.snapshot(scope), workspaceId)
    expect(restoredRecords.works[0].closedAt).toBeNull(); expect(restoredRecords.reports).toHaveLength(1)
    // The old report stays queryable, but cannot masquerade as the newer interrupted execution's result.
    expect(restoredRecords.works[0].latestReportId).toBeNull()
    expect((await page.evaluate(({ scope, resourceId }) => window.electron.superAgent.readResource(scope, resourceId), {
      scope: workspaceId, resourceId: restoredRecords.reports[0].resourceId,
    })).text).toContain('Desktop Worker report: created worker-desktop.txt')
    expect(nativeRequests).toHaveLength(nativeBeforeRestore); expect(janusRequests).toHaveLength(janusBeforeRestore)
    await page.screenshot({ path: 'artifacts/superagent-p7/desktop-restored.png' })
    hold = undefined
    await send('P4_CONTINUE: explicitly continue after reopening the application')
    await expect.poll(() => !!hold, { timeout: 30000 }).toBe(true)
    const resumed = (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0]
    expect(resumed.executionId).not.toBe(active.executionId); expect(resumed.conversation.threadId).toBe(active.conversation.threadId)
    await send('P6_STOP_ALL: stop all managed work in this workspace')
    await expect(page.locator('[data-superagent-workspace]')).toContainText('Workspace stop requested', { timeout: 15000 })
    await expect.poll(async () => (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0].stopConfirmed).toBe(true)
    expect(errors).toEqual([])
    if (process.env.JANUSX_LOCAL_PLUGIN_DIRECTORY) {
      // Drive Electron's actual management handler. Only the user's dialog choice is scripted.
      for (const choice of ['wait', 'stop']) {
        hold = undefined
        await send('P4_CONTINUE: keep this Worker running for the ' + choice + ' lifecycle check')
        await expect.poll(() => !!hold, { timeout: 30000 }).toBe(true)
        const worker = (await page.evaluate(id => window.electron.superAgent.workers(id), workspaceId))[0]
        await application.evaluate(({ dialog }, response) => {
          dialog.showMessageBox = async () => ({ response, checkboxChecked: false })
        }, choice === 'wait' ? 0 : 1)
        const disabled = page.evaluate(() => window.electron.plugins.request({ type: 'disable', id: 'official.superagent' }))
        if (choice === 'wait') {
          const input = { workspaceId, eventId: randomUUID(), conversationId: 'frozen', text: 'Frozen admission probe' }
          await expect.poll(() => page.evaluate(row => window.electron.superAgent.submitInput(row).then(() => '', e => String(e)), input)).toContain('preparing to stop')
          await page.evaluate(row => window.electron.superAgent.controlWorker(row), {
            workspaceId, workId: worker.workId, executionId: worker.executionId, type: 'stop' as const })
        }
        expect(await disabled).toMatchObject({ ok: true })
        expect(await page.evaluate(id => window.electron.superAgent.available(id), workspaceId)).toBe(false)
        expect((await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)).works).toHaveLength(1)
        if (choice === 'wait') expect(await page.evaluate(() => window.electron.plugins.request({ type: 'enable', id: 'official.superagent' }))).toMatchObject({ ok: true })
      }
    }
  } finally {
    release?.steps.forEach(step => step.resume())
    await mkdir('artifacts/superagent-p7', { recursive: true })
    if (application?.windows()[0]) {
      const failedPage = application.windows()[0]
      await failedPage.screenshot({ path: 'artifacts/superagent-p7/desktop-last.png' }).catch(() => undefined)
      await writeFile('artifacts/superagent-p7/desktop-last.txt', await failedPage.locator('body').innerText().catch(() => startup))
    }
    await writeFile('artifacts/superagent-p7/desktop-calls.json', JSON.stringify({ janusCalls, errors }, null, 2))
    hold?.destroy()
    // This test owns this isolated process. Also clean up a synchronous native startup error dialog.
    if (application?.process().pid && application.process().exitCode === null) {
      if (process.platform === 'win32') await promisify(execFile)('taskkill', ['/PID', String(application.process().pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined)
      else await application.close().catch(() => { application?.process().kill('SIGTERM') })
    }
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
    await cli.close()
  }
})
