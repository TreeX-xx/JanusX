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

const removedWorkers = '#superagent-workers, #superagent-workers-toggle, [data-worker-slot], [data-worker-layout]'

async function setHistory(page: Page, open: boolean) {
  const toggle = page.locator('[data-superagent-toolbar] [data-work-history]')
  await toggle.waitFor()
  if ((await toggle.getAttribute('aria-expanded') === 'true') !== open) await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', String(open))
  await expect(page.locator(removedWorkers)).toHaveCount(0)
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
      env: { ...cli.env, JANUSX_LOCAL_PLUGIN_DIRECTORY: process.env.JANUSX_LOCAL_PLUGIN_DIRECTORY,
        NODE_ENV: 'production', ELECTRON_RENDERER_URL: '', JANUSX_KNOWLEDGE_ROOT: join(cli.root, 'knowledge') } })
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
    const entry = page.locator('[data-superagent-entry]')
    await expect(entry).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('tab', { name: 'SuperAgent', exact: true })).toHaveCount(0)
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    const history = toolbar.locator('[data-work-history]')
    await expect(surface.locator('[data-superagent-standby]')).toBeVisible()
    await expect(page.locator('[data-conversation-welcome], ' + removedWorkers)).toHaveCount(0)
    await expect(git).toBeVisible()
    await expect(page.locator('#right-tool-panel [data-rail-tool="workers"]')).toHaveCount(0)
    await git.click()
    await expect(history).toBeVisible()
    await page.locator('[data-new-session-entry]').click()
    await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toBeVisible()
    await expect(surface).toBeHidden()
    await expect(git).toHaveCount(0)
    await entry.click()
    await expect(git).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    const toggle = page.locator('.workbench-titlebar [data-tools-toggle]')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const run = (await page.locator('.workbench-titlebar [data-id="run-project"]').boundingBox())!
    const visibility = (await toggle.boundingBox())!
    const chooser = (await page.getByRole('button', { name: 'Choose a tool to open', exact: true }).boundingBox())!
    expect(run.x + run.width).toBeLessThanOrEqual(chooser.x)
    expect(chooser.x + chooser.width).toBeLessThanOrEqual(visibility.x)
    await expect(history).toHaveCount(1)
    await toggle.click()
    await expect(git).toBeHidden()
    await expect(surface).toBeVisible()
    await expect(history).toBeVisible()
    await toggle.click()
    await expect(git).toBeVisible()
    const original = await prompt.elementHandle()
    for (const width of [1100, 1800]) {
      await application.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setContentSize(width, 850), width)
      await setHistory(page, true)
      await expect(prompt).toBeVisible()
      await expect(page.locator('[data-history-panel]')).toBeVisible()
      await expect(page.locator('[data-pane-region="project"] [data-session-launcher]')).toHaveCount(0)
      await setHistory(page, false)
      await expect(prompt).toBeVisible()
      await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
      expect(await prompt.evaluate((node, initial) => node === initial, original)).toBe(true)
    }
    const mountedSurface = await surface.elementHandle()
    const tools = page.locator('[data-pane-region="tools"]')
    const launcher = page.getByRole('button', { name: 'Choose a tool to open', exact: true })
    await openToolTab(page, 'Open the workspace browser')
    // Isolated profiles can install SuperAgent without the optional Design plugin.
    // Exercise the existing Git tab in that profile.
    const secondary = await page.evaluate(async () => {
      const result = await window.electron.plugins.request({ type: 'list' })
      if (!result.ok) throw new Error(result.code)
      const { plugins } = result.data as import('../../src/shared/ipc/plugins').PluginHostSnapshot
      return plugins.some(plugin => plugin.manifest.id === 'official.design' && plugin.enabled) ? 'Design' : 'Git'
    })
    if (secondary === 'Design') await openToolTab(page, secondary)
    const strip = tools.locator('[data-tab-strip]')
    const divider = page.getByRole('separator', { name: 'Resize project and tools' })
    await divider.press('End')
    const fullyVisible = () => strip.evaluate(el => [...el.querySelectorAll('[data-tab-id]')].every(tab => {
      const rect = tab.getBoundingClientRect()
      const viewport = el.getBoundingClientRect()
      return rect.width > 0 && rect.left >= viewport.left - 1 && rect.right <= viewport.right + 1
    }))

    for (const name of ['Browser', secondary]) {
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
    await expect(history).toBeVisible()
    const markdown = tools.locator('[data-tab-id="markdown:global-markdown"]')
    await expect(markdown).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    const source = (await markdown.boundingBox())!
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
    await expect(panes.last().locator('[data-tab-id="markdown:global-markdown"]')).toBeVisible()
    await expect(panes.first().getByRole('tab', { name: 'Browser' })).toBeVisible()
    await expect(tools.locator('[data-superagent-toolbar]')).toHaveCount(0)
    await expect(history).toBeVisible()
    await expect(prompt).toHaveText('Keep this draft while toggling the terminal launcher')
    expect(await mountedSurface?.evaluate(element => element.isConnected)).toBe(true)
    const snapshot = await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)
    expect(snapshot.works).toHaveLength(0)
    await mkdir('artifacts/superagent-p7', { recursive: true })
    await page.screenshot({ path: 'artifacts/superagent-p7/desktop-light.png' })
    await mkdir('artifacts/superagent-controls', { recursive: true })
    await surface.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/light-expanded.png' })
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

const adviceDraft = '建议确认是否按 375 像素检查。'
const verificationAnswer = '宽度 390 像素时也要检查标题左对齐。'
const reviewSteps = [
  { key: 'left', title: '方案 A', goal: '提出纯文字的排版。', summary: '仅保留标题正文。', command: 'cat baseline.txt', dependencies: [] },
  { key: 'right', title: '方案 B', goal: '提出强调标题的排版。', summary: '左对齐主标题。', command: 'cat baseline.txt', dependencies: [] },
  { ...releaseSteps[0], dependencies: ['left', 'right'] },
  { ...releaseSteps[2], command: 'cat hero.css', summary: '窄屏标题已复核。', dependencies: ['hero'] },
]
function nativeRelease(withQuestion = false, saved = false, proposal = false) {
  const started = new Set<string>()
  const steps = (saved ? reviewSteps : releaseSteps).map(row => {
    let resume!: () => void
    const wait = new Promise<void>(resolve => { resume = resolve })
    return { ...row, wait, resume, reportId: randomUUID() }
  })
  return {
    started, steps, withQuestion, proposal,
    nodes: steps.map(({ key, title, goal, dependencies }) => ({
      key, title, label: title, goal, dependencies, role: key === 'review' ? 'test' as const
        : ['left', 'right'].includes(key) ? 'other' as const : 'develop' as const, workerBackend: 'codex' as const,
    })),
    async reply(input: unknown, name: string | undefined) {
      const prompt = JSON.stringify(input)
      const step = [...steps].reverse().find(row => prompt.includes(row.goal))
      if (!step) throw new Error('Native Worker did not receive the assigned goal')
      started.add(step.key)
      await step.wait
      if (name === 'report_work' && withQuestion && step.key === 'hero' && !prompt.includes(verificationAnswer)) {
        return { reportId: randomUUID(), kind: 'question', summary: '需要确认窄屏验收范围',
          report: { ...fixtureWorkerReport('等待用户指定宽度。'), completed: [], questions: ['需要检查哪个屏幕宽度？'] } }
      }
      const repair = saved && prompt.includes('round 1.')
      if (name === 'report_work' && saved && step.key === 'review' && !repair) {
        const summary = '窄屏缺少左对齐声明，请修正。'
        return { reportId: step.reportId, kind: 'failure', summary, report: { ...fixtureWorkerReport(summary),
          checks: [{ method: 'Inspect hero.css', status: 'failed', result: summary, evidence: [] }] } }
      }
      if (name !== 'exec_command') return { reportId: repair ? randomUUID() : step.reportId, kind: 'ready', summary: step.summary, report: fixtureWorkerReport(step.summary) }
      const cmd = saved && step.key === 'hero' && !repair ? 'echo ".hero {}" > hero.css' : step.command
      if (process.platform !== 'win32') return { cmd, shell: '/bin/sh', login: false }
      return { cmd: !saved && step.key === 'review' ? 'Get-Content hero.css,index.html' : cmd, shell: 'powershell.exe', login: false }
    },
  }
}

