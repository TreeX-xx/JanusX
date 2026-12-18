import { test, expect } from '@playwright/test'

test('an explicit Design tag opens a known page directly without starting an Agent turn', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&designCapability')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('show src/Login.tsx #des')
  await page.getByRole('option', { name: /Design preview.*current work/ }).waitFor()
  await input.press('Enter')
  await expect(input.locator('[data-capability="design"]')).toBeVisible()
  expect(await page.evaluate(() => (window as any).capabilityDesignSessions())).toEqual([])
  await input.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).capabilityDesignSessions())).toEqual([
    expect.objectContaining({ page: 'preview', source: 'src/Login.tsx' }),
  ])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('a Figma capability tag resolves the project reference and checks the native thread on send', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toBeVisible()
  const url = 'https://www.figma.com/design/File123/Settings?node-id=1-2'
  await page.evaluate(link => {
    const fixture = window as typeof window & { capabilityCalls: unknown[] }
    fixture.capabilityCalls = []
    Object.assign(window.electron, { design: { ...window.electron.design, figmaContext: async () => {
      fixture.capabilityCalls.push('lookup')
      return { url: link }
    } } })
    window.electron.terminal.codexFigma = async (_id, threadId, epoch, action) => {
      fixture.capabilityCalls.push([threadId, epoch, action])
      return 'ready'
    }
  }, url)
  await input.fill('Implement settings #fig')
  await expect(page.getByRole('option', { name: /Figma.*specified Figma design/ })).toBeVisible()
  await input.press('Enter')
  await expect(input.locator('[data-capability="figma"]')).toBeVisible()
  expect(await page.evaluate(() => (window as any).capabilityCalls)).toEqual([])
  await input.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends[0])).toContain(url)
  expect(await page.evaluate(() => (window as any).capabilityCalls)).toEqual(['lookup', ['native-thread', 0, 'check']])
  await expect(page.locator('[data-prompt-capability="figma"]')).toBeVisible()
  await expect(page.getByText('Capabilities selected for this request', { exact: false })).toHaveCount(0)
})

test('Ctrl+J inserts a newline at the selection without sending, with spellcheck disabled', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toHaveAttribute('spellcheck', 'false')
  await input.fill('beforeREMOVEafter')
  await input.evaluate(el => { const r=document.createRange(); r.setStart(el.firstChild!,6); r.setEnd(el.firstChild!,12); const s=getSelection()!; s.removeAllRanges(); s.addRange(r) })
  await input.press('Control+j')
  await expect(input).toHaveText('before\nafter', { useInnerText: true })
  await input.pressSequentially('X')
  await expect(input).toHaveText('before\nXafter', { useInnerText: true })
  await input.press('Backspace')
  await input.press('Control+j')
  await expect(input).toHaveText('before\n\nafter', { useInnerText: true })
  await input.dispatchEvent('keydown', { key: 'j', ctrlKey: true, isComposing: true })
  await input.dispatchEvent('keydown', { key: 'j', ctrlKey: true, keyCode: 229 })
  await expect(input).toHaveText('before\n\nafter', { useInnerText: true })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  const selection = await input.evaluate(el => getComputedStyle(el, '::selection').backgroundColor)
  const channels = selection.match(/[\d.]+/g)!.map(Number)
  const rgb = selection.startsWith('color(') ? channels.map(value => value * 255) : channels
  expect(Math.max(...rgb.slice(0, 3)) - Math.min(...rgb.slice(0, 3))).toBeLessThan(15)
  await input.press('Enter')
  await page.evaluate(() => (window as any).codexFixture.finish())
  await page.getByRole('button', { name: 'Edit message', exact: true }).click()
  const editor = page.getByRole('textbox', { name: 'Edit message text', exact: true })
  await expect(editor).toHaveAttribute('spellcheck', 'false')
  await editor.fill('edit text')
  await editor.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 5))
  await editor.press('Control+j')
  await expect(editor).toHaveValue('edit\ntext')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['before\n\nafter'])
})

