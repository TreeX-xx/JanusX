// weave:workbench-conversation-fork
import { expect, test, type Page } from '@playwright/test'
import type { ForkRequest, ForkSession, ForkGitReview } from '../../src/shared/conversation-fork'

const primary = '[data-agent-session="codex"]'
const other = '[data-agent-session="codex-second"]'
async function setup(page: Page, params = '') {
  await page.goto('/codex-conversation.html?initialView=conversation&split=horizontal&forkTools' + params)
  await expect(page.locator(primary).getByRole('combobox').first()).toBeVisible()
  await page.evaluate(() => {
    const fixture = (window as any).codexFixture
    fixture.reviewProject('C:/fixture')
    const requests: ForkRequest[] = []
    const original: ForkSession = { id: 'original', terminalId: 'codex', threadId: 'native-thread', cwd: 'C:/fixture',
      title: 'Refactor workspace search', mainline: true }
    const branch: ForkSession = { id: 'branch', threadId: 'secondary-thread', terminalId: 'codex-second', cwd: 'C:/fixture',
      title: 'Incremental index', fork: { name: 'Incremental index', parentId: original.id, parentThreadId: original.threadId,
        createdAt: '2026-07-01T12:00:00Z', parentLabel: original.title, parentCwd: original.cwd, rootId: original.id, point: 'reply',
        checkout: { target: original.cwd, repository: 'git', targetBranch: 'main', base: 'a'.repeat(40),
          branch: 'fork-search-209a7c81', targetIdentity: 'parent', sourceIdentity: 'child' } } }
    const git: ForkGitReview = { head: 'b'.repeat(40), target: 'c'.repeat(40), base: 'a'.repeat(40), dirty: false,
      targetDirty: false, blocked: false, canAbort: false, conflicts: [], merged: false, files: [{ path: 'src/search/index.ts', added: 4, removed: 1 }] }
    const listeners = new Set<() => void>()
    Object.assign(window.electron, { session: { ...window.electron.session, onEvent: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    } } })
    const answers = [{ id: 'last', text: 'Update only files whose content hash changed.' }, { id: 'earlier', text: 'Build a full index.' }]
    const second: ForkSession = { ...branch, id: 'alternative', threadId: 'third-thread', terminalId: undefined, title: 'Batch file events',
      fork: { ...branch.fork!, name: 'Batch file events', checkout: undefined } }
    const children = new URLSearchParams(location.search).has('multipleForks') ? [branch, second] : [branch]
    const inspect = { requests, git, branch, answers, fail: false, stale: false, delayed: false, terminal: false, empty: false,
      reply(id: string) {
        branch.lastTurnId = id
        answers.unshift({ id, text: 'A new finding ' + id })
        listeners.forEach(listener => listener())
      },
      pendingOpen: undefined as Promise<void> | undefined }
    Object.assign(window, { forkFixture: inspect })
    const conversation = window.electron.terminal.conversation
    Object.assign(window.electron.terminal, {
      onSideChat: () => () => {},
      sideChat: async () => ({ status: 'done', text: 'A side answer worth keeping.' }),
      conversation: async (id: string) => {
        const state = await conversation(id)
        if (state && id === original.terminalId) {
          if (inspect.stale) return { ...state, threadId: 'changed-thread' }
          if (inspect.terminal) return { ...state, mode: 'terminal' }
        }
        return state
      },
      fork: async (request: ForkRequest) => {
        requests.push(request)
        const family = request.owner.terminalId === original.terminalId
          ? { current: original, children: inspect.empty ? [] : children } : { current: branch, parent: original, children: [] }
        switch (request.action) {
          case 'family': return family
          case 'prepare': return { cwd: original.cwd, base: { head: 'a'.repeat(40), branch: 'main', dirty: true }, quoted: request.point.kind === 'side' }
          case 'review': return request.sessionId === second.id
            ? { branch: second, origin: original, answers: [{ id: 'last', text: 'Batch by path.' }] }
            : { branch, origin: original, git: branch.fork?.checkout ? git : undefined,
            quotes: branch.fork?.quoted ? [{ question: 'Can we index a subset?', answer: 'A side answer worth keeping.' }] : undefined,
            originalAnswer: { id: 'prior', text: 'Rebuild everything after each edit.' },
            checks: [{ command: 'npm test', status: 'completed', output: '22 passed' }],
            answers: [...answers] }
          case 'open':
          case 'create': {
            await inspect.pendingOpen
            if (inspect.fail) throw new Error('Could not resume the copy.')
            const row = request.action === 'open' && request.sessionId === original.id ? original : branch
            return { ...row, workspaceId: request.action === 'create' && inspect.delayed ? 'not-ready' : 'ws', sessionId: row.id }
          }
          case 'mainline':
            branch.mainline = request.sessionId === branch.id
            original.mainline = !branch.mainline
            return family
          case 'diff': return 'diff --git a/src/search/index.ts b/src/search/index.ts\n@@ -13,1 +13,4 @@\n-buildAll()\n+for (const file of files) {\n+  if (!changed(file)) continue\n+  updateIndex(file)\n+}'
          case 'merge': return { ...git, merged: true, files: [] }
          case 'abort': return { ...git, canAbort: false, conflicts: [] }
        }
      },
    })
    fixture.editPreview()
  })
  await page.getByRole('button', { name: 'Remount' }).click()
}
async function requests(page: Page, action: string) {
  return page.evaluate(key => (window as any).forkFixture.requests.filter((r: ForkRequest) => r.action === key), action)
}