async function verifyNamed(page: Page, workspaceId: string, repo: string, release: ReturnType<typeof nativeRelease>, restart: () => Promise<Page>) {
  const capture = (phase: string) => page.screenshot({ path: test.info().outputPath('native-workflow-' + phase + '.png'), animations: 'disabled' })
  const controls = () => {
    const surface = page.locator('[data-superagent-workspace]')
    const board = surface.locator('[data-superagent-board]')
    return { surface, board, gate: board.locator('[data-workflow-gate]'), count: board.locator('[data-board-count]'),
      detail: surface.locator('[data-workflow-details]'), library: page.locator('[data-workflow-tab=library]'), canvas: page.locator('[data-workflow-tab=board]') }
  }
  const initial = controls()
  const editor = initial.surface.locator('[data-workflow-editor]')
  const list = () => page.evaluate(id => window.electron.superAgent.projectWorkflows(id), workspaceId)
  const read = () => page.evaluate(async id => (await window.electron.superAgent.workflows(id)).workflows[0], workspaceId)
  await expect(initial.surface.locator('[data-superagent-standby]')).toBeVisible()
  const first = await page.evaluate(body => window.electron.superAgent.saveProjectWorkflow(body), {
    workspaceId, eventId: randomUUID(), name: '先选再做', nodes: release.nodes, maxRepairRounds: 1,
    decisions: [{ key: 'design', question: '首页采用哪一版？', targets: ['hero'],
      options: [{ key: 'a', label: '纯文字', sourceKey: 'left' }, { key: 'b', label: '突出标题', sourceKey: 'right' }] }],
  })
  expect(first.version).toBe(1)
  await initial.library.click()
  await expect(initial.detail).toContainText('先选再做')
  await initial.surface.locator('[data-workflow-edit]').click()
  await editor.getByRole('textbox', { name: '以后怎么分工' }).fill('方案选定后开发，验收退回可修复一次。')
  await editor.locator('[data-workflow-save]').click()
  await expect.poll(list).toMatchObject([{ id: first.id, version: 2 }])
  await expect(initial.detail).toContainText('v2')
  await capture('library')
  expect((await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)).works).toHaveLength(0)
  page = await restart()
  const next = controls()
  await next.library.click()
  await expect(next.detail).toContainText('先选再做')
  await expect(next.detail).toContainText('v2')
  const draft = next.surface.locator('[data-conversation-input]:visible')
  release.steps.forEach(step => step.resume())
  await draft.fill('按「先选再做」改版首页')
  await draft.press('Enter')
  await expect(next.board).toHaveAttribute('data-board-open', 'true', { timeout: 30000 })
  await expect(next.gate).toBeVisible({ timeout: 15000 })
  await expect(next.count).toHaveText('2/4', { timeout: 45000 })
  await expect(next.gate.locator('[data-gate-confirm]')).toBeDisabled()
  expect([...release.started].sort()).toEqual(['left', 'right'])
  await next.gate.locator('[data-gate-option=b]').click()
  await expect.poll(() => next.board.evaluate(el => {
    const svg = el.querySelector('[data-board-links]')!.getBoundingClientRect()
    const ports = [...el.querySelectorAll('[data-gate-option]')]
    const edges = [...el.querySelectorAll<SVGPathElement>('[data-to="decision:design"] [data-board-line]')]
    return edges.map((line, i) => {
      const end = line.getPointAtLength(line.getTotalLength()), port = ports[i].getBoundingClientRect()
      return Math.abs(end.y + svg.top - port.top - port.height / 2) < 2
    })
  })).toEqual([true, true])
  await capture('choice')
  const reports = (await read()).history.map(row => row.reportId)
  page = await restart()
  const { board, canvas, library, detail, count, gate } = controls()
  await expect.poll(async () => (await read()).state).toBe('interrupted')
  await expect(board).toBeVisible()
  await expect(gate.locator('[data-gate-option=b]')).toBeDisabled()
  await expect(gate.locator('[data-gate-confirm]')).toBeDisabled()
  expect((await read()).history.map(row => row.reportId)).toEqual(reports)
  await capture('restored')
  await board.getByRole('button', { name: '继续编排', exact: true }).click()
  await expect(gate.locator('[data-gate-option=b]')).toBeEnabled({ timeout: 15000 })
  expect((await read()).choices ?? []).toEqual([])
  await expect(gate.locator('[data-gate-confirm]')).toBeDisabled()
  await gate.locator('[data-gate-option=b]').click()
  await library.click()
  await detail.locator('[data-workflow-delete]').click()
  await detail.locator('[data-confirm-delete]').click()
  await expect.poll(list).toEqual([])
  await canvas.click()
  await expect(gate).toHaveAttribute('data-selected-option', 'b')
  await gate.locator('[data-gate-confirm]').click()
  const question = board.locator('[data-worker-question]')
  await expect(question).toContainText('需要检查哪个屏幕宽度？', { timeout: 30000 })
  const workId = (await read()).nodes.find(node => node.key === 'hero')!.workId
  await expect.poll(() => page.evaluate(async ({ workspaceId, workId }) =>
    (await window.electron.superAgent.workers(workspaceId)).find(worker => worker.workId === workId)?.phase,
  { workspaceId, workId }), { timeout: 15000 }).toBe('idle')
  await question.getByRole('textbox').fill(verificationAnswer)
  await expect(question.locator('[data-worker-quick]')).toHaveCount(0)
  await question.getByRole('checkbox', { name: /同步给验收.*发布前验收/ }).check()
  await capture('question')
  await question.getByRole('button', { name: '回答并继续' }).click()
  await expect(count).toHaveText('4/4', { timeout: 85000 })
  await capture('complete')
  const flow = await read()
  expect(flow).toMatchObject({ key: 'project-' + first.id + '-v2', state: 'completed', repairRound: 1, choices: [{ decisionKey: 'design', optionKey: 'b' }] })
  expect(flow.history.map(row => row.kind)).toEqual(['ready', 'ready', 'ready', 'failure', 'ready', 'ready'])
  expect(await readFile(join(repo, 'hero.css'), 'utf8')).toContain('text-align: left')
  expect(await page.evaluate(({ workspaceId, id }) => window.electron.superAgent.projectWorkflow(workspaceId, id, 2),
    { workspaceId, id: first.id })).toMatchObject({ name: first.name, version: 2, decisions: first.decisions })
  await expect.poll(() => page.evaluate(async id => (await window.electron.superAgent.schedule(id)).occupied, workspaceId)).toBe(0)
}