for (const [engine, label] of [['codex', 'Codex'], ['claude', 'Claude'], ['opencode', 'OpenCode']]) test(`${label} submits consecutive messages while the native response is still active`, async ({ page }) => {
  await page.goto(`/codex-conversation.html?engine=${engine}&initialView=conversation`)
  const input = page.getByRole('combobox', { name: `Message ${label}`, exact: true })
  const messages = ['First task', 'Change direction', 'Additional constraint']
  for (const [index, text] of messages.entries()) {
    await input.fill(text)
    if (index === 1) await page.getByRole('button', { name: 'Send', exact: true }).click()
    else await input.press('Enter')
    await expect(page.getByText(text, { exact: true })).toHaveCount(1)
    await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(messages.slice(0, index + 1))
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  }
  await expect(page.getByRole('combobox', { name: 'Delivery mode' })).toHaveCount(0)
  await expect(page.locator('[data-outgoing-message][data-delivery="queued"]')).toHaveCount(0)
  await expect(input).toHaveText('')
})

test('recovers a draft and sends again after an accepted message loses its native echo', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toBeVisible()
  await page.evaluate(() => {
    const fixture = (window as any).codexFixture
    fixture.retryStatus('retry')
    const terminal = (window as any).electron.terminal
    const original = terminal.conversationCommand
    terminal.conversationCommand = async (id: string, command: { type: string; text: string }) => {
      if (command.type !== 'send') return original(id, command)
      terminal.conversationCommand = original
      fixture.calls.sends.push(command.text)
      return terminal.conversation(id)
    }
  })
  await input.fill('Keep this draft'); await input.press('Enter')
  await expect(page.locator('[data-delivery="accepted"]')).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.retryStatus('failed'))
  const unconfirmed = page.locator('[data-delivery="unconfirmed"]')
  await expect(unconfirmed).toContainText('Keep this draft')
  await input.fill('A new request'); await input.press('Enter')
  await expect(page.getByText('A new request', { exact: true })).toBeVisible()
  await unconfirmed.getByRole('button', { name: 'Edit / restore draft' }).click()
  await expect(input).toHaveText('Keep this draft')
  await expect(unconfirmed).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['Keep this draft', 'A new request'])
})

for (const [engine, label] of [['pi', 'Pi'], ['dsh', 'DeepSeek']]) test(`${label} waits for idle when its adapter cannot accept live input`, async ({ page }) => {
  await page.goto(`/codex-conversation.html?engine=${engine}&initialView=conversation`)
  const input = page.getByRole('combobox', { name: `Message ${label}`, exact: true })
  await input.fill('First task'); await input.press('Enter')
  await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
  await input.fill('Next task'); await input.press('Enter')
  await expect(page.locator('[data-outgoing-message][data-delivery="queued"]')).toHaveCount(1)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First task'])
  await page.evaluate(() => (window as any).codexFixture.finish())
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First task', 'Next task'])
})

test('chat file and web links open through IPC without navigating or losing the draft', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await input.fill('Show files'); await input.press('Enter')
  await page.evaluate(() => {
    const fixture = (window as any).codexFixture
    fixture.delta('[Relative](report.md:12) [Windows](C:/fixture/report.md:3) [File URL](file:///C:/fixture/My%20Report.md) [Web](https://example.com)')
    fixture.finish()
    ;(window as any).electron.file.openPreviewLink = async (url: string) => { fixture.calls.opens.push(url) }
  })
  await input.fill('Keep my draft')
  const url = page.url()
  for (const name of ['Relative', 'Windows', 'File URL', 'Web']) await page.getByRole('link', { name, exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.opens)).toEqual([
    'C:/fixture/report.md', 'C:/fixture/report.md', 'C:/fixture/My Report.md', 'https://example.com',
  ])
  expect(page.url()).toBe(url)
  await expect(input).toHaveText('Keep my draft')
})