test('a reply forks at its own boundary, pins the checkout and never sends a message', async ({ page }) => {
  await setup(page)
  const pane = page.locator(primary)
  const fork = pane.getByRole('button', { name: 'Fork from this reply' })
  await expect(fork).toHaveCount(3)
  await fork.nth(1).click()
  const dialog = page.getByRole('dialog', { name: 'Create a fork' })
  await expect(dialog).toContainText('Answer to Original question')
  await dialog.getByLabel('Fork name').fill('Index alternative')
  await dialog.getByRole('button', { name: /Separate worktree/ }).click()
  await expect(dialog).toContainText('Uncommitted changes stay')
  await dialog.getByRole('button', { name: 'Create and open' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await requests(page, 'create')).toEqual([expect.objectContaining({
    name: 'Index alternative', point: { kind: 'reply', turnId: 'turn-1', itemId: 'answer-1' },
    worktree: { branch: 'main', head: 'a'.repeat(40) },
  })])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toHaveLength(0)
})

test('a failed side promotion preserves its answer and allows retrying the same completed turn', async ({ page }) => {
  await setup(page)
  const pane = page.locator(primary)
  await pane.getByRole('button', { name: 'Side chat', exact: true }).click()
  const side = pane.locator('aside[data-side-chat-open]')
  await side.getByRole('textbox').fill('What is the tradeoff?')
  await side.getByRole('textbox').press('Enter')
  const promote = side.getByRole('button', { name: 'Turn into fork' })
  await expect(promote).toHaveText('')
  await expect(promote.locator('svg')).toBeVisible()
  await promote.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Turn into fork')
  await side.getByRole('textbox').fill('Unsent')
  await expect(promote).toBeDisabled()
  await expect(promote).toHaveAccessibleDescription('Send or clear your side chat draft first.')
  await promote.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Send or clear your side chat draft first.')
  await side.getByRole('textbox').fill('')
  await page.mouse.move(8, 8)
  await page.keyboard.press('Tab')
  await promote.focus()
  await expect(page.getByRole('tooltip')).toHaveText('Turn into fork')
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Create a fork' })
  await expect(dialog).toContainText('quoted text')
  await page.evaluate(() => { (window as any).forkFixture.fail = true })
  await dialog.getByRole('button', { name: 'Create and open' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Could not resume the copy.')
  await expect(side).toContainText('A side answer worth keeping.')
  await page.evaluate(() => { (window as any).forkFixture.fail = false })
  await dialog.getByRole('button', { name: 'Create and open' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(side).toHaveCount(0)
  const created = await requests(page, 'create')
  expect(created).toHaveLength(2)
  expect(created[0].point).toMatchObject({ kind: 'side', requestId: expect.any(String) })
  expect(created[1].point).toEqual(created[0].point)
})

test('review appends edited findings only to the verified original draft and preserves existing text', async ({ page }) => {
  await setup(page)
  const editor = page.locator(primary).getByRole('combobox').first()
  await editor.fill('Original draft')
  const review = page.locator(other).getByRole('button', { name: 'Review forks' })
  await expect(review).not.toHaveAttribute('aria-haspopup')
  await review.click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect.poll(() => panel.evaluate(el => {
    const { x, width } = el.getBoundingClientRect()
    return x > innerWidth / 2 && Math.abs(x + width - innerWidth) < 2
  })).toBe(true)
  expect(new Set((await requests(page, 'review')).map((r: ForkRequest) => r.owner.terminalId))).toEqual(new Set(['codex-second']))
  await panel.getByText('Compare with the latest original reply').click()
  await expect(panel.getByText('Rebuild everything after each edit.')).toBeVisible()
  await panel.getByText(/Verification commands in the fork/).click()
  await expect(panel.getByText('22 passed')).toBeVisible()
  await panel.getByLabel('Text to bring back').fill('Cancelled text')
  await panel.getByRole('button', { name: 'Reset text' }).click()
  await expect(editor).toHaveText('Original draft')
  await expect(panel.getByLabel('Text to bring back')).toHaveValue('Update only files whose content hash changed.')
  await panel.getByLabel('Text to bring back').fill('Compare hashes before updating.')
  await page.evaluate(() => { (window as any).forkFixture.stale = true })
  await panel.getByRole('button', { name: 'Add to original draft' }).click()
  await expect(panel.getByRole('alert')).toContainText('conversation changed')
  await expect(editor).toHaveText('Original draft')
  await page.evaluate(() => Object.assign((window as any).forkFixture, { stale: false, terminal: true }))
  await panel.getByRole('button', { name: 'Add to original draft' }).click()
  await expect(panel.getByRole('button', { name: 'Added to draft' })).toBeDisabled()
  await expect(editor).toContainText('Original draft')
  await expect(editor).toContainText('Compare hashes before updating.')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands)).toContainEqual({ type: 'mode', mode: 'conversation' })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toHaveLength(0)
})

test('the toolbox can start from the latest completed reply without a prior fork', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => {
    const win = window as any
    win.forkFixture.empty = true
    win.codexFixture.forkTool()
  })
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByRole('button', { name: 'Refresh review' }).click()
  await expect(panel.getByText('No forks in this session')).toBeVisible()
  await panel.getByRole('button', { name: 'Fork from latest reply' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create a fork' })
  await expect(dialog).toContainText('Answer to Later question')
  await dialog.getByRole('button', { name: 'Create and open' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await requests(page, 'create')).toMatchObject([{ owner: { terminalId: 'codex' }, point: { kind: 'reply', turnId: 'turn-2' } }])
})

test('Janus uses the visible fork selection only in its project and keeps sibling drafts separate', async ({ page }) => {
  await setup(page, '&multipleForks')
  const context = () => page.evaluate(() => (window as any).codexFixture.forkContext())
  await expect.poll(context).toMatchObject({ owner: { terminalId: 'codex' } })
  expect((await context()).selectedId).toBeUndefined()
  await page.evaluate(() => (window as any).codexFixture.forkTool())
  const panel = page.getByRole('region', { name: 'Review forks' })
  const draft = panel.getByLabel('Text to bring back')
  const pick = async (name: string) => {
    await panel.getByLabel('Select a fork').click()
    await page.getByRole('option', { name }).click()
  }
  await draft.fill('Edited first approach')
  await pick('Batch file events')
  await expect(draft).toHaveValue('Batch by path.')
  expect((await context()).selectedId).toBe('alternative')
  expect(await page.evaluate(() => (window as any).codexFixture.forkContext('other'))).toBeUndefined()
  await draft.fill('Edited second approach')
  await pick('Incremental index')
  await expect(draft).toHaveValue('Edited first approach')
  expect((await context()).selectedId).toBe('branch')
  await page.evaluate(() => (window as any).codexFixture.collapseTools())
  await expect.poll(async () => (await context())?.selectedId).toBeUndefined()
})

test('a new turn updates the open review without displacing an edit or keeping a stale confirmation', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => (window as any).codexFixture.forkTool())
  const panel = page.getByRole('region', { name: 'Review forks' })
  const draft = panel.getByLabel('Text to bring back')
  await expect(draft).toHaveValue('Update only files whose content hash changed.')
  const submit = async (id: string) => {
    const count = (await requests(page, 'review')).length
    await page.evaluate(turn => (window as any).forkFixture.reply(turn), id)
    await expect.poll(async () => (await requests(page, 'review')).length).toBeGreaterThan(count)
  }
  await submit('newest')
  await expect(draft).toHaveValue('A new finding newest')
  await draft.fill('My edited summary')
  await submit('later')
  await expect(draft).toHaveValue('My edited summary')
  await expect(draft).toBeFocused()
  await panel.getByRole('button', { name: /Code changes/ }).click()
  await panel.getByRole('button', { name: 'Merge into original' }).click()
  await expect(panel.getByRole('button', { name: 'Confirm merge' })).toBeVisible()
  await submit('final')
  await expect(panel.getByRole('button', { name: 'Confirm merge' })).toHaveCount(0)
  expect(await requests(page, 'merge')).toHaveLength(0)
})

test('a hidden review retains the edit but forgets a merge confirmation and revalidates on return', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => (window as any).codexFixture.forkTool())
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByLabel('Text to bring back').fill('Local changes')
  await panel.getByRole('button', { name: /Code changes/ }).click()
  await panel.getByRole('button', { name: 'Merge into original' }).click()
  await expect(panel.getByRole('button', { name: 'Confirm merge' })).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.collapseTools())
  await expect(panel).toHaveCount(0)
  await page.evaluate(() => {
    const win = window as any
    win.forkFixture.git.head = 'd'.repeat(40)
    win.codexFixture.forkTool()
  })
  await expect(panel.getByText(/dddddddd/)).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Confirm merge' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Bring back findings' }).click()
  await expect(panel.getByLabel('Text to bring back')).toHaveValue('Local changes')
  await page.evaluate(() => (window as any).codexFixture.selectForkTarget(null))
  await expect(panel).toContainText('Select a local session')
  await expect(panel.getByLabel('Text to bring back')).toHaveCount(0)
  await page.evaluate(() => (window as any).codexFixture.selectForkTarget('codex'))
  await expect(panel.getByLabel('Text to bring back')).toHaveValue('Local changes')
  expect(await requests(page, 'merge')).toHaveLength(0)
})

