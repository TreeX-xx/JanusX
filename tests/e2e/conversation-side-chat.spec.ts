import { expect, test, type Locator, type Page } from '@playwright/test'
import { nativeEditingKeys } from '../helpers/native-editing-keys'
import type { NativeSideChatCommand, NativeSideChatResult, NativeSideChatUpdate } from '../../src/shared/conversation-side-chat'

async function setup(page: Page, query = '') {
  await page.goto('/codex-conversation.html?initialView=conversation' + query)
  await expect(page.getByRole('button', { name: 'Side chat', exact: true }).first()).toBeVisible()
  await page.evaluate(() => {
    const requests: Extract<NativeSideChatCommand, { type: 'ask' }>[] = []
    const disposed: string[] = [], aborted: string[] = []
    const listeners = new Set<(update: NativeSideChatUpdate) => void>()
    const turns = new Map<string, { text: string; resolve: (result: NativeSideChatResult) => void; reject: (error: Error) => void }>()
    Object.assign(window.electron.terminal, {
      onSideChat: (callback: (update: NativeSideChatUpdate) => void) => {
        listeners.add(callback)
        return () => listeners.delete(callback)
      },
      sideChat: async (command: NativeSideChatCommand) => {
        if (command.type === 'dispose') {
          disposed.push(command.owner.threadId)
          for (const request of requests.filter(request => request.owner.threadId === command.owner.threadId)) {
            const turn = turns.get(request.requestId)
            turn?.resolve({ status: 'stopped', text: turn.text })
            turns.delete(request.requestId)
          }
          return
        }
        if (command.type === 'stop') {
          aborted.push(command.requestId)
          const turn = turns.get(command.requestId)
          turn?.resolve({ status: 'stopped', text: turn.text })
          turns.delete(command.requestId)
          return
        }
        requests.push(command)
        return new Promise((resolve, reject) => turns.set(command.requestId, { text: '', resolve, reject }))
      },
    })
    Object.assign(window, { sideFixture: { requests, aborted, disposed, emit: (name: string, payload: { delta?: string; error?: string }, index = requests.length - 1) => {
      const { owner, requestId } = requests[index]
      const turn = turns.get(requestId)
      if (!turn) return
      if (name === 'delta') {
        turn.text += payload.delta ?? ''
        for (const callback of listeners) callback({ owner, requestId, text: turn.text })
      } else {
        if (name === 'error') turn.reject(new Error(payload.error))
        else turn.resolve({ status: 'done', text: turn.text })
        turns.delete(requestId)
      }
    } } })
    ;(window as any).codexFixture.progressSnapshot({ turnId: 'working', items: [
      { id: 'q', turnId: 'working', type: 'userMessage', status: 'completed', text: 'Review the index.' },
      { id: 'a', turnId: 'working', type: 'agentMessage', status: 'inProgress', text: 'Rebuild the index before switching branches.' },
    ] })
  })
}

async function selectText(element: Locator, text: string) {
  await element.evaluate((el, value) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      const at = node.textContent!.indexOf(value)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at); range.setEnd(node, at + value.length)
      const selection = getSelection()!
      selection.removeAllRanges(); selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      return
    }
    throw new Error('Missing text: ' + value)
  }, text)
}

for (const engine of ['codex', 'claude', 'opencode', 'pi', 'dsh']) {
  test(`${engine} opens a side chat with a frozen recent exchange`, async ({ page }) => {
    await setup(page, '&engine=' + engine)
    await page.getByRole('button', { name: 'Side chat', exact: true }).click()
    const side = page.getByRole('complementary', { name: 'Side chat' })
    await expect(side.getByRole('textbox')).toBeFocused()
    await side.getByText('Latest exchange').click()
    await expect(side.locator('pre')).toContainText('Review the index.')
    await page.evaluate(() => (window as any).codexFixture.delta(' New delta.'))
    await expect(side.locator('pre')).not.toContainText('New delta')
    const model = engine === 'claude' ? 'claude-sonnet-4-6' : engine === 'opencode' ? 'fixture/fast' : 'fixture-fast'
    await expect(side.getByTitle(model, { exact: true })).toBeVisible()
    await expect(side.getByRole('button', { name: 'Choose model' })).toHaveCount(['pi', 'dsh'].includes(engine) ? 0 : 1)
    const pane = await page.locator('[data-agent-session]').boundingBox()
    expect((await side.boundingBox())!.width).toBeLessThan(pane!.width / 2)
  })
}