test('chat reveals a linked macOS application bundle and directory, and previews files inside the bundle', async ({ page }) => {
  const bundle = '/tmp/JanusX Builds/JanusX.app'
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await input.fill('Show the build')
  await input.press('Enter')
  await page.evaluate(bundle => {
    const fixture = (window as any).codexFixture
    const href = encodeURI(bundle)
    fixture.delta(`再打开这个本地构建即可体验：[JanusX 新版（Apple 芯片）](${href})。\n\n[构建目录](/tmp/JanusX%20Builds/) · [清单](${href}/Contents/Info.plist)`)
    fixture.finish()
    window.electron.file.stat = async path => ({ isFile: path.endsWith('Info.plist') })
    window.electron.file.reveal = async path => {
      fixture.calls.opens.push(`reveal:${path}`)
      return { success: true }
    }
  }, bundle)
  await page.getByRole('link', { name: 'JanusX 新版（Apple 芯片）', exact: true }).click()
  await page.getByRole('link', { name: '构建目录' }).click({ button: 'middle' })
  await page.getByRole('link', { name: '清单' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.opens)).toEqual([
    `reveal:${bundle}`, 'reveal:/tmp/JanusX Builds/', `${bundle}/Contents/Info.plist`,
  ])
})

test('consecutive messages survive remount and dispatch after receipt without waiting for idle', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 700 })
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await page.evaluate(() => (window as any).codexFixture.holdSend())
  await input.fill('First'); await input.press('Enter')
  await expect(input).toHaveText('')
  await expect(page.getByText('First', { exact: true })).toBeVisible()
  await input.fill('Second'); await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Second', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First'])
  await page.getByRole('button', { name: 'Remount', exact: true }).click()
  await expect(page.getByText('Second', { exact: true })).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.releaseSend())
  await expect(page.getByText('First', { exact: true })).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First', 'Second'])
  await expect(page.getByRole('combobox', { name: 'Delivery mode' })).toHaveCount(0)
  await input.fill('/new')
  await expect(page.getByRole('option', { name: /\/new/ })).toHaveAttribute('aria-disabled', 'true')
  await input.fill('Third'); await input.press('Enter')
  await expect(input).toHaveText('')
  await expect(page.getByText('Third', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'artifacts/codex-dual-mode/outbox-narrow.png' })
  await expect(page.getByText('Second', { exact: true })).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First', 'Second', 'Third'])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((command: any) => command.type === 'send').map((command: any) => command.delivery))).toEqual([undefined, undefined, undefined])
  await page.evaluate(() => (window as any).codexFixture.finish())
  await input.fill('/new'); await input.press('Enter')
  await expect(page.locator('[data-empty=true]')).toBeVisible()
  await expect(input).toHaveText('')
  await expect(page.getByText('Third', { exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['First', 'Second', 'Third'])
})