test('a delayed draft cannot switch the user back after leaving the reviewed session', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => {
    const win = window as any
    win.forkFixture.pendingOpen = new Promise(resolve => { win.finishOpen = resolve })
  })
  await page.locator(other).getByRole('button', { name: 'Review forks' }).click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByRole('button', { name: 'Add to original draft' }).click()
  await expect.poll(() => requests(page, 'open')).toHaveLength(1)
  await page.evaluate(() => (window as any).codexFixture.selectForkTarget(null))
  await expect(panel).toContainText('Select a local session')
  await page.evaluate(() => (window as any).finishOpen())
  await expect(page.locator(primary).getByRole('combobox').first()).toHaveText('')
  await expect(panel).toContainText('Select a local session')
})

test('code review lazy-loads diffs and requires explicit confirmation of both revisions', async ({ page }) => {
  await setup(page)
  await page.locator(primary).getByRole('button', { name: 'Review forks' }).click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByRole('button', { name: /Code changes/ }).click()
  expect(await requests(page, 'diff')).toHaveLength(0)
  await panel.getByRole('button', { name: /src\/search/ }).click()
  await expect(panel.locator('pre[aria-label="src/search/index.ts"]')).toContainText('+  updateIndex(file)')
  await panel.getByRole('button', { name: 'Merge into original' }).click()
  expect(await requests(page, 'merge')).toHaveLength(0)
  await expect(panel).toContainText('bbbbbbbbbb')
  await panel.getByRole('button', { name: 'Confirm merge' }).click()
  await expect(panel).toContainText('Merged into the original branch')
  expect(await requests(page, 'merge')).toMatchObject([{ revision: { head: 'b'.repeat(40), target: 'c'.repeat(40) } }])
})

