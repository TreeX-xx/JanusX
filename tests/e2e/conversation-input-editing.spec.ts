import { expect, test, type Locator } from '@playwright/test'
import { nativeEditingKeys } from '../helpers/native-editing-keys'

for (const entry of ['typing', 'paste']) test(`placeholder follows the whole draft after ${entry}, deleting a second line, clearing and undoing`, async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  const placeholder = JSON.stringify(await input.getAttribute('data-placeholder'))
  const before = () => input.evaluate(el => getComputedStyle(el, '::before').content)
  await expect.poll(before).toBe(placeholder)
  if (entry === 'typing') {
    await input.fill('第一行仍有内容')
    await input.press('Shift+Enter')
    await input.pressSequentially('second')
  } else {
    await input.focus()
    await input.evaluate(el => {
      const data = new DataTransfer(); data.setData('text/plain', '第一行仍有内容\nsecond')
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
    })
  }
  for (let index = 0; index < 6; index++) await input.press('Backspace')
  await expect.poll(before).toBe('none')
  await input.press('Backspace')
  await expect(input).toHaveText('第一行仍有内容')
  await expect.poll(before).toBe('none')
  await input.press('ControlOrMeta+a')
  await input.press('Backspace')
  await expect.poll(before).toBe(placeholder)
  await input.press(nativeEditingKeys.undo)
  await expect(input).toHaveText('第一行仍有内容')
  await expect.poll(before).toBe('none')
  await page.getByRole('button', { name: 'Remount', exact: true }).click()
  await expect.poll(before).toBe('none')
  await input.press('Enter')
  await expect(input).toHaveText('')
  await expect.poll(before).toBe(placeholder)
})

test('placeholder stays hidden while composing text before the draft is published', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.focus()
  await input.evaluate(el => {
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    document.execCommand('insertText', false, '正在输入')
  })
  await expect.poll(() => input.evaluate(el => getComputedStyle(el, '::before').content)).toBe('none')
  await input.evaluate(el => el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '正在输入' })))
  await input.press('Enter')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['正在输入'])
})

async function caretViewport(input: Locator) {
  return input.evaluate(editor => {
    const range = getSelection()!.getRangeAt(0).cloneRange()
    // Empty lines can be represented by a text newline or a BR placeholder.
    if (!range.getClientRects().length) {
      const { startContainer, startOffset } = range
      if (startContainer instanceof Text && startOffset < startContainer.length) {
        range.setEnd(startContainer, startOffset + 1)
      } else if (startContainer.childNodes[startOffset]) {
        range.selectNode(startContainer.childNodes[startOffset])
      }
    }
    const rects = [...range.getClientRects()]
    if (!rects.length) throw new Error('Caret has no visible line')
    const caret = rects.reduce((last, rect) => rect.top >= last.top ? rect : last)
    const top = editor.getBoundingClientRect().top + editor.clientTop
    return {
      caretTop: caret.top,
      visible: caret.top >= top - 1 && caret.bottom <= top + editor.clientHeight + 1,
      scrollTop: editor.scrollTop,
      remaining: editor.scrollHeight - editor.clientHeight - editor.scrollTop,
    }
  })
}

const caretTop = async (input: Locator) => (await caretViewport(input)).caretTop
const longDraft = Array.from({ length: 18 }, (_, index) => `Line ${index + 1}`).join('\n')

async function pasteDraft(input: Locator, text: string) {
  await input.evaluate((editor, text) => {
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', text)
    editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }))
  }, text)
}

function textareaViewport(input: Locator) {
  return input.evaluate((el: HTMLTextAreaElement) => {
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
    const line = el.value.slice(0, el.selectionEnd).split('\n').length
    return {
      line,
      visible: (line - 1) * lineHeight >= el.scrollTop - 1 && line * lineHeight <= el.scrollTop + el.clientHeight + 1,
      remaining: el.scrollHeight - el.clientHeight - el.scrollTop,
    }
  })
}

test('clearing the draft keeps the caret on the first line when the placeholder wraps', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.evaluate(el => { el.style.maxWidth = '140px' })
  await input.fill('x')
  const firstLine = await caretTop(input)
  await input.press('Backspace')
  await expect(input).toHaveAttribute('data-input-empty', 'true')
  expect(await caretTop(input)).toBeCloseTo(firstLine, 0)
  await input.pressSequentially('new')
  await expect(input).toHaveText('new')
  expect(await caretTop(input)).toBeCloseTo(firstLine, 0)
})

