import { test, expect, type Locator } from '@playwright/test'

async function actionContrast(button: Locator) {
  return button.evaluate(element => {
    element.getAnimations().forEach(animation => animation.finish())
    const style = getComputedStyle(element)
    // Canvas resolves both rgb() and the color(srgb ...) returned by color-mix().
    const context = document.createElement('canvas').getContext('2d')!
    const luminance = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, n => n / 255)
        .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
      return .2126 * r + .7152 * g + .0722 * b
    }
    const background = luminance(style.backgroundColor), text = luminance(style.color)
    return (Math.max(text, background) + .05) / (Math.min(text, background) + .05)
  })
}

for (const theme of ['dark', 'white', 'planche']) test(`question and approval actions stay readable in ${theme}`, async ({ page }) => {
  await page.goto(`/codex-conversation.html?initialView=conversation&theme=${theme}&lang=zh-CN`)
  await page.locator('[data-conversation-input]').waitFor()
  const checkAction = async (button: Locator) => {
    await expect(button).toBeEnabled()
    expect(await actionContrast(button)).toBeGreaterThanOrEqual(4.5)
    await button.hover()
    expect(await actionContrast(button)).toBeGreaterThanOrEqual(4.5)
    await page.mouse.move(0, 0)
    expect(await actionContrast(button)).toBeGreaterThanOrEqual(4.5)
  }
  await page.evaluate(() => (window as any).codexFixture.questions())
  const first = page.getByRole('radio').first()
  const selected = first.locator('..')
  const next = page.getByRole('button', { name: '下一题' })
  await expect(next).toBeDisabled()
  await first.check()
  await page.getByRole('radio').nth(1).hover()
  await expect(first).toBeChecked()
  await expect(selected).not.toHaveCSS('box-shadow', 'none')
  const resting = await selected.evaluate(el => getComputedStyle(el).backgroundColor)
  await selected.hover()
  await expect(selected).not.toHaveCSS('background-color', resting)
  await checkAction(next)
  await next.click()
  await page.getByRole('checkbox').first().check()
  await next.click()
  await page.getByRole('form', { name: '需要你的回答' }).getByRole('textbox').fill('OK')
  await checkAction(page.getByRole('button', { name: '提交回答' }))
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({
    turnId: 'review', items: [], questions: [], approvals: [{
      id: 'run', itemId: 'tool', kind: 'command', choices: [{ id: 'accept', label: 'Allow once' }],
    }],
  }))
  await page.getByRole('radio', { name: '允许一次' }).check()
  await checkAction(page.getByRole('button', { name: '确认 · 允许一次' }))
})

test('a changed approval scope resets selection and a new thread clears the receipt', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 720, height: 900 })
  await page.goto('/codex-conversation.html?initialView=conversation&theme=white&lang=zh-CN')
  const showRequest = (turn: boolean) => page.evaluate(turn => (window as any).codexFixture.progressSnapshot({
    turnId: 'review', items: [{ id: 'tool', turnId: 'review', type: 'agentMessage', text: '我会运行界面测试，检查窄屏下的显示效果。', status: 'completed' }],
    approvals: [{ id: 'run', itemId: 'tool', kind: 'command', description: 'npm run test:e2e -- tests/e2e/conversation-questions.spec.ts',
      permissionScope: turn ? 'turn' : undefined, choices: [
        { id: 'accept', label: 'Allow once' }, ...(turn ? [] : [{ id: 'acceptForSession', label: 'Allow for this session' }]),
        { id: 'decline', label: 'Decline' },
      ] }],
  }), turn)
  await showRequest(false)
  const card = page.getByRole('group', { name: '待处理的审批', exact: true })
  await expect(card.getByRole('radio', { name: '本会话允许' })).toHaveAccessibleDescription(/同类请求/)
  await card.getByRole('radio', { name: '允许一次' }).check()
  await card.screenshot({ path: testInfo.outputPath('approval-zh.png'), animations: 'disabled' })
  await showRequest(true)
  await expect(card.getByRole('radio', { name: '允许本轮权限' })).not.toBeChecked()
  await expect(card.getByRole('button', { name: '确认选择' })).toBeDisabled()
  await card.getByRole('radio', { name: '拒绝' }).check()
  await card.getByRole('button', { name: '确认 · 拒绝' }).click()
  const receipt = page.locator('[data-request-receipt]')
  await expect(receipt).toHaveText('已提交审批 · 拒绝')
  await page.evaluate(() => (window as any).codexFixture.changeThread())
  await expect(receipt).toHaveCount(0)
})