test('isolates an in-flight quote, follow-up and draft return across workspace panes', async ({ page }) => {
  await setup(page, '&split=side&crossWorkspace')
  const a = page.locator('[data-fixture-pane=first]'), b = page.locator('[data-fixture-pane=second]')
  const inputA = a.getByRole('combobox'), inputB = b.getByRole('combobox')
  await inputA.fill('Existing A draft')
  await selectText(a.locator('[data-side-item=a] p'), 'the index')
  await a.getByRole('button', { name: 'Ask in side chat' }).click()
  const side = a.getByRole('complementary', { name: 'Side chat' })
  expect(Math.round((await side.boundingBox())!.width)).toBe(Math.round((await a.boundingBox())!.width))
  await side.getByRole('textbox').fill('Why rebuild?')
  await side.getByRole('textbox').press('Enter')
  await inputB.fill('Keep B draft')
  await page.evaluate(() => {
    const { requests, emit } = (window as any).sideFixture
    if (requests[0].text !== 'Quoted reply:\nthe index\n\nQuestion:\nWhy rebuild?' || requests[0].owner.terminalId !== 'codex') throw new Error('Incorrect side context')
    ;(window as any).codexFixture.delta(' Continuing work.')
    emit('delta', { delta: 'Index entries are stale.' }); emit('done', {})
  })
  await expect(inputB).toBeFocused()
  await expect(side.getByText('Index entries are stale.')).toBeVisible()
  await side.getByRole('textbox').fill('What about new entries?')
  await side.getByRole('textbox').press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests[1]?.text)).toBe('What about new entries?')
  await side.getByRole('button', { name: 'Stop side response' }).click()
  await selectText(side.locator('[data-side-answer] p'), 'entries are stale')
  await side.getByRole('button', { name: 'Add to main draft' }).click()
  await expect(inputA).toContainText('Existing A draft')
  await expect(inputA).toContainText('entries are stale')
  await expect(inputA).not.toContainText('Index entries')
  await expect(inputB).toHaveText('Keep B draft')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.commands)).toEqual([])
  await a.getByRole('button', { name: 'Side chat', exact: true }).click()
  await expect(side.getByText('Response stopped')).toBeVisible()
})

test('quotes unsent text, restores selection and isolates replacement threads', async ({ page }) => {
  await setup(page)
  const input = page.getByRole('combobox')
  await input.fill('My unpublished idea')
  await selectText(input, 'unpublished')
  await page.getByRole('button', { name: 'Ask in side chat' }).click()
  const side = page.getByRole('complementary', { name: 'Side chat' })
  await expect(side).toContainText('Main draft')
  await side.getByRole('textbox').press('Escape')
  await expect(input).toBeFocused()
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe('unpublished')
  await expect(input).toHaveText('My unpublished idea')
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await side.getByRole('textbox').fill('Explain')
  await side.getByRole('textbox').press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests.length)).toBe(1)
  await page.evaluate(() => { (window as any).codexFixture.changeThread(); (window as any).sideFixture.emit('delta', { delta: 'Late old answer' }) })
  await expect(side).toBeHidden()
  await expect.poll(() => page.evaluate(() => (window as any).sideFixture.disposed)).toContain('native-thread')
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await expect(side).not.toContainText('unpublished')
  await expect(side).not.toContainText('Late old answer')
})

test('keeps an unanswered draft while the native conversation is unavailable and retries a failed request', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await page.evaluate(() => {
    Object.assign((window as any).sideFixture, { sideChat: window.electron.terminal.sideChat })
    delete window.electron.terminal.sideChat
  })
  const side = page.getByRole('complementary', { name: 'Side chat' })
  await side.getByRole('textbox').fill('Keep my question')
  await expect(side.getByRole('button', { name: 'Send side question' })).toBeDisabled()
  await expect(side.getByRole('status')).toContainText('The terminal conversation must be ready')
  await page.evaluate(() => {
    window.electron.terminal.sideChat = (window as any).sideFixture.sideChat
  })
  await side.getByRole('button', { name: 'Close side chat' }).click()
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  await expect(side.getByRole('textbox')).toHaveText('Keep my question')
  await side.getByRole('button', { name: 'Send side question' }).click()
  await page.evaluate(() => (window as any).sideFixture.emit('error', { error: 'offline' }))
  await expect(side.getByRole('alert')).toContainText('offline')
  await side.getByRole('button', { name: 'Retry' }).click()
  await page.evaluate(() => (window as any).sideFixture.emit('done', {}))
  await expect(side.getByRole('alert')).toContainText('The model returned no text')
  await expect(side.getByText('Keep my question', { exact: true })).toHaveCount(1)
})