for (const [engine, label] of [['opencode', 'OpenCode'], ['pi', 'Pi'], ['dsh', 'DSH']]) {
  test(`${label} shares the conversation display and exposes only supported controls`, async ({ page }) => {
    await page.goto(`/codex-conversation.html?engine=${engine}`)
    await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
    const input = page.getByRole('combobox', { name: `Message ${engine === 'dsh' ? 'DeepSeek' : label}`, exact: true })
    await expect(input).toBeFocused()
    await expect(page.getByRole('button', { name: 'Choose model', exact: true })).toHaveCount(engine === 'opencode' ? 1 : 0)
    await input.fill('Continue this task'); await input.press('Enter')
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await page.evaluate(() => { (window as any).codexFixture.delta('Native reply'); (window as any).codexFixture.finish() })
    await expect(page.getByText('Native reply', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy message' }).last()).toBeVisible()
    await page.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
    await expect(page.locator('.xterm')).toBeVisible()
    await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
    await expect(page.getByText('Native reply', { exact: true })).toBeVisible()
    await page.evaluate(() => (window as any).codexFixture.fail())
    await input.fill('blocked')
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  })
}

test('OpenCode selects native models and custom variants while preserving the draft', async ({ page }) => {
  await page.goto('/codex-conversation.html?engine=opencode&initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message OpenCode', exact: true })
  await input.fill('Keep this draft')
  await page.getByRole('button', { name: 'Choose model', exact: true }).click()
  await page.getByRole('option', { name: /Deep · fixture/ }).click()
  await page.getByRole('button', { name: 'Choose reasoning effort', exact: true }).click()
  await page.getByRole('option', { name: 'careful', exact: true }).click()
  await expect(input).toHaveText('Keep this draft')
  await expect(page.getByRole('button', { name: 'Choose reasoning effort', exact: true })).toHaveText('careful')
  await page.getByRole('button', { name: 'Choose reasoning effort', exact: true }).click()
  await page.getByRole('option', { name: 'Default effort', exact: true }).click()
  expect(await page.evaluate(() => (window as any).codexFixture.calls)).toMatchObject({ sends: [], settings: [
    { model: 'fixture/deep', effort: 'default' }, { model: 'fixture/deep', effort: 'careful' }, { model: 'fixture/deep', effort: 'default' },
  ] })
})

test('message actions copy, edit in place, show receipt time and thinking inline', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/codex-conversation.html')
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await expect(input).toBeFocused()
  await input.fill('Original question')
  await input.press('Enter')
  await expect(page.locator('[data-conversation-running]')).toBeVisible()
  await expect(page.getByLabel(/^Run duration /)).toBeVisible()
  await expect(page.locator('header')).not.toContainText('Ready')
  await page.getByRole('region', { name: 'Conversation history' }).getByText('Original question', { exact: true }).hover()
  await page.getByRole('button', { name: 'Copy message', exact: true }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Original question')
  await expect(page.getByRole('button', { name: 'Edit message', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['Original question'])
  await page.evaluate(() => { (window as any).codexFixture.delta('A useful answer'); (window as any).codexFixture.finish() })
  await input.fill('Keep my draft')
  await page.getByRole('button', { name: 'Edit message', exact: true }).click()
  const editor = page.getByRole('textbox', { name: 'Edit message text', exact: true })
  await expect(editor).toHaveValue('Original question')
  await expect(editor).toBeFocused()
  await expect(input).toHaveText('Keep my draft')
  await editor.fill('Unsent change')
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit message', exact: true })).toBeFocused()
  await expect(input).toHaveText('Keep my draft')
  await expect(page.locator('[data-conversation-running]')).toHaveCount(0)
  await expect(page.locator('article time')).toHaveAttribute('datetime', /T/)
  const duration = page.getByLabel(/^Turn time /)
  await expect(duration).toBeVisible()
  const finishedDuration = await duration.textContent()
  await page.waitForTimeout(1100)
  await expect(duration).toHaveText(finishedDuration!)
  await page.locator('article').getByRole('button', { name: 'Copy message', exact: true }).click()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('A useful answer')
  await page.getByRole('region', { name: 'Conversation history' }).getByText('Original question', { exact: true }).hover()
  await page.screenshot({ path: 'artifacts/codex-dual-mode/message-actions.png' })
})

test('switches one pane while streaming, keeps drafts and native terminal mounted, never creates another runtime', async ({ page }) => {
  await page.goto('/codex-conversation.html')
  const terminal = page.locator('.xterm')
  await expect(terminal).toBeVisible()
  await terminal.evaluate(el => el.setAttribute('data-original', 'yes'))
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  await expect(terminal).toBeHidden()
  await page.screenshot({ path: 'artifacts/codex-dual-mode/conversation-empty-dark.png' })
  await page.getByRole('combobox', { name: 'Message Codex' }).fill('Build a release report')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.evaluate(() => (window as any).codexFixture.delta('I am checking the **release changes**.'))
  await expect(page.getByText('release changes', { exact: true })).toBeVisible()
  await page.locator('[data-conversation-input]').fill('Keep this draft')
  await page.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
  await expect(terminal).toBeVisible()
  await expect(terminal).toHaveAttribute('data-original', 'yes')
  await page.evaluate(() => (window as any).codexFixture.delta('\n\nThe report is ready.\n\n### Release overview\n\nThe report brings the release notes, test results, and remaining work together in one place.\n\n- **Changes** — grouped by feature and fix\n- **Validation** — build and regression results\n- **Next steps** — follow-up work for the next release'))
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  await expect(page.locator('[data-conversation-input]')).toHaveText('Keep this draft')
  await expect(page.getByText('The report is ready.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Other workspace' }).click()
  await page.evaluate(() => (window as any).codexFixture.finish())
  await page.getByRole('button', { name: 'Other workspace' }).click()
  await expect(page.locator('[data-conversation-running]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Remount' }).click()
  await expect(page.locator('[data-conversation-input]')).toHaveText('Keep this draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls)).toMatchObject({ create: 0, kill: 0, sends: ['Build a release report'] })
  await page.screenshot({ path: 'artifacts/codex-dual-mode/conversation-dark.png' })
})

test('keeps history readable during streaming, returns to latest, and grows the composer in a narrow pane', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 700 })
  await page.goto('/codex-conversation.html')
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  const initialHeight = await input.evaluate(el => el.clientHeight)
  await input.fill('Review the release\nCheck the build\nCheck the tests\nSummarize the changes\nList the follow-up work')
  await expect.poll(() => input.evaluate(el => el.clientHeight)).toBeGreaterThan(initialHeight)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => input.evaluate(el => el.clientHeight)).toBe(initialHeight)
  await page.evaluate(() => (window as any).codexFixture.delta(Array.from({ length: 40 }, (_, i) => `Review item ${i + 1}: checked the release changes.`).join('\n\n')))
  const history = page.getByRole('region', { name: 'Conversation history' })
  await history.evaluate(el => { el.scrollTop = 0 })
  const latest = page.getByRole('button', { name: 'Back to latest' })
  await expect(latest).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.delta('\n\nFinal review complete.'))
  await expect.poll(() => history.evaluate(el => el.scrollTop)).toBe(0)
  await expect(latest).toHaveAttribute('data-unread', 'true')
  await latest.focus()
  await page.keyboard.press('Enter')
  await expect(latest).toBeHidden()
  await expect.poll(() => history.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2)
  await expect(page.getByText('Final review complete.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Stop response' }).click()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: 'artifacts/codex-dual-mode/conversation-narrow.png' })
})