test('compact Chinese UI keeps both actions reachable and a shared folder offers no merge', async ({ page }) => {
  await setup(page, '&theme=light&lang=zh-CN')
  await page.setViewportSize({ width: 390, height: 618 })
  const pane = page.locator(primary)
  await pane.getByRole('button', { name: '从这条回复分叉' }).first().click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('button', { name: '创建并打开' })).toBeInViewport()
  expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await modal.getByRole('button', { name: '取消' }).click()
  await expect(modal).toHaveCount(0)
  await page.evaluate(() => { delete (window as any).forkFixture.branch.fork.checkout })
  await pane.getByRole('button', { name: '分叉审查' }).click()
  const panel = page.getByRole('region', { name: '分叉审查' })
  await expect(panel.getByRole('button', { name: '返回对话' })).toBeVisible()
  await panel.getByRole('button', { name: /代码变更/ }).click()
  await expect(panel).toContainText('共享同一份文件')
  await expect(panel.getByRole('button', { name: '合并到原分支' })).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '起草审查请求' })).toBeInViewport()
  await panel.getByRole('button', { name: '返回对话' }).click()
  await expect(pane).toBeVisible()
})

test('review can inspect side provenance and promote a conversation without merging or submitting', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => Object.assign((window as any).forkFixture.branch.fork, { point: 'side', quoted: true }))
  await page.locator(primary).getByRole('button', { name: 'Review forks' }).click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByText(/Quoted side chat/).click()
  await expect(panel.getByText('Can we index a subset?')).toBeVisible()
  await expect(panel.getByText('A side answer worth keeping.')).toBeVisible()
  await panel.getByRole('button', { name: 'Set as main line · Incremental index' }).click()
  await expect(panel).toBeVisible()
  await expect.poll(() => requests(page, 'open')).toHaveLength(1)
  expect(await requests(page, 'mainline')).toMatchObject([{ sessionId: 'branch' }])
  expect(await requests(page, 'open')).toMatchObject([{ sessionId: 'branch' }])
  expect(await requests(page, 'merge')).toHaveLength(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toHaveLength(0)
})

