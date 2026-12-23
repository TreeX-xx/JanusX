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
      if (step === 'unread') await expect(toggle.locator('i')).toBeVisible()
      if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
      const panel = page.locator('[data-worker-inbox]')
      const row = panel.locator('[data-inbox-kind="ready"]')
      const blockedRow = panel.locator('[data-inbox-kind="blocked"]')
      const status = (kind = 'ready') => page.evaluate(async ({ id, kind }) => {
        const item = (await window.electron.superAgent!.inbox(id)).find(row => row.kind === kind)
        return [!!item?.receivedAt, !!item?.readAt]
      }, { id: workspaceId, kind })
      if (step === 'unread') {
        await expect(panel.locator('summary strong')).toHaveText('2')
        await expect(blockedRow).toContainText('Workspace is occupied')
        await expect(row).toBeVisible()
        await panel.screenshot({ path: test.info().outputPath('worker-inbox.png') })
        await blockedRow.getByRole('button', { name: 'Mark as read' }).click()
      }
      await expect(blockedRow).toHaveCount(0)
      await expect.poll(() => status('blocked')).toEqual([true, true])
      await expect.poll(() => status()).toEqual([true, step === 'read'])
      await expect(row).toHaveCount(step === 'read' ? 0 : 1)
      if (step === 'open') {
        await expect(row).toContainText('Saved before shutdown')
        await row.getByRole('button', { name: 'Go to work' }).click()
        await expect(page.locator('[data-work-id="' + work.id + '"]:visible, [data-saved-work][aria-expanded="true"]:visible').first()).toBeVisible()
        await expect(page.locator('#superagent-workers, #superagent-workers-toggle')).toHaveCount(0)
        await row.getByRole('button', { name: 'View report' }).click()
        const reader = page.getByRole('dialog', { name: 'Offline result' })
        await expect(reader.locator('[data-worker-report-body]')).toContainText('Exact original evidence')
        await expect.poll(() => status()).toEqual([true, true])
        await expect(row).toHaveCount(0)
        await expect(reader).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(reader).not.toBeVisible()
        await expect(toggle).toHaveAttribute('aria-expanded', 'true')
        await expect(page.locator('[data-history-back]')).toBeFocused()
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