test('shows file changes and approval, opens the existing viewer, rejects sending on disconnect and during IME', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 600 })
  await page.goto('/codex-conversation.html?theme=light')
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  const input = page.getByRole('combobox', { name: 'Message Codex' })
  await input.fill('输入中的草稿')
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  await page.evaluate(() => (window as any).codexFixture.fileApproval())
  await page.locator('.conversation-work-toggle').click()
  await page.locator('.conversation-work-body details > summary').click()
  await expect(page.locator('.conversation-work-body').getByText('+<h1>Release report</h1>', { exact: true })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Pending approval' }).getByText('+<h1>Release report</h1>', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'C:/fixture/report.html', exact: true }).click()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.opens)).toEqual(['C:/fixture/report.html'])
  await expect(page.getByRole('region', { name: 'Conversation history' }).getByRole('group', { name: 'Pending approval' })).toBeVisible()
  await page.screenshot({ path: 'artifacts/codex-dual-mode/conversation-approval-light.png' })
  await page.getByRole('radio', { name: 'Allow once', exact: true }).check()
  await page.getByRole('button', { name: 'Confirm · Allow once', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Pending approval' })).toHaveCount(0)
  await page.evaluate(() => (window as any).codexFixture.fail())
  await expect(page.getByRole('alert')).toHaveText('Session connection lost')
  await page.getByText('View details', { exact: true }).click()
  await expect(page.getByText('Fixture connection lost', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
  await expect(page.locator('.xterm')).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.changeLanguage('zh-CN'))
  await expect(page.getByRole('button', { name: '切换到对话视图', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '切换到终端视图', exact: true })).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test('completed work disclosure and shared typography: ' + theme, async ({ page }, testInfo) => {
  await page.goto('/codex-conversation.html?initialView=conversation&theme=' + theme)
  await page.evaluate(() => (window as any).codexFixture.designPreview())
  const toggle = page.locator('.conversation-work-toggle')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.conversation-markdown h2')).toBeVisible()
  await expect(page.locator('.conversation-markdown h2')).toHaveCSS('font-size', '17px')
  await expect(page.locator('.conversation-markdown h3')).toHaveCSS('font-size', '15px')
  const reply = page.locator('.conversation-markdown p').first()
  await expect(reply).toHaveCSS('font-size', '14px')
  await expect(reply).toHaveCSS('line-height', '20px')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toHaveCSS('font-size', '14px')
  await expect(input).toHaveCSS('line-height', '20px')
  await expect(input).toHaveCSS('font-weight', '400')
  const placeholder = await input.evaluate(el => getComputedStyle(el, '::before').font)
  expect(placeholder).toBeTruthy()
  await expect(input).toHaveCSS('font', placeholder)
  await expect(reply).toHaveCSS('font', placeholder)
  await expect(page.locator('[data-user-message] [data-side-source="message"]')).toHaveCSS('font', placeholder)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.conversation-work summary')).toHaveCount(3)
  await toggle.click()
  await page.screenshot({ path: 'artifacts/conversation-output-' + theme + '.png' })
  await input.fill('帮我检查一下 JanusX 的对话界面。\n重点看看中文和 English 混排时的字号与行距。')
  expect(await input.evaluate(el => el.scrollHeight)).toBe(40)
  await page.locator('form').filter({ has: input }).screenshot({ path: testInfo.outputPath('composer-' + theme + '.png'), caret: 'hide' })
  await page.evaluate(() => document.documentElement.style.setProperty('--conversation-font-size', '17px'))
  await expect(input).toHaveCSS('font-size', '17px')
  await expect(reply).toHaveCSS('font-size', '17px')
  await expect(reply).toHaveCSS('line-height', await input.evaluate(el => getComputedStyle(el).lineHeight))
})

test('keeps the reading column aligned and scrolls only genuinely wide tables', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&theme=light')
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: null, items: [
    { id: 'question', turnId: 'tables', type: 'userMessage', status: 'completed', text: '这次更新涉及哪些界面？' },
    { id: 'reply', turnId: 'tables', type: 'agentMessage', status: 'completed', text: [
      '主要调整了**对话阅读区**和 **Super Agent 规划**，让不同窗口下的内容都更容易浏览。',
      '## 主要变化',
      '| 位置 | 调整内容 | 字号 |\n| --- | --- | ---: |\n| 对话正文 | 统一输入和阅读的字号 | 15 px |\n| 数据表格 | 保留横向分隔线 | 14 px |\n| 规划步骤 | 突出当前进度 | 14 px |',
      '打开右侧工具后，简单表格会随窗口自动调整。',
    ].join('\n\n') },
  ] }))
  const output = page.locator('.conversation-markdown')
  const table = output.locator('.md-table-wrap')
  const cell = table.locator('td').first()
  await expect(cell).toHaveCSS('font-size', '14px')
  await expect(cell).toHaveCSS('border-right-width', '0px')
  await expect(table.locator('td').last()).toHaveCSS('text-align', 'right')
  const composer = page.getByRole('combobox', { name: 'Message Codex', exact: true }).locator('xpath=ancestor::form')
  for (const width of [1280, 420]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(async () => {
      const a = await output.boundingBox(), b = await composer.boundingBox()
      return Math.max(Math.abs(a!.x - b!.x), Math.abs(a!.width - b!.width))
    }).toBeLessThan(2)
    expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: 'artifacts/conversation-table-' + width + '.png' })
  }
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: null, items: [
    { id: 'wide', turnId: 'tables', type: 'agentMessage', status: 'completed', text: '|A|B|C|D|E|F|G|H|\n|-|-|-|-|-|-|-|-|\n|1|2|3|4|5|6|7|8|' },
  ] }))
  await expect(table.locator('th')).toHaveCount(8)
  expect(await table.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await output.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

for (const [button, choice] of [['Update now', 'update'], ['Skip for now', 'skip'], ['Skip this version', 'dismiss']]) {
  test(`chooses "${button}" directly in the Codex conversation`, async ({ page }) => {
    await page.goto('/codex-conversation.html?initialView=conversation')
    const composer = page.getByRole('combobox', { name: 'Message Codex', exact: true })
    await expect(composer).toBeVisible()
    await page.evaluate(() => (window as any).codexFixture.updateMenu(true))
    const panel = page.getByRole('region', { name: 'Codex CLI update available' })
    await expect(panel.getByText('Installed 0.169.0 · Available 0.170.0')).toBeVisible()
    await expect(page.locator('.xterm-helper-textarea')).toBeHidden()
    await expect(composer).toBeHidden()
    await panel.getByRole('button', { name: button, exact: true }).click()
    await expect(panel.getByRole('status')).toBeVisible()
    await expect(panel.getByRole('button')).toHaveCount(0)
    const calls = await page.evaluate(() => (window as any).codexFixture.calls)
    expect(calls.commands.filter((command: { type: string }) => command.type === 'codexUpdate')).toEqual([
      expect.objectContaining({ choice, promptId: 'update-fixture' }),
    ])
    expect(calls.input).toEqual([])
    await page.evaluate(() => (window as any).codexFixture.updateMenu(false))
    await expect(composer).toBeVisible()
  })
}

test('Figma authorizes on demand and sends the original design request once in the same conversation', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toBeVisible()
  await page.evaluate(() => {
    let connected = false
    window.electron.terminal.codexFigma = async (id, threadId, epoch, action) => {
      if (id !== 'codex' || threadId !== 'native-thread' || epoch !== 0) throw new Error('Wrong session')
      if (action === 'connect') connected = true
      return connected ? 'ready' : 'missing'
    }
  })
  const original = 'Implement https://www.figma.com/design/File123/Settings?node-id=1-2 using our components.'
  await input.fill(original)
  await input.press('Enter')
  await expect(input).toHaveText(original)
  await page.getByRole('button', { name: 'Connect Figma for Codex' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([original])
  await input.fill(original + ' Check spacing.')
  await input.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([original, original + ' Check spacing.'])
})

test('Figma keeps an edited draft when browser authorization completes late', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await expect(input).toBeVisible()
  await page.evaluate(() => {
    window.electron.terminal.codexFigma = async (_id, _thread, _epoch, action) => action === 'check' ? 'login' :
      new Promise(resolve => { (window as any).finishFigma = () => resolve('ready') })
  })
  await input.fill('Inspect https://figma.com/design/Example')
  await input.press('Enter')
  await page.getByRole('button', { name: 'Connect Figma for Codex' }).click()
  await input.fill('Changed my mind')
  await page.evaluate(() => (window as any).finishFigma())
  await expect(input).toHaveText('Changed my mind')
  await expect(page.getByRole('button', { name: 'Connect Figma for Codex' })).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('Figma project handoff returns to the original Codex draft without launching or sending', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&figmaHandoff')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('Keep these instructions')
  await page.evaluate(() => window.dispatchEvent(new Event('fixture:figma-handoff')))
  await page.getByRole('button', { name: 'Add to current draft' }).click()
  await expect(input).toHaveText('Keep these instructions\n\nhttps://www.figma.com/design/Fixture', { useInnerText: true })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('a dormant conversation restores its draft, latest transcript and pending approval', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('Keep this draft')
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({
    turnId: null, items: [{ id: 'old', turnId: 'prior', type: 'agentMessage', text: 'Old transcript', status: 'completed' }],
  }))
  await expect(page.getByText('Old transcript', { exact: true })).toBeVisible()
  const toggle = page.getByRole('button', { name: 'Other workspace' })
  await toggle.click()
  await expect(page.locator('[data-history-key]')).toHaveCount(0, { timeout: 10000 })
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({
    turnId: 'next', items: [{ id: 'new', turnId: 'next', type: 'agentMessage', text: 'Background update', status: 'completed' }],
    approvals: [{ id: 'approval', itemId: 'tool', kind: 'command', description: 'Approve background operation' }],
  }))
  await expect(page.getByText('Background update', { exact: true })).toHaveCount(0)
  await toggle.click()
  await expect(page.getByText('Background update', { exact: true })).toBeVisible()
  await expect(page.getByText('Approve background operation', { exact: true }).first()).toBeVisible()
  await expect(input).toHaveText('Keep this draft')
})

test('an Automations tag transfers a request to Island without sending a terminal prompt', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&automationCapability')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('Review every Monday #自动')
  await page.getByRole('option', { name: /^Automations/ }).click()
  await expect(input.locator('[data-capability="automations"]')).toBeVisible()
  await input.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as unknown as { automationPrefill(): string }).automationPrefill())).toBe('#Automations Review every Monday')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})