for (const shortcut of ['Control+j', 'Shift+Enter']) {
  test(`${shortcut} moves to a new line on the first press and preserves exact text`, async ({ page }) => {
    await page.goto('/codex-conversation.html?initialView=conversation')
    const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
    await input.fill('first')
    const before = await caretTop(input)
    await input.press(shortcut)
    expect(await caretTop(input)).toBeGreaterThan(before + 10)
    await input.pressSequentially('second')
    await input.press(shortcut)
    await input.press(shortcut)
    await input.pressSequentially('fourth')
    await input.press('Enter')
    expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['first\nsecond\n\nfourth'])
  })

  test(`a long paste and ${shortcut} reveal the caret without moving the conversation`, async ({ page }) => {
    await page.goto('/codex-conversation.html?initialView=conversation')
    const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
    await input.waitFor()
    await page.evaluate(() => (window as any).codexFixture.longHistory())
    await expect(page.getByText('Review change 99', { exact: true })).toBeVisible()
    const history = page.getByRole('region', { name: 'Conversation history' })
    await history.evaluate(el => { el.scrollTop = 300 })
    await expect(page.getByRole('button', { name: 'Back to latest' })).toBeVisible()
    await input.focus()
    const readingPosition = await history.evaluate(el => el.scrollTop)

    await pasteDraft(input, longDraft)
    const pasted = await caretViewport(input)
    expect(pasted.visible).toBe(true)
    expect(pasted.scrollTop).toBeGreaterThan(0)

    await input.press(shortcut)
    const newline = await caretViewport(input)
    expect(newline.visible).toBe(true)
    expect(newline.scrollTop).toBeGreaterThan(pasted.scrollTop)
    expect(await history.evaluate(el => el.scrollTop)).toBe(readingPosition)
    expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
  })

  test(`the Janus text composer reveals the caret after paste and ${shortcut}`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto('/memo.html?island=1')
    const input = page.locator('textarea.janus-chat-input')
    await page.evaluate(text => navigator.clipboard.writeText(text), longDraft)
    await input.press('ControlOrMeta+v')
    await expect(input).toHaveValue(longDraft)
    expect(await textareaViewport(input)).toMatchObject({ line: 18, visible: true })
    await input.press(shortcut)
    await expect(input).toHaveValue(longDraft + '\n')
    expect(await textareaViewport(input)).toMatchObject({ line: 19, visible: true })

    await input.evaluate((el: HTMLTextAreaElement) => {
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight)
      const offset = el.value.indexOf('Line 11') + 'Line 11'.length
      el.setSelectionRange(offset, offset)
      el.scrollTop = Math.ceil(11 * lineHeight - el.clientHeight)
    })
    await input.press(shortcut)
    const middle = await textareaViewport(input)
    expect(middle).toMatchObject({ line: 12, visible: true })
    expect(middle.remaining).toBeGreaterThan(100)

    await page.evaluate(() => navigator.clipboard.writeText('First\nSecond\nThird'))
    await input.press('ControlOrMeta+v')
    const pasted = await textareaViewport(input)
    expect(pasted).toMatchObject({ line: 14, visible: true })
    expect(pasted.remaining).toBeGreaterThan(100)
  })
}

test('edits within an overflowing draft keep the caret in view near the edited line', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.focus()
  await pasteDraft(input, longDraft)
  await input.evaluate(editor => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const offset = node.textContent!.indexOf('Line 6')
      if (offset < 0) continue
      getSelection()!.collapse(node, offset + 'Line 6'.length)
      editor.scrollTop = 90
      return
    }
    throw new Error('Could not locate the middle of the draft')
  })
  const before = await caretViewport(input)
  await input.press('Control+j')
  expect(await caretViewport(input)).toMatchObject({ visible: true, scrollTop: before.scrollTop })

  await pasteDraft(input, Array.from({ length: 8 }, () => 'Inserted line').join('\n'))
  const pasted = await caretViewport(input)
  expect(pasted.visible).toBe(true)
  expect(pasted.scrollTop).toBeGreaterThan(before.scrollTop)
  expect(pasted.remaining).toBeGreaterThan(100)
})

test('newline in an empty draft survives undo, redo and remount without an extra blank line', async ({ page }) => {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.press('Control+j')
  await input.pressSequentially('second')
  await input.press('Control+j')
  const beforeUndo = await input.innerText()
  await input.press(nativeEditingKeys.undo)
  await expect.poll(() => input.innerText()).not.toBe(beforeUndo)
  await input.press(nativeEditingKeys.redo)
  await expect.poll(() => input.innerText()).toBe(beforeUndo)
  await page.getByRole('button', { name: 'Remount', exact: true }).click()
  await input.press(nativeEditingKeys.end)
  await input.pressSequentially('third')
  await input.press('Enter')
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['\nsecond\nthird'])
})

test('arrows edit wrapped lines before recalling history and allow editing a recalled entry', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 780 })
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('older history'); await input.press('Enter')
  await page.evaluate(() => (window as any).codexFixture.finish())
  const wrapped = 'A long paragraph with wrapping words to move the cursor within the second visual line without any newline characters.'
  await input.fill(wrapped); await input.press('Enter')
  await page.evaluate(() => (window as any).codexFixture.finish())
  const draft = wrapped + ' Keep this draft.'
  await input.fill(draft)
  const lineHeight = await input.evaluate(el => parseFloat(getComputedStyle(el).lineHeight))
  const secondLinePoint = { x: 24, y: lineHeight * 1.5 }
  await input.click({ position: secondLinePoint })
  const secondLine = await caretTop(input)
  await input.press('ArrowUp')
  await expect(input).toHaveText(draft)
  expect(await caretTop(input)).toBeLessThan(secondLine - 10)
  await input.press('ArrowUp')
  await expect(input).toHaveText(wrapped)
  await input.click({ position: secondLinePoint })
  await expect(input).toHaveText(wrapped)
  await input.press('ArrowUp')
  await expect(input).toHaveText(wrapped)
  await input.press(nativeEditingKeys.end)
  await input.press('ArrowDown')
  await expect(input).toHaveText(draft)
  await input.press('ControlOrMeta+a')
  await page.keyboard.insertText('first')
  await expect(input).toHaveText('first')
  await input.press('Control+j')
  await input.pressSequentially('second')
  await input.press('ArrowUp')
  await expect(input).toHaveText('first\nsecond', { useInnerText: true })
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual(['older history', wrapped])
})