test('localized questions keep delivery warnings visible when collapsed and protect secret fields', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 720, height: 900 })
  await page.goto('/codex-conversation.html?initialView=conversation&theme=white&lang=zh-CN')
  const showRequest = (status: string) => page.evaluate(status => (window as any).codexFixture.progressSnapshot({
    turnId: 'setup', items: [], questions: [{ id: 'setup', version: 1, cancelable: true, blocking: true, status, questions: [
      { id: 'mode', text: '审批和回答放在哪里更合适？', allowText: true, options: [
        { id: 'inline', label: '对话内嵌（推荐）', description: '跟随对话滚动，保留底部输入框和草稿。' },
        { id: 'dock', label: '固定在底部', description: '等待处理时，始终显示在输入框上方。' },
      ] },
      { id: 'secret', text: '输入测试口令', secret: true, allowText: true, options: [] },
    ] }],
  }), status)
  await showRequest('pending')
  const form = page.getByRole('form', { name: '需要你的回答' })
  await form.getByRole('radio', { name: /对话内嵌/ }).check()
  await expect(form.getByText('推荐', { exact: true })).toBeVisible()
  await form.screenshot({ path: testInfo.outputPath('question-zh.png'), animations: 'disabled' })
  await form.getByRole('button', { name: '下一题' }).click()
  await form.locator('input[type=password]').fill('placeholder')
  await form.getByRole('button', { name: /需要你的回答/ }).click()
  await showRequest('unknown')
  await expect(form.getByRole('alert')).toBeVisible()
  await form.getByRole('button', { name: /需要你的回答/ }).click()
  await expect(form.getByRole('button', { name: '提交回答' })).toBeDisabled()
  await expect(page.locator('[data-request-receipt]')).toHaveCount(0)
})