async function verifyRelease(page: Page, workspaceId: string, repo: string, release: ReturnType<typeof nativeRelease>) {
  const surface = page.locator('[data-superagent-workspace]')
  await page.locator('[data-superagent-toolbar] [data-work-history]').waitFor()
  const draft = surface.locator('[data-conversation-input]:visible')
  await expect(surface.locator('[data-superagent-standby]')).toBeVisible()
  await expect(surface.locator('[data-superagent-board], [data-conversation-welcome], ' + removedWorkers)).toHaveCount(0)
  const editor = await draft.elementHandle()
  const standby = surface.locator('[data-superagent-standby]')
  const brief = surface.locator('[data-superagent-brief]')
  await expect(brief).toHaveText('我在。今天想先做什么？')
  await expect(brief).toHaveAttribute('aria-expanded', 'false')
  await expect(standby.getByRole('img', { name: 'JanusX' })).toBeVisible()
  await expect(standby.getByRole('status')).toHaveCSS('clip-path', 'inset(50%)')
  await expect(standby.locator('svg[aria-hidden=true]')).toBeVisible()
  const capture = (phase: string) => page.screenshot({ path: test.info().outputPath('native-board-' + phase + '.png'), animations: 'disabled' })
  await capture('idle')
  const initial = (await draft.boundingBox())!
  await draft.fill('先聊聊首页的设计')
  await draft.press('Shift+Enter')
  await page.keyboard.insertText('先不要改文件。')
  await draft.press('Enter')
  await expect(brief).toHaveText('先确定标题和首图的调整方案，确认后再开始。', { timeout: 15_000 })
  await expect(brief.locator('[aria-live]')).toHaveAttribute('aria-busy', 'false')
  await expect(standby).toBeVisible()
  await capture('reply')
  await brief.click()
  await expect(surface.locator('[data-superagent-view="conversation"] .superagent-reply')).toBeVisible()
  await expect(surface.locator('[data-superagent-standby], [data-superagent-board], ' + removedWorkers)).toHaveCount(0)
  expect(await page.evaluate(async id => (await window.electron.superAgent.snapshot(id)).works.length, workspaceId)).toBe(0)
  expect(await draft.evaluate((field, original) => field === original, editor)).toBe(true)
  expect((await draft.boundingBox())!.y).toBeCloseTo(initial.y, 0)
  await capture('conversation')
  await draft.press('Escape')
  await expect(standby).toBeVisible()
  await expect(brief).toHaveText('先确定标题和首图的调整方案，确认后再开始。')
  await draft.fill(release.proposal ? '首页标题左对齐，优化首图加载。先给分工建议，先不执行。'
    : '首页标题左对齐，优化首图加载。两项并行修改，最后一起验收。')
  await draft.press('Enter')
  if (release.proposal) {
    const card = surface.locator('[data-parallel-activity]')
    await expect(card).toHaveAttribute('data-parallel-activity', 'proposed', { timeout: 15000 })
    await card.locator('summary').click()
    await expect(card).toContainText('hero.css')
    await expect(card).toContainText('index.html')
    await expect(card).toContainText('等待 hero, image')
    expect(release.started.size).toBe(0)
    expect(await page.evaluate(async id => (await window.electron.superAgent.snapshot(id)).works.length, workspaceId)).toBe(0)
    await capture('review-split')
    await card.getByRole('button', { name: '确认执行' }).click()
    await expect(card).toHaveAttribute('data-parallel-activity', 'done', { timeout: 15000 })
    await card.getByRole('button', { name: '收起记录' }).click()
    await expect(card).toHaveCount(0)
  }
  const board = surface.locator('[data-superagent-board][data-board-open=true]')
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3, { timeout: 20_000 })
  await expect(board.locator('nav')).toHaveCount(0)
  await expect(board.locator('[data-board-line]')).toHaveCount(2)
  await expect(board.locator('[data-board-count]')).toHaveText('0/3')
  await expect.poll(() => [...release.started].sort(), { timeout: 30_000 }).toEqual(['hero', 'image'])
  await expect(board.locator('[data-board-state=waiting]')).toContainText('发布前验收')
  await expect(page.locator(removedWorkers)).toHaveCount(0)
  expect(await draft.evaluate((field, original) => field === original, editor)).toBe(true)
  expect((await draft.boundingBox())!.y).toBeCloseTo(initial.y, 0)
  await draft.fill('窄屏也要能看清主峰。')
  await capture('parallel')
  const hero = board.locator('[data-board-key]').first()
  const manage = hero.getByRole('button', { name: '管理「首页视觉改版」' })
  await manage.click()
  const controls = page.locator('[data-worker-management]:visible')
  await expect(controls.getByRole('button', { name: '停止 Worker' })).toBeVisible()
  await expect(controls.locator('[data-worker-header], [data-worker-reply]')).toHaveCount(0)
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3)
  await capture('manage')
  await page.keyboard.press('Escape')
  await expect(manage).toBeFocused()
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  await hero.getByRole('button', { name: '放大工作卡' }).click()
  const native = hero.getByRole('button', { name: '原生会话', exact: true })
  await expect(native).toHaveAttribute('aria-pressed', 'true')
  await capture('expanded-native')
  await hero.getByRole('button', { name: '工作详情', exact: true }).click()
  await expect(hero.locator('[data-worker-details]')).toBeVisible()
  await capture('expanded-details')
  await hero.getByRole('button', { name: '返回工作区' }).click()
  await hero.getByRole('button', { name: '放大工作卡' }).click()
  await expect(native).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3)
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  await board.locator('[data-board-limit="2"]').click()
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(2)
  await board.locator('[data-board-limit="2"]').click()
  release.steps[0].resume()
  if (release.withQuestion) {
    const question = hero.locator('[data-worker-question]')
    await expect(question).toContainText('需要检查哪个屏幕宽度？', { timeout: 25_000 })
    const workId = await hero.getAttribute('data-board-work')
    await expect.poll(() => page.evaluate(async ({ workspaceId, workId }) =>
      (await window.electron.superAgent.workers(workspaceId)).find(worker => worker.workId === workId)?.phase,
    { workspaceId, workId }), { timeout: 15000 }).toBe('idle')
    const advice = question.locator('[data-advice="question"]')
    await expect(advice).toContainText(adviceDraft, { timeout: 15_000 })
    await expect(question.getByRole('textbox')).toHaveValue('')
    await advice.getByRole('button', { name: '填入建议' }).click()
    await expect(question.getByRole('textbox')).toHaveValue(adviceDraft)
    expect((await page.evaluate(scope => window.electron.superAgent.snapshot(scope), workspaceId))
      .works.find(work => work.id === workId)?.questionResponses ?? []).toHaveLength(0)
    const target = question.getByRole('checkbox', { name: /同步给验收.*发布前验收/ })
    await expect(target).not.toBeChecked()
    await question.getByRole('textbox').fill(verificationAnswer)
    await target.check()
    await capture('question')
    await question.getByRole('button', { name: '回答并继续' }).click()
    await expect(question).toHaveCount(0)
    await expect(hero.locator('[data-worker-answers]')).toContainText('回答已送达', { timeout: 25_000 })
    expect(release.started.has('review')).toBe(false)
  }
  await expect(board.locator('[data-board-count]')).toHaveText('1/3', { timeout: 25_000 })
  expect(release.started.has('review')).toBe(false)
  await capture('handoff')
  release.steps[1].resume()
  await expect.poll(() => release.started.has('review'), { timeout: 25_000 }).toBe(true)
  await expect(board.locator('[data-board-count]')).toHaveText('2/3')
  if (release.withQuestion) {
    const requirements = board.locator('[data-worker-requirements]')
    await expect(requirements).toHaveCount(1)
    await expect(requirements).toContainText('收到的要求')
    await requirements.locator('summary').click()
    await expect(requirements).toContainText(verificationAnswer)
  }
  await capture('verification')
  release.steps[2].resume()
  await expect(board.locator('[data-board-count]')).toHaveText('3/3', { timeout: 25_000 })
  const [plan] = await page.evaluate(async id => (await window.electron.superAgent.workflows(id)).workflows, workspaceId)
  expect(plan.nodes.map(node => node.state)).toEqual(['done','done','done'])
  expect(plan.nodes[2].dependencies).toEqual(['hero','image'])
  for (const [i, row] of release.steps.entries()) {
    const node = plan.nodes[i]
    const card = board.locator('[data-board-work="' + node.workId + '"]')
    await expect(card).toContainText('原生回复 · ' + row.summary)
    const saved = await page.evaluate(({ scope, workId, reportId }) =>
      window.electron.superAgent.workerReply!(scope, workId!, reportId!), { scope: workspaceId, workId: node.workId, reportId: node.reportId })
    expect(saved?.text).toBe('原生回复 · ' + row.summary)
  }
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  expect(await readFile(join(repo, 'hero.css'), 'utf8')).toContain('text-align: left')
  expect(await readFile(join(repo, 'index.html'), 'utf8')).toContain('fetchpriority=high')
  await capture('complete')
  if (release.withQuestion) {
    const records = await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)
    const developer = records.works.find(work => work.id === plan.nodes[0].workId)!
    expect(developer.questionResponses).toHaveLength(1)
    expect(records.executions.filter(row => row.workId === developer.id)).toHaveLength(2)
    expect(records.deliveries.filter(row => row.inputId === developer.questionResponses![0].inputId)).toMatchObject([{ workId: developer.id, status: 'delivered' }])
    expect((await page.evaluate(id => window.electron.superAgent.schedule(id), workspaceId)).occupied).toBe(0)
    return
  }
  await expect(hero.locator('[data-report-action], [data-worker-report]')).toHaveCount(0)
  await expect(hero).not.toContainText('janus-worker-report/1')
  await expect(board).toBeVisible()
  await capture('result')
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3)
  await brief.click()
  await expect(board).not.toBeVisible()
  await expect(draft).toHaveText('窄屏也要能看清主峰。')
  const transcript = surface.locator('[data-superagent-view="conversation"]')
  await expect(transcript.locator('[data-worker-receipt]:visible')).toHaveCount(3)
  await expect(transcript.locator('.conversation-work-toggle:visible').filter({ hasText: release.proposal ? '并行工作' : '任务编排' })).toHaveCount(1)
  await expect(transcript.locator('.conversation-work-toggle:visible')).not.toContainText([release.proposal ? 'writePaths' : 'environmentSelection'])
  expect(await transcript.locator('[data-worker-receipt]').evaluateAll(cards => cards.every(card => card.clientHeight < 110))).toBe(true)
  await capture('chat')
  await expect(surface.getByRole('button', { name: '返回工作区', exact: true })).toHaveCount(0)
  await surface.getByRole('button', { name: '收起主对话', exact: true }).click()
  await expect(board.locator('[data-board-key]:visible')).toHaveCount(3)
  await expect(board.locator('[data-board-count]')).toHaveText('3/3')
  expect(await draft.evaluate((field, original) => field === original, editor)).toBe(true)
  const processLog = board.locator('[data-board-key]').first().locator('.conversation-work').first()
  await expect(processLog.locator('.conversation-work-toggle')).toHaveAttribute('aria-expanded', 'false')
  await processLog.locator('.conversation-work-toggle').click()
  const command = processLog.locator('.conversation-tool').filter({ hasText: 'hero.css' }).first()
  await command.locator('summary').click()
  await expect(command.locator('pre').first()).toContainText('hero.css')
}