test('quotes code and a file patch, keeping the original file path and text after remount', async ({ page }) => {
  await setup(page)
  await page.evaluate(() => (window as any).codexFixture.progressSnapshot({ turnId: null, items: [
    { id: 'code', turnId: 'review', type: 'agentMessage', status: 'completed', text: 'Example:\n\n```js\nconst count = 2\n```' },
    { id: 'diff', turnId: 'review', type: 'fileChange', status: 'completed', text: '', files: [{ path: 'src/count.ts', diff: '@@ -1 +1 @@\n-const count = 1\n+const count = 2' }] },
  ] }))
  await selectText(page.locator('[data-side-item=code] code'), 'count = 2')
  await page.getByRole('button', { name: 'Ask in side chat' }).click()
  const side = page.getByRole('complementary', { name: 'Side chat' })
  await expect(side).toContainText('Quoted reply')
  await side.getByRole('button', { name: 'Close side chat' }).click()
  await page.locator('[data-turn-files=review]').click()
  await page.locator('[data-turn-files-panel=review] summary').click()
  await selectText(page.locator('pre[data-side-path]'), '+const count = 2')
  await page.getByRole('button', { name: 'Ask in side chat' }).click()
  await side.getByRole('textbox').fill('Why did this change?')
  await page.getByRole('button', { name: 'Remount' }).click()
  await expect(side.getByRole('textbox')).toHaveText('Why did this change?')
  await side.getByRole('button', { name: 'Send side question' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests[0]?.text)).toBe('Quoted diff (src/count.ts):\n+const count = 2\n\nQuestion:\nWhy did this change?')
})