test('drafts a scoped review in the fork only, preserving both drafts and without sending', async ({ page }) => {
  await setup(page)
  const editor = page.locator(other).getByRole('combobox').first()
  const original = page.locator(primary).getByRole('combobox').first()
  await original.fill('Main task')
  await editor.fill('Existing fork draft')
  await page.locator(primary).getByRole('button', { name: 'Review forks' }).click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByRole('button', { name: /Code changes/ }).click()
  await panel.getByRole('button', { name: 'Draft a review request' }).click()
  await expect(panel).toBeVisible()
  await expect(editor).toContainText('Existing fork draft')
  await expect(editor).toContainText('from ' + 'a'.repeat(40) + ' to ' + 'b'.repeat(40))
  await expect(editor).toContainText('without editing files')
  await expect(original).toHaveText('Main task')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toHaveLength(0)
})

test('review blocks ignored files and requires confirmation before aborting its conflict', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => { (window as any).forkFixture.git.protectedFiles = ['.env'] })
  await page.locator(primary).getByRole('button', { name: 'Review forks' }).click()
  const panel = page.getByRole('region', { name: 'Review forks' })
  await panel.getByRole('button', { name: /Code changes/ }).click()
  await expect(panel.getByText('.env', { exact: true })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Merge into original' })).toBeDisabled()
  await page.evaluate(() => Object.assign((window as any).forkFixture.git,
    { protectedFiles: [], canAbort: true, conflicts: ['README.md'], blocked: true }))
  await panel.getByRole('button', { name: 'Refresh review' }).click()
  await expect(panel.getByText('README.md')).toBeVisible()
  await panel.getByRole('button', { name: 'Abort merge' }).click()
  expect(await requests(page, 'abort')).toHaveLength(0)
  await panel.getByRole('button', { name: 'Confirm abort' }).click()
  await expect(panel).toContainText('Merge aborted.')
  expect(await requests(page, 'abort')).toMatchObject([{ revision: { head: 'b'.repeat(40), target: 'c'.repeat(40) } }])
})

test('a delayed workspace notification retries navigation without creating a duplicate fork', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => { (window as any).forkFixture.delayed = true })
  await page.locator(primary).getByRole('button', { name: 'Fork from this reply' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Create a fork' })
  await dialog.getByRole('button', { name: 'Create and open' }).click()
  await expect(dialog.getByRole('alert')).toContainText('The fork was created.')
  await expect(dialog.getByLabel('Fork name')).toBeDisabled()
  await dialog.getByRole('button', { name: 'Open session' }).click()
  await expect(dialog).toHaveCount(0)
  expect(await requests(page, 'create')).toHaveLength(1)
  expect(await requests(page, 'open')).toMatchObject([{ sessionId: 'branch' }])
})