for (const theme of ['dark', 'planche', 'white']) test(`Other matches composer typography, supports multiline text and submits with Enter in ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 940 })
  await page.goto(`/codex-conversation.html?initialView=conversation&theme=${theme}`)
  const draft = page.getByRole('combobox')
  await draft.fill('Keep this draft')
  await page.evaluate(() => (window as any).codexFixture.questions('async'))
  const form = page.getByRole('form', { name: 'Your response is needed' })
  await form.getByRole('radio', { name: 'First', exact: true }).check()
  const custom = form.getByRole('textbox', { name: 'Answer: Choose async' })
  await expect(custom).toBeHidden()
  await form.getByRole('radio', { name: 'Type something else' }).check()
  await expect(custom).toHaveJSProperty('tagName', 'TEXTAREA')
  await expect(custom).toHaveCSS('font-size', await draft.evaluate(el => getComputedStyle(el).fontSize))
  await expect(custom).toHaveCSS('line-height', await draft.evaluate(el => getComputedStyle(el).lineHeight))
  await custom.fill('First line')
  await custom.press('End')
  await custom.press('Shift+Enter')
  await custom.pressSequentially('Second line')
  await expect(custom).toHaveValue('First line\nSecond line')
  if (theme === 'dark') {
    await custom.press('Control+j'); await custom.pressSequentially('Third line')
    await expect(custom).toHaveValue('First line\nSecond line\nThird line')
  }
  const text = theme === 'dark' ? 'First line\nSecond line\nThird line' : 'First line\nSecond line'
  await expect(form.getByRole('radio', { name: 'First', exact: true })).not.toBeChecked()
  await expect(custom).toHaveCSS('outline-width', '1px')
  expect(await custom.evaluate(el => getComputedStyle(el).outlineColor !== getComputedStyle(el).color)).toBe(true)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toEqual([])
  await page.screenshot({ path: `artifacts/conversation-interactions/other-focus-${theme}.png` })
  await custom.dispatchEvent('compositionstart')
  await custom.press('Enter')
  await custom.press('Control+Enter')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toEqual([])
  await custom.dispatchEvent('compositionend')
  await custom.press(theme === 'white' ? 'Meta+Enter' : 'Enter')
  await expect(form).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toMatchObject([{
    answer: { answers: [{ id: 'choice', selected: [], text }] },
  }])
  await expect(draft).toHaveText('Keep this draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('single-line answers submit once with Enter while preserving the main draft', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const draft = page.getByRole('combobox')
  await draft.fill('Keep this draft')
  await page.evaluate(() => (window as any).codexFixture.questions('text'))
  const input = page.getByRole('textbox', { name: 'Answer: Type something' })
  await input.fill('A direct answer'); await input.press('Enter')
  await expect(input).toHaveCount(0)
  await expect(page.locator('[data-question-reply=answered]')).toContainText('A direct answer')
  await expect(draft).toBeFocused()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toHaveLength(1)
  await expect(draft).toHaveText('Keep this draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  await page.evaluate(() => (window as any).codexFixture.changeThread())
  await expect(page.locator('[data-question-reply]')).toHaveCount(0)
})

test('rejection restores the answer and a retry waits for the native resolution event', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => {
    const { electron, codexFixture } = window as any
    const command = electron.terminal.conversationCommand
    let reject = true
    electron.terminal.conversationCommand = async (id: string, value: any) => {
      if (value.type !== 'answer') return command(id, value)
      if (reject) { reject = false; throw new Error('Not ready') }
      const state = await electron.terminal.conversation(id)
      state.questions[0].status = 'submitting'
      return state
    }
    codexFixture.questions('text')
  })
  const input = page.getByRole('textbox', { name: 'Answer: Type something' })
  await input.fill('Keep this answer')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('The operation could not be completed')
  await page.getByText('View details').click()
  await expect(page.getByText(/Not ready/)).toBeVisible()
  await expect(input).toHaveValue('Keep this answer')
  await expect(page.locator('[data-question-reply]')).toHaveCount(0)
  await input.press('Enter')
  await expect(page.locator('[data-question-reply=submitting]')).toContainText('Keep this answer')
  await page.evaluate(() => (window as any).codexFixture.expireQuestions())
  await expect(page.locator('[data-question-reply=answered]')).toContainText('Keep this answer')
})

test('asynchronous Codex questions remain actionable during work and after completion', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const draft = page.getByRole('combobox')
  await draft.fill('Keep this draft')
  await page.evaluate(() => (window as any).codexFixture.asyncQuestions())
  const form = page.getByRole('form', { name: 'Your response is needed' })
  await expect(page.locator('[data-conversation-running]')).toBeVisible()
  await expect(form.getByRole('radio', { name: 'Second', exact: true })).toBeEnabled()
  await form.getByRole('radio', { name: 'Second', exact: true }).check()
  await form.getByRole('button', { name: 'Next', exact: true }).click()
  await form.getByRole('textbox', { name: 'Answer: Notes' }).fill('中文异步回答')
  await page.evaluate(() => (window as any).codexFixture.finish())
  await expect(form).toBeVisible()
  await expect(form.getByRole('button', { name: 'Cancel request', exact: true })).toHaveCount(0)
  await form.getByRole('button', { name: 'Submit answer', exact: true }).click()
  await expect(form).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toMatchObject([{
    requestId: 'async:active-turn:ask', answer: { answers: [{ id: '0', selected: ['1'] }, { id: '1', selected: [], text: '中文异步回答' }] },
  }])
  await expect(draft).toHaveText('Keep this draft')
})

test('keeps approval in the transcript and preserves the reading position in a narrow pane', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/codex-conversation.html?initialView=conversation')
  const history = page.getByRole('region', { name: 'Conversation history' })
  await page.evaluate(() => (window as any).codexFixture.longHistory())
  await expect.poll(() => history.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(500)
  await history.evaluate(el => { el.scrollTop = 200 })
  const latest = page.getByRole('button', { name: 'Back to latest', exact: true })
  await expect(latest).toBeVisible()
  await page.evaluate(() => (window as any).codexFixture.approvalChoices())
  const approval = history.getByRole('group', { name: 'Pending approval' })
  await expect(approval).toBeVisible()
  await expect(approval).not.toBeInViewport()
  await latest.click()
  await expect(approval).toBeInViewport()
  const policy = approval.getByRole('radio', { name: /Always allow commands matching/ })
  await expect(approval.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(approval.getByRole('button', { name: 'Confirm selection' })).toBeDisabled()
  await expect(policy).toBeVisible()
  const bounds = await policy.boundingBox()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390)
  await approval.getByRole('radio', { name: 'Allow for this session', exact: true }).check()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.approvals)).toEqual([])
  await approval.getByRole('button', { name: /Confirm · Allow for this session/ }).click()
  await expect(history.locator('[data-request-receipt]')).toContainText('Allow for this session')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.approvals)).toEqual(['acceptForSession'])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('answers y/n, multiple choices and custom text without sending a chat message', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const draft = page.getByRole('combobox')
  await draft.fill('Keep my next message')
  await page.evaluate(() => (window as any).codexFixture.questions())
  const form = page.getByRole('form', { name: 'Your response is needed' })
  const submit = form.getByRole('button', { name: 'Submit answer', exact: true })
  const next = form.getByRole('button', { name: 'Next', exact: true })
  await expect(next).toBeDisabled()
  await expect(form).toContainText('1 / 3')
  await form.getByRole('radio', { name: 'No', exact: true }).check()
  await next.click()
  await expect(form).toContainText('2 / 3')
  await form.getByRole('checkbox', { name: /Unit tests/ }).check()
  await form.getByRole('checkbox', { name: /Browser tests/ }).check()
  await form.getByRole('checkbox', { name: 'Type something else' }).check()
  await form.getByRole('textbox', { name: 'Answer: Checks' }).fill('Extra checks')
  await form.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(form.getByRole('radio', { name: 'No', exact: true })).toBeChecked()
  await next.click()
  await expect(form.getByRole('textbox', { name: 'Answer: Checks' })).toHaveValue('Extra checks')
  await next.click()
  await expect(submit).toBeDisabled()
  await form.getByRole('textbox', { name: 'Answer: Type something' }).fill('中文 原文')
  const toggle = form.getByRole('button', { name: /Your response is needed/ })
  await toggle.click()
  await expect(submit).toBeHidden()
  await toggle.click()
  await page.getByRole('button', { name: 'Switch to terminal view', exact: true }).click()
  await page.getByRole('button', { name: 'Switch to conversation view', exact: true }).click()
  await expect(form.getByRole('textbox', { name: 'Answer: Type something' })).toHaveValue('中文 原文')
  await expect(submit).toBeEnabled()
  await page.evaluate(() => (window as any).codexFixture.holdSend())
  await submit.click()
  await expect(form).toHaveCount(0)
  const reply = page.locator('[data-question-reply]')
  await expect(reply).toHaveAttribute('data-question-reply', 'submitting')
  await expect(reply.locator('summary')).toContainText('Extra checks')
  await expect(draft).toBeFocused()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toMatchObject([{
    answer: { answers: [{ id: 'confirm', selected: ['no'] }, { id: 'checks', selected: ['unit', 'browser'], text: 'Extra checks' }, { id: 'text', selected: [], text: '中文 原文' }] },
  }])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  await page.evaluate(() => (window as any).codexFixture.releaseSend())
  await expect(form).toHaveCount(0)
  await expect(reply).toHaveAttribute('data-question-reply', 'answered')
  await expect(page.locator('[data-request-receipt]')).toHaveCount(0)
  await reply.locator('summary').click()
  await expect(reply.locator('dd')).toHaveText(['No', 'Unit tests\nBrowser tests\nExtra checks', '中文 原文'])
  await draft.dispatchEvent('keydown', { key: 'Enter', repeat: true })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  await expect(draft).toHaveText('Keep my next message')
})

test('successive answers stay in order and transfer to native replies by identity across turns', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation&lang=zh-CN')
  const items: object[] = []
  const show = (questions: object[] = [], turnId: string | null = 't') => page.evaluate(
    snapshot => (window as any).codexFixture.progressSnapshot(snapshot), { items, turnId, questions })
  const replies = page.locator('[data-question-reply]')
  for (let n = 1; n <= 3; n++) {
    items.push({ id: 't:ask' + n, type: 'agentMessage', turnId: 't', text: '步骤 ' + n, status: 'completed' })
    await show([{ id: 'async:t:ask' + n, itemId: 'ask' + n, turnId: 't', version: n, blocking: false, status: 'pending',
      questions: [{ id: '0', text: '继续吗？', allowText: true, options: [{ id: '0', label: '继续' }] }] }])
    await page.getByRole('radio', { name: '继续', exact: true }).check()
    await page.getByRole('button', { name: '提交回答' }).click()
    await expect(page.locator('[data-question-reply=answered]')).toHaveCount(n)
  }
  const echo = (n: number) => ({ id: 'next:reply' + n, type: 'userMessage', turnId: 'next', status: 'completed',
    text: '> 继续吗？\n\n继续', editable: false,
    questionReplies: [{ questionItemId: JSON.stringify(['request_user_input_async', 'ask' + n, 0]), question: '继续吗？', answer: '继续' }] })
  items.push(echo(2))
  await show([], 'next')
  await expect(page.locator('[data-user-message] [data-question-reply]')).toHaveCount(1)
  await expect(replies).toHaveCount(3)
  expect(await page.locator('[data-side-source=reply], [data-question-reply]').evaluateAll(nodes =>
    nodes.map(el => el.hasAttribute('data-question-reply') ? '回答' : el.textContent?.slice(-4).trim()))).toEqual([
    '步骤 1', '回答', '步骤 2', '步骤 3', '回答', '回答',
  ])
  items.push(echo(1), echo(3), { id: 'end', type: 'agentMessage', turnId: 'next', text: '后续输出', status: 'completed' })
  await show([], null)
  await expect(page.getByText('后续输出')).toBeVisible()
  await expect(page.locator('[data-user-message] [data-question-reply]')).toHaveCount(3)
  await expect(replies).toHaveCount(3)
  await expect(page.locator('[data-request-receipt]')).toHaveCount(0)
  await page.evaluate(() => (window as any).codexFixture.changeThread())
  await expect(replies).toHaveCount(0)
})

test('partial native echoes replace just their matching answers', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const questions = ['Name', 'Notes'].map((text, i) => ({ id: String(i), text, options: [], allowText: true }))
  const ask = { id: 't:ask', turnId: 't', type: 'agentMessage', text: 'Details?', status: 'completed' }
  await page.evaluate(({ ask, questions }) => (window as any).codexFixture.progressSnapshot({ turnId: 't', items: [ask],
    questions: [{ id: 'async:t:ask', version: 1, turnId: 't', itemId: 'ask', blocking: false, status: 'pending', questions }],
  }), { ask, questions })
  const values = ['Janus', 'No changes']
  const items: object[] = [ask]
  for (const [i, question] of questions.entries()) {
    const input = page.getByRole('textbox', { name: 'Answer: ' + question.text })
    await input.fill(values[i])
    await input.press('Enter')
  }
  await expect(page.locator('[data-question-reply=answered] summary')).toContainText('Janus · No changes')
  for (const [i, question] of questions.entries()) {
    items.push({ id: 't:reply' + i, turnId: 't', type: 'userMessage', status: 'completed', text: values[i], editable: false,
      questionReplies: [{ questionItemId: JSON.stringify(['request_user_input_async', 'ask', i]), question: question.text, answer: values[i] }] })
    await page.evaluate(items => (window as any).codexFixture.progressSnapshot({ turnId: 't', items }), items)
    await expect(page.locator('[data-user-message] [data-question-reply]')).toHaveCount(i + 1)
    for (const value of values) await expect(page.locator('[data-question-reply]').filter({ hasText: value })).toHaveCount(1)
  }
})

test('secret replies are masked and uncertain delivery restores the locked request', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const show = (status: string) => page.evaluate(status => (window as any).codexFixture.progressSnapshot({
    turnId: 'setup', items: [], questions: [{ id: 52, version: 1, blocking: true, status, questions: [
      { id: 'secret', text: 'Token', secret: true, allowText: true, options: [] },
    ] }],
  }), status)
  await show('pending')
  await expect(page.locator('[data-conversation-running]')).toHaveCount(0)
  const field = page.locator('input[type=password]')
  await field.fill('private-answer')
  await page.evaluate(() => (window as any).codexFixture.holdSend())
  await field.press('Enter')
  await expect(page.locator('[data-question-reply=submitting]')).toContainText('Answer hidden')
  expect(await page.content()).not.toContain('private-answer')
  await show('unknown')
  await page.evaluate(() => (window as any).codexFixture.releaseSend(true))
  await expect(page.getByText(/Delivery is unconfirmed/)).toBeVisible()
  await expect(field).toBeDisabled()
  await expect(page.locator('[data-question-reply]')).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toHaveLength(1)
})

test('composition never submits, expired requests disappear, and cancellation is explicit', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  await page.evaluate(() => (window as any).codexFixture.questions('text'))
  const input = page.getByRole('textbox', { name: 'Answer: Type something' })
  await input.fill('中文')
  await input.dispatchEvent('compositionstart')
  await input.press('Enter')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.filter((c: any) => c.type === 'answer'))).toEqual([])
  await input.dispatchEvent('compositionend')
  await page.evaluate(() => (window as any).codexFixture.expireQuestions())
  await expect(input).toHaveCount(0)
  await expect(page.locator('[data-request-receipt]')).toHaveCount(0)
  await page.evaluate(() => (window as any).codexFixture.questions('text'))
  await page.getByRole('button', { name: 'Cancel request', exact: true }).click()
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands.find((c: any) => c.type === 'answer').answer)).toEqual({ cancelled: true, answers: [] })
})

for (const theme of ['dark', 'planche', 'white']) test(`question controls fit a narrow ${theme} pane`, async ({ page }) => {
  await page.setViewportSize({ width: 480, height: 560 })
  await page.goto(`/codex-conversation.html?initialView=conversation&theme=${theme}`)
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
  await page.evaluate(() => (window as any).codexFixture.questions())
  const form = page.getByRole('form', { name: 'Your response is needed' })
  await expect(form.getByRole('radio', { name: 'Yes', exact: true })).toBeVisible()
  const history = page.getByRole('region', { name: 'Conversation history' })
  await expect(history.getByRole('form', { name: 'Your response is needed' })).toBeVisible()
  await form.getByRole('radio', { name: 'Yes', exact: true }).check()
  await form.getByRole('button', { name: 'Next', exact: true }).click()
  await form.getByRole('checkbox', { name: 'Type something else' }).check()
  await expect.poll(() => history.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0)
  await page.evaluate(async () => { await Promise.all(document.getAnimations().map(animation => animation.finished.catch(() => {}))) })
  await form.getByRole('button', { name: 'Next', exact: true }).scrollIntoViewIfNeeded()
  const buttons = await form.getByRole('button', { name: 'Next', exact: true }).boundingBox()
  const composer = await page.getByRole('combobox').boundingBox()
  expect(buttons!.y + buttons!.height).toBeLessThan(composer!.y)
  expect(await form.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: `artifacts/conversation-interactions/questions-${theme}.png` })
})