test('stopping one of two simultaneous side requests leaves the other running', async ({ page }) => {
  await setup(page, '&split=side&crossWorkspace')
  const panes = page.locator('[data-fixture-pane]')
  for (const [index, question] of ['Question A', 'Question B'].entries()) {
    const pane = panes.nth(index)
    await pane.getByRole('button', { name: 'Side chat', exact: true }).click()
    await pane.getByRole('textbox').fill(question)
    await pane.getByRole('button', { name: 'Send side question' }).click()
  }
  await panes.first().getByRole('button', { name: 'Stop side response' }).click()
  await page.evaluate(() => {
    const fixture = (window as any).sideFixture
    fixture.emit('delta', { delta: 'Stale A' }, 0)
    fixture.emit('delta', { delta: 'Answer B' }, 1)
    fixture.emit('done', {}, 1)
  })
  await expect(panes.first()).not.toContainText('Stale A')
  await expect(panes.first()).not.toContainText('Answer B')
  await expect(panes.last().getByText('Answer B')).toBeVisible()
  expect(await page.evaluate(() => {
    const f = (window as any).sideFixture
    return f.requests.map((r: Extract<NativeSideChatCommand, { type: 'ask' }>) => f.aborted.includes(r.requestId))
  })).toEqual([true, false])
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`side chat reflects opening and the first native reply with ${motion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await setup(page)
    const launcher = page.getByRole('button', { name: 'Side chat', exact: true })
    await launcher.click()
    const panel = page.getByRole('complementary', { name: 'Side chat' })
    await expect(launcher).toHaveAttribute('aria-expanded', 'true')
    await expect(panel).toHaveAttribute('data-visible', 'true')
    await expect(panel).toHaveCSS('transition-duration', motion === 'reduce' ? '0s' : '0.18s, 0.15s')
    await panel.getByRole('textbox').fill('Why?')
    await panel.getByRole('button', { name: 'Send side question' }).click()
    const waiting = panel.getByRole('status').filter({ hasText: 'Waiting for reply' })
    await expect(waiting).toBeVisible()
    await page.evaluate(() => (window as any).sideFixture.emit('delta', { delta: 'First reply' }))
    await expect(waiting).toHaveCount(0)
    await expect(panel.getByText('First reply')).toBeVisible()
    await launcher.hover()
    await expect(page.getByRole('tooltip')).toHaveText('Close side chat')
    await launcher.click()
    await expect(launcher).toHaveAttribute('aria-expanded', 'false')
    await expect(panel).toBeHidden()
  })
}

test('side editor keeps multiline drafts, dropped references and input history separate from the main editor', async ({ page }) => {
  await setup(page, '&fileTreeDrag')
  const main = page.getByRole('combobox', { name: 'Message Codex' })
  await main.fill('Unsaved main draft')
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  const side = page.getByRole('complementary', { name: 'Side chat' })
  const editor = side.getByRole('textbox')
  await editor.fill('First')
  await editor.press('Control+j')
  await editor.pressSequentially('Second')
  await editor.press('Shift+Enter')
  await editor.pressSequentially('Third')
  await editor.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(side.locator('article')).toHaveCount(0)
  const targetPosition = await editor.evaluate(el => {
    const range = document.createRange()
    range.setStart(el.lastChild!.firstChild!, 5)
    range.collapse(true)
    const caret = range.getBoundingClientRect(), box = el.getBoundingClientRect()
    return { x: caret.left - box.left + 1, y: caret.top - box.top + caret.height / 2 }
  })
  await page.locator('[data-file-path="src/from tree.ts"]').dragTo(editor, { targetPosition })
  await expect(editor.locator('[data-reference-id]')).toHaveText('from tree.ts')
  await page.getByRole('button', { name: 'Remount' }).click()
  await expect(editor.locator('[data-reference-id]')).toHaveText('from tree.ts')
  await editor.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests[0]?.text)).toContain('First\nSecond\nThirdfile: "C:/tree-workspace/src/from tree.ts"')
  await side.getByRole('button', { name: 'Stop side response' }).click()
  await editor.fill('Next')
  await editor.press('ArrowUp')
  await expect(editor).toContainText('from tree.ts')
  await editor.press(nativeEditingKeys.end)
  await editor.press('ArrowDown')
  await expect(editor).toHaveText('Next')
  await expect(main).toHaveText('Unsaved main draft')
  await expect(main.locator('[data-reference-id]')).toHaveCount(0)
})

for (const [engine, label, model, effortLabel, effort] of [
  ['codex', 'Fixture Deep', 'fixture-deep', 'Extra high', 'xhigh'],
  ['claude', 'Opus', 'claude-opus-4-6', 'High', 'high'],
  ['opencode', 'Deep', 'fixture/deep', 'careful', 'careful'],
]) {
  test(`${engine} changes the side model and effort on a follow-up without changing the parent`, async ({ page }) => {
    await setup(page, '&engine=' + engine)
    await page.getByRole('button', { name: 'Side chat', exact: true }).click()
    const side = page.getByRole('complementary', { name: 'Side chat' })
    const editor = side.getByRole('textbox')
    await editor.fill('First')
    await editor.press('Enter')
    const chooseModel = side.getByRole('button', { name: 'Choose model' })
    const chooseEffort = side.getByRole('button', { name: 'Choose reasoning effort' })
    await expect(chooseModel).toBeDisabled()
    await page.evaluate(() => {
      const f = (window as any).sideFixture
      f.emit('delta', { delta: 'First answer' })
      f.emit('done', {})
    })
    await chooseModel.click()
    await side.getByRole('combobox').fill(label)
    await side.getByRole('combobox').press('Enter')
    await expect(chooseModel).toHaveText(label)
    if (engine === 'codex') await expect(chooseEffort).toHaveText('High')
    await chooseEffort.click()
    await side.getByRole('option', { name: effortLabel, exact: true }).click()
    await expect(editor).toBeFocused()
    await editor.fill('Again')
    await editor.press('Enter')
    await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests[1]?.settings)).toEqual({ model, effort })
    await expect(side.getByText('First answer')).toBeVisible()
    expect(await page.evaluate(() => (window as any).codexFixture.calls.commands)).toEqual([])
    await page.evaluate(() => (window as any).sideFixture.emit('error', { error: 'retry this' }))
    await side.getByRole('button', { name: 'Retry' }).click()
    await expect.poll(() => page.evaluate(() => (window as any).sideFixture.requests[2]?.settings)).toEqual({ model, effort })
  })
}

test('side chat inserts @ references and pasted images, and retains them on retry', async ({ page }) => {
  await setup(page)
  await page.getByRole('button', { name: 'Side chat', exact: true }).click()
  const side = page.getByRole('complementary', { name: 'Side chat' })
  const editor = side.getByRole('textbox')
  await editor.fill('Check @src/app')
  await expect(side.getByRole('button', { name: 'app.ts' })).toBeVisible()
  await editor.press('Enter')
  await expect(editor.locator('[data-reference-id]')).toHaveText('app.ts')
  await editor.evaluate(element => {
    const data = new DataTransfer()
    data.items.add(new File(['fixture'], 'example.png', { type: 'image/png' }))
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('[data-reference-id]')).toHaveCount(2)
  await editor.press('Enter')
  const requests = () => page.evaluate(() => (window as any).sideFixture.requests)
  await expect.poll(async () => (await requests())[0]?.imagePaths).toEqual(['C:/attachments/example.png'])
  expect((await requests())[0].text).toContain('file: "C:/fixture/src/app.ts"')
  await page.evaluate(() => (window as any).sideFixture.emit('error', { error: 'retry' }))
  await editor.fill('New draft')
  await side.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(async () => (await requests())[1]?.imagePaths).toEqual(['C:/attachments/example.png'])
  await expect(editor).toHaveText('New draft')
})
