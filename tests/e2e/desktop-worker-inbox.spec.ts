import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SuperAgentPersistence } from '../../src/main/janus/superagent/persistence'
import { SuperAgentStore } from '../../src/main/janus/superagent/store'
import { SuperAgentSchedulingStore } from '../../src/main/janus/superagent/scheduling-store'
import { test } from './fixtures/design-market'
import { expect, type ElectronApplication } from './fixtures/desktop-test'
import { createDesktopTestEnv, seedIntroducedLearning } from './desktop-test-env'
import { enableSuperAgentPlugin } from './superagent-plugin'

test('recovers a saved Worker result across restarts, then keeps it read without another execution', async ({ market }) => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'janus-worker-inbox-'))
  const profile = join(root, 'profile'), path = join(root, 'project')
  let application: ElectronApplication | undefined
  async function launch() {
    application = await market.launch({ args: ['--user-data-dir=' + profile], env: createDesktopTestEnv(root) })
    // Crashpad on macOS can keep Playwright's pipes open across restarts.
    const child = application.process()
    child.once('exit', () => { child.stdout?.destroy(); child.stderr?.destroy() })
    await seedIntroducedLearning(application.context())
    const page = await application.firstWindow()
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1500, 900))
    await page.waitForFunction(() => Boolean(window.electron?.superAgent))
    return page
  }
  try {
    await mkdir(path)
    const setup = await launch()
    await enableSuperAgentPlugin(application!, setup)
    const workspaceId = await setup.evaluate(async path => {
      await window.electron.system.setLanguage('en')
      const workspace = await window.electron.workspace.create({ name: 'Offline project', path })
      await window.electron.workspace.load(workspace.id)
      localStorage.setItem('janus:superagent-view', JSON.stringify({ modeVersion: 1, started: true, restoreTab: true }))
      return workspace.id
    }, path)
    await application!.close()
    application = undefined

    // The producing process exits with only records.json and the immutable resource published.
    const store = new SuperAgentStore(new SuperAgentPersistence(join(profile, 'janusx', 'superagent')))
    const { input } = await store.receiveInput({ workspaceId, workspacePath: path },
      { eventId: randomUUID(), workspaceId, conversationId: 'original', text: 'Review project' })
    const work = await store.createWork(workspaceId, { creationId: randomUUID(), sourceInputId: input.id, title: 'Offline result', goal: 'Review' })
    const execution = await store.recordExecution(workspaceId, { executionId: randomUUID(), workId: work.id,
      expectedRevision: work.revision, instanceId: randomUUID(), cwd: path, providerSessionId: null, nativeTurnId: null })
    await store.recordReport(workspaceId, { reportId: randomUUID(), executionId: execution.id, kind: 'ready',
      summary: 'Saved before shutdown', text: 'Exact original evidence' })
    const blocked = await store.createWork(workspaceId, { creationId: randomUUID(), sourceInputId: input.id, title: 'Pending access', goal: 'Inspect' })
    await new SuperAgentSchedulingStore(store.directory).change(data => {
      data.entries.push({ workspaceId, workId: blocked.id, inputId: input.id, conversationId: input.conversationId,
        order: data.nextOrder++, expectedRevision: blocked.revision, status: 'blocked', diagnostic: 'Workspace is occupied', updatedAt: Date.now() })
    })
    await store.close()

    for (const step of ['unread', 'open', 'read']) {
      const page = await launch()
      const toggle = page.locator('[data-work-history]')
      await expect(toggle).toBeVisible()
      if (step === 'unread') await expect(page.locator('[data-work-tasks] i')).toBeVisible()
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      const menu = page.locator('[data-history-list]')
      await expect(menu.locator('[data-saved-work]').filter({ hasText: 'Offline result' })).toHaveCount(1)
      await expect(menu.locator('[data-worker-inbox]')).toHaveCount(0)
      if (step !== 'read') await page.locator('[data-history-manage]').click()
      const panel = page.locator('[data-history-manager]')
      const row = panel.locator('[data-inbox-kind="ready"]')
      const blockedRow = panel.locator('[data-inbox-kind="blocked"]')
      const status = (kind = 'ready') => page.evaluate(async ({ id, kind }) => {
        const item = (await window.electron.superAgent!.inbox(id)).find(row => row.kind === kind)
        return [!!item?.receivedAt, !!item?.readAt]
      }, { id: workspaceId, kind })
      if (step === 'unread') {
        await expect(panel.locator('[data-task-open] i')).toHaveCount(2)
        await expect(panel.locator('[data-task-open]').filter({ hasText: 'Offline result' })).toHaveCount(1)
        await panel.screenshot({ path: test.info().outputPath('worker-inbox.png') })
        await panel.locator('[data-task-open]').filter({ hasText: 'Pending access' }).click()
        await expect(panel.locator('[data-task-detail]')).toContainText('Workspace is occupied')
        await blockedRow.getByRole('button', { name: 'Mark as read' }).click()
      }
      await expect(blockedRow).toHaveCount(0)
      await expect.poll(() => status('blocked')).toEqual([true, true])
      await expect.poll(() => status()).toEqual([true, step === 'read'])
      if (step !== 'read') await panel.locator('[data-task-open]').filter({ hasText: 'Offline result' }).click()
      await expect(row).toHaveCount(step === 'read' ? 0 : 1)
      if (step === 'open') {
        await expect(panel.locator('[data-task-detail]')).toContainText('Offline result')
        await row.getByRole('button', { name: 'Go to work' }).click()
        const detail = page.locator('[data-history-detail="' + work.id + '"]')
        await expect(page.locator('[data-work-id="' + work.id + '"]:visible, [data-history-detail="' + work.id + '"]:visible').first()).toBeVisible()
        await expect(page.locator('#superagent-workers, #superagent-workers-toggle')).toHaveCount(0)
        if (!await detail.isVisible()) {
          await page.locator('[data-history-up]').click()
          await page.locator('[data-saved-work]').filter({ hasText: 'Offline result' }).first().click()
        }
        await expect(detail.locator('[data-worker-fallback]')).toContainText('Saved before shutdown')
        await expect(page.locator('[data-worker-report-body]')).toHaveCount(0)
        await expect.poll(() => status()).toEqual([true, true])
        await expect(row).toHaveCount(0)
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      }
      const records = await page.evaluate(id => window.electron.superAgent!.snapshot(id), workspaceId)
      expect(records.executions.map(row => row.id)).toEqual([execution.id])
      expect(records.inputs).toHaveLength(1)
      await application!.close()
      application = undefined
    }
  } finally {
    await application?.close()
    await rm(root, { recursive: true, force: true })
  }
})