const desktopCases = {
  projects: 'one global request previews two projects and releases the second native worker only with versioned evidence',
  navigation: 'ordinary chat recalls, continues and stops work; app quit restores history without executing until explicitly continued',
  budget: 'context budget routes long originals once and preserves continuation, stop and restart',
  proposal: 'reviewed split waits for approval, runs parallel Workers and verifies both edits',
  release: 'native board runs two parallel Workers and waits for both before verification',
  handoff: 'native board resumes a finished question turn and shares its original answer with verification',
  adviceFailure: 'failure advice explains an explicit failure without retrying',
  adviceGap: 'ordinary ready reports do not trigger content review or gap advice',
  library: 'native named workflow keeps its decision and answer through deletion, repair and verification',
  settings: 'chat changes shared capacity and Worker defaults, then isolates a task and its next turn',
}

for (const [scenario, title] of Object.entries(desktopCases)) test(title, async () => {
  const checkNavigation = scenario === 'navigation'
  const settings = scenario === 'settings'
  const adviceRequests: any[] = []
  let reviewRequests = 0
  const issue = scenario === 'adviceFailure' ? 'failure' : scenario === 'adviceGap' ? 'gap' : undefined
  const explanation = issue === 'failure' ? 'The checksum tool could not start.' : 'The requested checksum is missing.'
  const suggestion = issue === 'failure' ? 'Check the checksum tool permissions.' : 'Ask for the checksum of worker-desktop.txt.'
  const projects = scenario === 'projects'
  const projectIds: string[] = []
  const settingsTurn = Promise.withResolvers<void>()
  const capacityQuote = '把 Worker 并发上限调到 4，其他设置保持不变。'
  const nextQuote = '把首页检查这个 Worker 的推理强度调到高，下轮生效。'
  let workerModel = ''
  const defaultQuote = () => `把 Codex Worker 的默认模型设为 ${workerModel}，推理强度用高。`
  const named = scenario === 'library'
  const release = scenario === 'release' || scenario === 'handoff' || scenario === 'proposal' || named
    ? nativeRelease(scenario === 'handoff' || named, named, scenario === 'proposal') : undefined
  test.setTimeout(300000)
  const cli = await hookCliFixture(), f = { repo: '' }
  f.repo = await realpath(cli.cwd)
  await controlledGit(f.repo, ['init', '-b', 'main'])
  await controlledGit(f.repo, ['config', 'user.name', 'P4 Desktop'])
  await controlledGit(f.repo, ['config', 'user.email', 'p4@example.invalid'])
  await writeFile(join(f.repo, 'baseline.txt'), 'fixture\n')
  await controlledGit(f.repo, ['add', 'baseline.txt']); await controlledGit(f.repo, ['commit', '-m', 'Fixture'])
  const second = join(dirname(f.repo), 'beta-project')
  if (projects) {
    await mkdir(second)
    await controlledGit(second, ['init', '-b', 'main'])
    await writeFile(join(second, 'baseline.txt'), 'desktop\n')
    await controlledGit(second, ['add', 'baseline.txt'])
    await controlledGit(second, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'Beta'])
  }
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
        const scope = projects && !body.stream && JSON.stringify(body).includes('Resolve the scope of one message to Janus')
        const route = checkNavigation && !body.stream && JSON.stringify(body).includes('Classify a user input received')
        if (scope || route) {
          const content = JSON.stringify(scope ? { kind: 'projects', workspaceIds: projectIds } : { kind: 'new' })
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ id: 'scope', object: 'chat.completion', model: 'fixture-model',
            choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
            output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: content, annotations: [] }] }] }))
          return
        }
        if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'health', object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }] })); return }
        const reportCheck = JSON.stringify(body.instructions ?? body.messages ?? body.input ?? '').includes('Check a Worker delivery against the supplied user requests only')
        const adviceCheck = JSON.stringify(body.instructions ?? body.messages ?? body.input ?? '').includes('Give private SuperAgent advice')
        if (adviceCheck) adviceRequests.push(body)
        if (adviceCheck || reportCheck || body.tools?.some((tool: any) => (tool.name ?? tool.function?.name) === 'submit_review')) {
          if (!adviceCheck) reviewRequests++
          const message = adviceCheck ? JSON.stringify(issue
            ? { reason: explanation, suggestion, draft: 'Do not send this text.', citations: [0] }
            : { reason: '当前要求没有约定具体宽度。', suggestion: '确认窄屏验收宽度。', draft: adviceDraft, citations: [0] })
            : 'This local fixture has no independent review verdict.'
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
            const global = projects && value.split('\n').find(line => line.startsWith('Global proposal inputId: '))
            if (global) context = { inputId: JSON.parse(global.slice('Global proposal inputId: '.length)) }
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
            if (value.blocked || value.work?.id || (value.resourceId && value.status) ||
              (settings && (value.scope || value.models || value.selection)) || (named && value.workflows?.[0]?.id)) result = value
            else Object.values(value).forEach(readResult)
          }
        }
        const outputs = body.input ? body.input.filter((row: any) => row.type === 'function_call_output') : body.messages.filter((row: any) => row.role === 'tool')
        outputs.forEach(readResult)
        const previous = previousTools.get(context.inputId)
        let name: string | undefined, args: unknown, reply = 'General chat still available'
        if (projects) {
          if (!step) { name = 'workspaces_read'; args = {} }
          else if (step === 1) {
            if (!projectIds.every(id => JSON.stringify(outputs).includes(id))) throw new Error('Incomplete project directory')
            name = 'work_group'
            args = { inputId: context.inputId, title: 'Two project delivery', steps: [
              { key: 'lib', workspaceId: projectIds[0], title: 'Build package', goal: 'Write the package marker in worker-desktop.txt', action: 'new', outputs: ['worker-desktop.txt'] },
              { key: 'app', workspaceId: projectIds[1], title: 'Integrate package', goal: 'Write the integration marker in worker-desktop.txt', action: 'new', dependencies: ['lib'] },
            ] }
          }
          reply = 'Review the work group to start both projects.'
        } else if (settings) {
          const inputId = context.inputId
          if (steps.size === 1) {
            if (!step) { name = 'worker_settings_update'; args = { scope: 'capacity', inputId, sourceQuote: capacityQuote, capacity: 4 } }
            else if (result?.capacity === 4) reply = '并发上限已调到 4，所有工作区共用这 4 个名额。'
          } else if (steps.size === 2) {
            if (!step) { name = 'worker_settings_read'; args = { workerBackend: 'codex' } }
            else {
              const row = result?.models?.find((item: any) => item.efforts.includes('high') && item.efforts.includes('low'))
              if (row) { workerModel = row.model; reply = workerModel + ' 支持低和高两档推理强度，可以按任务选择。' }
            }
          } else if (steps.size === 3) {
            if (!step) {
              name = 'worker_settings_update'
              args = { inputId, sourceQuote: defaultQuote(), scope: 'defaults', workerBackend: 'codex', model: workerModel, effort: 'high' }
            } else if (result?.selection?.effort === 'high') reply = '已保存。新建的 Codex Worker 将使用 ' + workerModel + '，推理强度为高。'
          } else if (steps.size === 4) {
            if (!step) {
              name = 'work_route'
              args = { inputId, action: 'new', key: 'homepage', title: '首页检查', goal: '检查首页布局', workerSettings: { effort: 'low' },
                environmentSelection: { mode: 'reuse', path: f.repo, branch: 'main', includeChanges: true } }
            } else if (result?.workerSettings?.[0]?.matched) {
              workId = result.workId
              reply = '首页检查这一次使用低强度。'
            }
          } else if (!step) { name = 'worker_settings_read'; args = { workId } }
          else if (step === 1 && result?.executionId) {
            name = 'worker_settings_update'
            args = { scope: 'worker', inputId, sourceQuote: nextQuote, workId, executionId: result.executionId, effort: 'high' }
          } else if (result?.pending && result.timing === 'next-turn') reply = '已为首页检查设置高强度，当前这一轮继续使用低强度。'
        } else if (named) {
          if (!step) { name = 'project_workflow_read'; args = { name: '先选再做' } }
          else if (step === 1) {
            const rule = result?.workflows?.[0]
            if (!rule || rule.version !== 2) throw new Error('Missing selected workflow in tool output')
            name = 'project_workflow_run'
            args = { inputId: context.inputId, id: rule.id, version: rule.version, goal: '改版首页',
              environmentSelection: { mode: 'reuse', path: f.repo, branch: 'main', includeChanges: true } }
          }
          reply = '先提两版，等你选择。'
        } else if (release && steps.size === 1) {
          reply = '先确定标题和首图的调整方案，确认后再开始。'
        } else if (release?.proposal) {
          if (!step) {
            name = 'work_parallel'
            args = { inputId: context.inputId, request: { kind: 'plan', title: '首页发布', goal: '更新首页并验收',
              reason: '样式与图片可以分别修改，最后一并验收。', nodes: release.nodes.map(node => ({ ...node, dependencies: [],
                writePaths: node.key === 'hero' ? ['hero.css'] : node.key === 'image' ? ['index.html'] : [] })) } }
          }
          reply = '分工建议已列出，等你确认。'
        } else if (release) {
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
        if (settings && name === 'work_route') {
          args = { ...args as object, context: { goal: '检查首页布局', constraints: [], backgroundInputIds: [],
            outcome: { target: '首页', acceptance: ['检查标题与首图'], assumptions: [], maxRepairRounds: 0 } } }
        } else if (name === 'work_route' && ['new', 'continue', 'reopen'].includes((args as { action: string }).action)) {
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
      if (settings && nativeRequests.length === 1) await settingsTurn.promise
      else if (settings || JSON.stringify(body.input).includes('P4_CONTINUE')) { hold = res; return }
      const prompt = release?.withQuestion ? JSON.stringify(body.input) : ''
      const asking = prompt.includes(releaseSteps[0].goal) && !prompt.includes(verificationAnswer) && !prompt.includes(releaseSteps[2].goal)
      const suffix = named && prompt.includes('round 1.') ? '_repair' : ''
      const name = asking ? completed('desktop_question') ? undefined : 'report_work'
        : settings ? undefined : !completed('desktop_edit' + suffix) ? 'exec_command' : !completed('desktop_report' + suffix) ? 'report_work' : undefined
      const tool = name && tools.find((row: any) => row.name === name)
      if (name && !tool) throw new Error(`Tool missing: ${name}`)
      const id = asking ? 'desktop_question' : (name === 'exec_command' ? 'desktop_edit' : 'desktop_report') + suffix
      const args = release ? await release.reply(body.input, name) : name === 'exec_command' ? (process.platform === 'win32' ? { cmd: 'Set-Content -LiteralPath worker-desktop.txt -Value DESKTOP_WORKER_EDIT', shell: 'powershell.exe', login: false } : { cmd: 'echo DESKTOP_WORKER_EDIT > worker-desktop.txt', shell: '/bin/sh', login: false })
        : issue === 'failure' ? { reportId, kind: 'failure', summary: explanation, report: { ...fixtureWorkerReport(explanation),
          checks: [{ method: 'Check file checksum', status: 'failed', result: explanation, evidence: [] }] } }
        : issue === 'gap' ? { reportId, kind: 'ready', summary: 'Desktop work ready', report: { ...fixtureWorkerReport('Created worker-desktop.txt.'),
          checks: [{ method: 'Optional environment check', status: 'failed', result: 'Unavailable', evidence: [] },
            { method: 'Extra platform', status: 'not_run', result: 'Only local checks', evidence: [] }] } }
        : { reportId: projects ? randomUUID() : reportId, kind: 'ready', summary: 'Desktop work ready', report: fixtureWorkerReport('Desktop Worker report: created worker-desktop.txt through the managed native process.') }
      const item = tool ? { id, call_id: id, type: 'function_call', name: tool.name, namespace: tool.namespace, status: 'completed', arguments: JSON.stringify(args) }
        : { id: 'desktop_message', type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: release && args && 'summary' in args ? '原生回复 · ' + args.summary : 'Done', annotations: [] }] }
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
      ...(projects ? [`[projects.${JSON.stringify(second)}]`, 'trust_level="trusted"'] : []),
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
    }, { path: f.repo, board: !!release || settings })
    if (projects) projectIds.push(workspaceId, await page.evaluate(async path =>
      (await window.electron.workspace.create({ name: 'Beta fixture', path })).id, second))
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
    await page.locator('.ws').filter({ hasText: release || settings ? 'Alpine Studio' : 'SuperAgent P4 fixture' }).first().click()
    await enableSuperAgentPlugin(application, page)
    if (!await page.getByRole('button', { name: 'Super Agent', exact: true }).isVisible()) await page.locator('.janus-island').dblclick()
    await page.getByRole('button', { name: 'Super Agent', exact: true }).click()
    if (issue || scenario === 'handoff') await page.evaluate(async () => {
      const api = window.electron.superAgent!
      await api.updateWorkerPolicy({ ...await api.workerPolicy(), proactive: true })
    })
    if (projects) {
      const surface = page.locator('[data-superagent-workspace]')
      const draft = surface.locator('[data-conversation-input]:visible')
      await draft.fill('Build worker-desktop.txt in SuperAgent P4 fixture. Then integrate it in Beta fixture and write the marker there.')
      await draft.press('Enter')
      const proposal = surface.locator('[data-work-group="proposed"]')
      await expect(proposal).toContainText('Integrate package', { timeout: 20_000 })
      await expect(proposal).toContainText('SuperAgent P4 fixture')
      await expect(proposal).toContainText('Beta fixture')
      expect(nativeRequests).toHaveLength(0)
      expect((await page.evaluate(() => window.electron.superAgent.searchHistory({}))).total).toBe(0)
      await page.screenshot({ path: test.info().outputPath('projects-proposal.png'), animations: 'disabled' })
      await proposal.getByRole('button', { name: 'Confirm and run' }).click()
      const read = () => page.evaluate(async () => (await window.electron.superAgent.workGroups())[0])
      await expect.poll(async () => {
        const group = await read()
        if (group.steps[1].state === 'active') expect(group.steps[0].state).toBe('done')
        for (const allow of await page.locator('[data-worker-approval]').filter({ has:page.getByRole('radio', { name: 'Allow once', exact: true, checked: true }) }).locator('[data-approval-confirm]').all())
          if (await allow.isEnabled().catch(() => false)) await allow.click({ timeout: 1000 }).catch(() => undefined)
        return group.state === 'blocked' ? JSON.stringify(group.steps.map(s => s.diagnostic)) : group.state
      }, { timeout: 60_000 }).toBe('completed')
      const group = await read()
      const file = group.steps[0].result!.artifacts[0]
      expect(file.path).toBe('worker-desktop.txt')
      expect(group.steps.map(s => s.workspaceId)).toEqual(projectIds)
      expect(nativeRequests.some(body => JSON.stringify(body.input).includes(file.sha256))).toBe(true)
      for (const root of [f.repo, second]) expect(await readFile(join(root, file.path), 'utf8')).toContain('DESKTOP_WORKER_EDIT')
      const pageResult = await page.evaluate(() => window.electron.superAgent.searchHistory({ query: 'worker-desktop.txt' }))
      expect(pageResult.total).toBe(2)
      expect(errors).toEqual([])
      return
    }
    if (settings) {
      const surface = page.locator('[data-superagent-workspace]')
      const draft = surface.locator('[data-conversation-input]:visible')
      const send = async (text: string) => { await draft.fill(text); await draft.press('Enter') }
      await expect(surface.locator('[data-superagent-standby]')).toBeVisible()
      await send(capacityQuote)
      await expect(surface).toContainText('并发上限已调到 4', { timeout: 15_000 })
      expect((await page.evaluate(id => window.electron.superAgent.schedule(id), workspaceId)).maxConcurrentWorkers).toBe(4)
      await send('找一个同时支持低和高推理强度的 Codex 模型。')
      await expect(surface).toContainText('支持低和高两档', { timeout: 25_000 })
      await send(defaultQuote())
      await expect(surface).toContainText('新建的 Codex Worker 将使用', { timeout: 25_000 })
      expect(await page.evaluate(() => window.electron.superAgent.workerDefaults('codex'))).toMatchObject({ model: workerModel, effort: 'high' })
      expect(nativeRequests).toHaveLength(0)
      expect((await page.evaluate(id => window.electron.superAgent.snapshot(id), workspaceId)).works).toHaveLength(0)
      await page.screenshot({ path: test.info().outputPath('settings-chat.png'), animations: 'disabled' })
      await send('安排一个 Worker 检查首页布局，仅这次使用低推理强度。')
      await expect.poll(() => nativeRequests.length, { timeout: 35_000 }).toBe(1)
      expect(nativeRequests[0]).toMatchObject({ model: workerModel, reasoning: { effort: 'low' } })
      await expect.poll(() => workId).not.toBe('')
      const worker = (await page.evaluate(id => window.electron.superAgent.workers(id), workspaceId)).find(row => row.workId === workId)!
      const identity = { workspaceId, workId, executionId: worker.executionId }
      await send(nextQuote)
      await expect.poll(() => page.evaluate(id => window.electron.superAgent.workerSettings(id), identity), { timeout: 15_000 })
        .toMatchObject({ pending: true, selection: { model: workerModel, effort: 'high' } })
      expect((await page.evaluate(id => window.electron.superAgent.workers(id), workspaceId))[0].conversation.effort).toBe('low')
      expect(nativeRequests).toHaveLength(1)
      await surface.getByRole('button', { name: '管理「首页检查」' }).click()
      await page.locator('[data-worker-management]:visible').getByRole('button', { name: /模型设置/ }).click()
      const panel = page.locator('[data-worker-model-body]')
      await expect(panel).toContainText('下轮生效')
      await page.screenshot({ path: test.info().outputPath('settings-next.png'), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await page.keyboard.press('Escape')
      settingsTurn.resolve()
      await expect.poll(() => page.evaluate(async id => (await window.electron.superAgent.workers(id))[0].conversation.turnId, workspaceId)).toBeNull()
      await page.evaluate(input => window.electron.superAgent.continueWorker(input), {
        workId, workspaceId, conversationId: worker.conversationId, eventId: randomUUID(), text: '再检查一次窄屏。' })
      await expect.poll(() => nativeRequests.length, { timeout: 25_000 }).toBe(2)
      expect(nativeRequests[1]).toMatchObject({ model: workerModel, reasoning: { effort: 'high' } })
      const next = (await page.evaluate(id => window.electron.superAgent.workers(id), workspaceId))[0]
      expect(next.executionId).not.toBe(worker.executionId)
      expect(errors).toEqual([])
      await page.evaluate(id => window.electron.superAgent.controlWorker({ ...id, type: 'stop' }), { ...identity, executionId: next.executionId })
      return
    }
    if (release) {
      if (named) {
        await verifyNamed(page, workspaceId, f.repo, release, async () => {
          const count = nativeRequests.length
          await Promise.all([application!.waitForEvent('close'), application!.evaluate(({ app }) => app.quit()).catch(() => undefined)])
          application = await electron.launch({ args: [resolve(process.env.JANUS_DESKTOP_ENTRY ?? '.'), `--user-data-dir=${join(cli.root, 'profile')}`], env })
          releaseDesktopPipes(application)
          await seedIntroducedLearning(application.context())
          page = await application.firstWindow({ timeout: 45000 })
          await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 1000))
          await page.waitForFunction(() => Boolean(window.electron?.superAgent))
          await page.locator('.ws').filter({ hasText: 'Alpine Studio' }).first().click()
          await expect(page.locator('[data-superagent-workspace]')).toBeVisible()
          expect(nativeRequests).toHaveLength(count)
          return page
        })
        const prompts = nativeRequests.map(request => JSON.stringify(request.input))
        for (const round of [0, 1]) expect(prompts.some(text => text.includes(releaseSteps[2].goal)
          && text.includes('round ' + round + '.') && text.includes('突出标题') && text.includes(verificationAnswer))).toBe(true)
        expect(janusCalls.map((call: any) => call.name)).toEqual(['project_workflow_read', 'project_workflow_run', undefined])
        expect(errors).toEqual([])
        return
      }
      await verifyRelease(page, workspaceId, f.repo, release)
      if (release.withQuestion) {
        const prompts = nativeRequests.map(request => JSON.stringify(request.input))
        expect(adviceRequests).toHaveLength(1)
        expect(adviceRequests[0].tools ?? []).toHaveLength(0)
        expect(JSON.stringify(adviceRequests[0])).toContain('需要检查哪个屏幕宽度？')
        expect(JSON.stringify(prompts)).not.toContain(adviceDraft)
        expect(prompts.some(text => text.includes(releaseSteps[2].goal) && text.includes(verificationAnswer))).toBe(true)
        expect(prompts.some(text => text.includes(releaseSteps[1].goal) && !text.includes(releaseSteps[2].goal) && text.includes(verificationAnswer))).toBe(false)
      }
      expect(errors).toEqual([])
      // One plain reply, followed by a single planning call and its response.
      expect(janusRequests).toHaveLength(3)
      expect(janusCalls.map((call: any) => call.name)).toEqual([undefined, release.proposal ? 'work_parallel' : 'work_plan', undefined])
      expect(new Set(janusCalls.map((call: any) => call.inputId)).size).toBe(2)
      return
    }
    let work = page.getByRole('region', { name: 'SuperAgent work', exact: true })
    await expect(page.locator('[data-superagent-standby]')).toBeVisible()
    await expect(page.locator(removedWorkers)).toHaveCount(0)
    const surface = page.locator('[data-superagent-workspace]')
    const toolbar = page.locator('[data-superagent-toolbar]')
    const draft = surface.locator('[data-conversation-input]')
    // Keep navigation/draft acceptance independent of the context/dispatch protocol regression.
    if (checkNavigation) {
    await draft.fill('P7 draft remains while panels change')
    await setHistory(page, true)
    await expect(page.getByRole('region', { name: 'Saved work' })).toBeVisible()
    await setHistory(page, false)
    await expect(work).not.toBeVisible()
    await expect(draft).toHaveText('P7 draft remains while panels change')
    await mkdir('artifacts/superagent-controls', { recursive: true })
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/dark-collapsed.png' })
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
    await setHistory(page, true)
    await expect(draft).toBeVisible()
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/narrow-history.png' })
    await page.getByRole('button', { name: 'Back to chat', exact: true }).click()
    await expect(draft).toHaveText('P7 draft remains while panels change')
    await page.screenshot({ animations: 'disabled', path: 'artifacts/superagent-controls/narrow-chat.png' })
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1800, 1000))
    await expect(page.locator(removedWorkers)).toHaveCount(0)
    }
    const send = async (text: string) => {
      const input = page.locator('[data-superagent-workspace] [data-conversation-input]:visible')
      await input.fill(text); await expect(input).toHaveText(text); await input.press('Enter')
    }
    await send(issue ? 'P4_NEW: create worker-desktop.txt and report its checksum.' : longInput)
    await expect(page.locator('[data-superagent-workspace]')).toContainText('Desktop feature arranged', { timeout: 45000 })
    const board = surface.locator('[data-superagent-board][data-board-open="true"]')
    if (!checkNavigation && !issue) {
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
      for (const allow of await page.getByRole('region', { name: 'Worker decisions' }).locator('[data-worker-approval]').filter({ has:page.getByRole('radio', { name: 'Allow once', exact: true, checked: true }) }).locator('[data-approval-confirm]').all()) {
        if (await allow.isEnabled().catch(() => false)) await allow.click({ timeout: 1000 }).catch(() => undefined)
      }
      return await page.evaluate(async scope => (await window.electron.superAgent.snapshot(scope)).reports.length, workspaceId)
    }, { timeout: 90000 }).toBe(1)
    await expect(board.locator('[data-board-key]')).toBeVisible()
    if (issue === 'gap') {
      await expect.poll(async () => (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0].stopConfirmed).toBe(true)
      const state = await page.evaluate(id => window.electron.superAgent!.snapshot(id), workspaceId)
      expect(state.reports[0].kind).toBe('ready')
      expect(state.works[0].review).toBeUndefined()
      expect(reviewRequests).toBe(0)
      expect(adviceRequests).toHaveLength(0)
      expect(errors).toEqual([])
      return
    }
    if (issue) {
      const advice = board.locator('[data-advice="' + issue + '"]')
      await expect(advice).toContainText(suggestion, { timeout: 20_000 })
      await expect(advice).not.toContainText('Do not send this text.')
      await expect(advice.getByRole('button')).toHaveCount(1)
      await advice.getByText('View sources').click()
      await expect(advice).toContainText('report its checksum')
      expect(adviceRequests).toHaveLength(1)
      expect(adviceRequests[0].tools ?? []).toHaveLength(0)
      expect(JSON.stringify(adviceRequests[0])).toContain(explanation)
      await mkdir('artifacts/superagent-hifi', { recursive: true })
      await board.screenshot({ path: 'artifacts/superagent-hifi/desktop-advice-' + issue + '.png', animations: 'disabled' })
      await advice.getByRole('button', { name: 'Dismiss' }).click()
      await expect(advice).toHaveCount(0)
      const state = await page.evaluate(id => window.electron.superAgent!.snapshot(id), workspaceId)
      expect(state.inputs).toHaveLength(1)
      expect(state.executions).toHaveLength(1)
      expect(state.reports).toHaveLength(1)
      expect(state.reports[0].kind).toBe('failure')
      expect(JSON.stringify(nativeRequests)).not.toContain(suggestion)
      expect(errors).toEqual([])
      return
    }
    await setHistory(page, true)
    await page.locator('[data-history-manage]').click()
    await expect(work).toContainText('Desktop feature')
    await work.locator('[data-task-filter=completed]').click()
    await expect(work.getByRole('status')).toHaveText('Reported ready', { timeout: 15000 })
    await setHistory(page, false)
    const checkout = (await page.evaluate(scope => window.electron.superAgent.environments(scope), workspaceId)).environments[0].checkout.path
    expect(await readFile(join(checkout, 'worker-desktop.txt'), 'utf8')).toContain('DESKTOP_WORKER_EDIT')
    await expect.poll(async () => (await page.evaluate(scope => window.electron.superAgent.workers(scope), workspaceId))[0].stopConfirmed).toBe(true)
    expect(await page.evaluate(async scope => (await window.electron.superAgent.snapshot(scope)).works[0].review, workspaceId)).toBeUndefined()
    expect(reviewRequests).toBe(0)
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
    // weave:agent-superagent-continuity. Exercise the real preload/IPC and Git checkout.
    const beforePreview = nativeRequests.length
    await setHistory(page, true)
    const history = page.getByRole('region', { name: 'Saved work' })
    await history.getByRole('searchbox').fill('Desktop feature')
    const record = history.locator('[data-saved-work]').filter({ hasText: 'Desktop feature' })
    await expect(record).toContainText('Desktop feature')
    await record.click()
    await history.getByLabel('View all projects').click()
    const timeline = history.getByRole('region', { name: 'Continue work', exact: true })
    await timeline.getByText(/Executions · 1/).click()
    await expect(timeline.locator('[data-worker-result]')).toContainText('Done')
    await expect(timeline).not.toContainText('Desktop Worker report:')
    await timeline.locator('[data-history-continue]').click()
    const extension = process.env.JANUSX_SUPERAGENT_DECISIONS === '1'
    if (extension) {
      const recipe = history.locator('[data-history-recipe="fix-and-review"]')
      await expect(recipe).toHaveText('Fix and review')
      await recipe.click()
    } else await history.getByRole('button', { name: 'New fix', exact: true }).click()
    await history.getByPlaceholder('What should happen next?').fill('Fix the desktop feature in a separate work')
    await history.getByRole('button', { name: 'Preview plan' }).click()
    const proposed = page.locator('[data-work-group="proposed"]')
    await expect(proposed).toContainText('Fix the desktop feature in a separate work')
    if (extension) {
      await expect(proposed).toContainText('Review the fix')
      await expect(proposed).toContainText('Independently check the current code')
    }
    await expect(proposed).toContainText(checkout)
    await proposed.getByRole('radio', { name: 'Decline this request' }).click()
    await proposed.getByRole('button', { name: 'Discard plan' }).click()
    await expect(proposed).toHaveCount(0)
    await expect(draft).toHaveText('Draft survives reading and locating a result')
    expect(nativeRequests).toHaveLength(beforePreview)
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
    await setHistory(page, true)
    await page.locator('[data-history-manage]').click()
    await work.locator('[data-task-filter=completed]').click()
    await expect(work.getByRole('status')).toHaveText('Stopped', { timeout: 15000 })
    await setHistory(page, false)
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
    await setHistory(page, true)
    await page.locator('[data-history-manage]').click()
    work = page.getByRole('region', { name: 'SuperAgent work', exact: true })
    await expect(work.getByRole('status')).toHaveAttribute('title', 'Not running after restart')
    await setHistory(page, false)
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
    settingsTurn.resolve()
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
