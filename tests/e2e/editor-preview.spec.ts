import { expect, test } from '@playwright/test'

// Exercise Chromium's real scrollbar in the Markdown pane.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } })

test.beforeEach(async ({ page }) => {
  await page.goto('/editor-preview.html')
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('file tabs keep the terminal dimensions, selection and close target in a narrow window', async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const filename = 'a-long-filename-for-the-preview-editor.ts'
  await page.evaluate(async name => {
    const harness = (window as any).previewHarness
    await harness.open('code.ts')
    await harness.open(name, 'export const preview = true')
  }, filename)
  const strip = page.locator('.filetab-strip')
  const tab = strip.locator('[data-editor-tab]').filter({ hasText: filename })
  const name = tab.getByRole('button', { name: filename, exact: true })
  const close = tab.getByRole('button', { name: `关闭 ${filename}`, exact: true })
  const foreground = await strip.evaluate(node => getComputedStyle(node).color)
  await expect(name).toHaveCSS('color', foreground)
  await expect(tab.locator('[data-file-kind]')).toHaveCSS('color', foreground)
  await expect(tab).toHaveCSS('width', '144px')
  await expect(tab).toHaveCSS('height', '32px')
  await expect(tab).toHaveCSS('border-radius', '7px')
  await expect(strip).toHaveCSS('column-gap', '4px')
  await expect(tab).toBeInViewport({ ratio: 1 })
  await expect(name).toHaveAttribute('title', filename)
  await expect(close).not.toHaveCSS('opacity', '0')
  await tab.hover()
  await expect(close).not.toHaveCSS('opacity', '0')
  const muted = await close.evaluate(node => getComputedStyle(node).color)
  await close.hover()
  await expect(close).toHaveCSS('color', foreground)
  await page.mouse.move(0, 100)

  const first = strip.getByRole('button', { name: 'notes.md', exact: true })
  await first.press('Enter')
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await name.press('Space')
  await expect(name).toHaveAttribute('aria-pressed', 'true')
  await expect(close).not.toHaveCSS('opacity', '0')
  const indicator = strip.getByTestId('editor-tab-indicator')
  await expect(indicator).toHaveCSS('transition-duration', '0s')
  await expect.poll(() => indicator.boundingBox()).toEqual(await tab.boundingBox())
  await name.press('Tab')
  await expect(close).toBeFocused()
  await expect(close).toHaveCSS('color', foreground)
  await expect(close).toHaveCSS('outline-color', muted)
  await close.press('Enter')
  await expect(tab).toHaveCount(0)
  await expect(strip.getByRole('button', { name: 'code.ts', exact: true })).toHaveAttribute('aria-pressed', 'true')
})

for (const embedded of [false, true]) {
  test(`file path actions follow the active tab in ${embedded ? 'embedded' : 'floating'} previews`, async ({ page }) => {
    if (embedded) await page.goto('/editor-preview.html?embedded')
    const more = page.getByRole('button', { name: '更多文件操作' })
    await more.click()
    await page.getByRole('button', { name: '复制绝对路径', exact: true }).click()
    await expect(page.getByRole('status')).toHaveText('已复制文件路径')
    expect(await page.evaluate(() => (window as any).previewHarness.copiedPaths)).toEqual(['C:/fixture/notes.md'])
    await page.evaluate(() => (window as any).previewHarness.open('中文 空格.bin', ''))
    await expect(page.getByRole('status')).toHaveCount(0)
    await page.setViewportSize({ width: 360, height: 640 })
    await more.click()
    await page.getByRole('button', { name: '复制绝对路径', exact: true }).click()
    expect(await page.evaluate(() => (window as any).previewHarness.copiedPaths)).toEqual(['C:/fixture/notes.md', 'C:/fixture/中文 空格.bin'])
    await more.click()
    await page.getByRole('button', { name: '在资源管理器中显示', exact: true }).click()
    expect(await page.evaluate(() => (window as any).previewHarness.revealedPaths)).toEqual(['C:/fixture/中文 空格.bin'])
    await page.locator('[data-editor-tab]').filter({ hasText: 'notes.md' }).click()
    await more.click()
    await page.getByRole('button', { name: '在资源管理器中显示', exact: true }).click()
    expect(await page.evaluate(() => (window as any).previewHarness.revealedPaths)).toEqual(['C:/fixture/中文 空格.bin', 'C:/fixture/notes.md'])
    for (const path of ['C:\\Fixture\\中文 空格.md', 'D:/outside/报告.md', '//server/share/notes.md']) {
      await page.evaluate(path => (window as any).previewHarness.state().openFile(path, 'C:/fixture'), path)
      await more.click()
      await page.getByRole('button', { name: '在资源管理器中显示', exact: true }).click()
      expect(await page.evaluate(() => (window as any).previewHarness.revealedPaths.at(-1))).toBe(path)
    }
    await page.evaluate(() => (window as any).previewHarness.state().openFile('janusx-workspace://remote/home/notes.md', 'C:/fixture'))
    await more.click()
    await expect(page.getByRole('button', { name: '在资源管理器中显示', exact: true })).toBeDisabled()
  })
}

test('file path failures are visible and can be retried without changing the document', async ({ page }) => {
  await page.evaluate(() => { (window as any).previewHarness.failPathAction = true })
  const more = page.getByRole('button', { name: '更多文件操作' })
  for (const name of ['复制绝对路径', '在资源管理器中显示']) {
    await more.click()
    await page.getByRole('button', { name, exact: true }).click()
    await expect(page.getByRole('alert').filter({ hasText: '文件操作失败' })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: '文件操作失败' })).toContainText(name === '复制绝对路径' ? 'Fixture: clipboard unavailable' : 'Fixture: reveal failed')
    await expect(page.locator('[data-editor-tab]')).toHaveCount(1)
  }
  await page.evaluate(() => { (window as any).previewHarness.failPathAction = false })
  await more.click()
  await page.getByRole('button', { name: '在资源管理器中显示', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '文件操作失败' })).toHaveCount(0)
  await more.click()
  await page.getByRole('button', { name: '复制绝对路径', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '文件操作失败' })).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('已复制文件路径')
  expect(await page.evaluate(() => (window as any).previewHarness.state().openFiles[0].isDirty)).toBe(false)
})

test('editing is the default; opt-in HEAD comparison preserves edits and cursor', async ({ page }) => {
  expect(await page.evaluate(() => (window as any).previewHarness.baselineCalls)).toBe(0)
  await expect(page.locator('.monaco-diff-editor')).toHaveCount(0)
  await page.evaluate(() => (window as any).previewHarness.open('code.ts'))
  await expect(page.locator('.view-lines')).toContainText('value = 2')
  await page.locator('.monaco-editor').click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('// unsaved')
  const position = await page.evaluate(() => (window as any).previewHarness.editors()[0].getPosition())
  const compare = page.getByRole('button', { name: '与 HEAD 比较' })
  await compare.click()
  await expect(page.locator('.monaco-diff-editor')).toBeVisible()
  await compare.click()
  await expect(page.locator('.monaco-diff-editor')).toHaveCount(0)
  await expect(page.locator('.view-lines')).toContainText('// unsaved')
  expect(await page.evaluate(() => (window as any).previewHarness.editors()[0].getPosition())).toEqual(position)
  expect(await page.evaluate(() => (window as any).previewHarness.state().openFiles.find((file: any) => file.name === 'code.ts').isDirty)).toBe(true)
  await page.evaluate(() => (window as any).previewHarness.open('missing.ts', 'const newFile = true'))
  await compare.click()
  await expect(page.getByRole('status')).toContainText('没有可用的 HEAD 基线')
  await expect(page.locator('.monaco-diff-editor')).toHaveCount(0)
})

test('narrow diff has one gutter, numbered deletions and persistent layout controls', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 560, height: 720 })
  await page.evaluate(async () => {
    const h = (window as any).previewHarness
    h.baselines['code.ts'] = [
      'const keep = 0',
      `const removed = '${'long deleted text '.repeat(12)}'`,
      'const removedToo = 1',
      'const value = 1',
      'const last = 0',
    ].join('\n')
    await h.open('code.ts', 'const keep = 0\nconst value = 2\nconst last = 0')
  })
  await page.getByRole('button', { name: '与 HEAD 比较' }).click()
  const diff = page.locator('.monaco-diff-editor')
  const inline = page.getByRole('button', { name: '合并', exact: true })
  const split = page.getByRole('button', { name: '并排', exact: true })
  await expect(inline).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => diff.locator('.editor.original').evaluate(el => el.getBoundingClientRect().width)).toBe(0)
  await expect(diff.locator('.diff-deleted-line-number')).toHaveText(['2', '3', '4'])
  // Wrapped old lines must advance following old numbers by their rendered height.
  await expect.poll(() => diff.locator('.diff-deleted-line-number').evaluateAll(nodes =>
    parseFloat((nodes[1] as HTMLElement).style.top) - parseFloat((nodes[0] as HTMLElement).style.top),
  )).toBeGreaterThan(24)
  await expect(diff.locator('.editor.modified .view-lines[data-mprt]')).toContainText('const value = 2')
  const addedText = diff.locator('.editor.modified .diff-code-add').first()
  const inlineDeletion = diff.locator('.view-lines.line-delete .view-line span span').first()
  await expect(addedText).toHaveCSS('color', 'rgb(78, 201, 176)')
  await expect(inlineDeletion).toHaveCSS('color', 'rgb(224, 108, 117)')
  await expect(diff.locator('.diff-code-add').filter({ hasText: 'keep' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '下一处变更' })).toBeEnabled()
  await page.getByRole('button', { name: '下一处变更' }).click()
  await page.screenshot({ path: testInfo.outputPath('diff-unified-dark.png') })
  await split.click()
  await expect(split).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.evaluate(() => (window as any).previewHarness.diffEditors()[0].getOriginalEditor().getLayoutInfo().width)).toBeGreaterThan(100)
  for (const pane of ['original', 'modified']) {
    const slider = diff.locator(`.editor.${pane} .editor-scrollable > .scrollbar.vertical > .slider`)
    await expect(slider).toHaveCSS('border-left-width', '4px')
  }
  await page.setViewportSize({ width: 1100, height: 720 })
  await expect(split).toHaveAttribute('aria-pressed', 'true')
  await expect(diff.locator('.editor.original .diff-code-del').first()).toHaveCSS('color', 'rgb(224, 108, 117)')
  await expect(addedText).toHaveCSS('color', 'rgb(78, 201, 176)')
  await inline.click()
  await page.setViewportSize({ width: 560, height: 720 })
  await page.setViewportSize({ width: 1100, height: 720 })
  await expect(inline).toHaveAttribute('aria-pressed', 'true')
  await page.evaluate(() => (window as any).previewHarness.setTheme('planche'))
  await expect(diff.locator('.diff-deleted-line-number')).toHaveText(['2', '3', '4'])
  await expect(inlineDeletion).toHaveCSS('color', 'rgb(212, 61, 42)')
  await expect(addedText).toHaveCSS('color', 'rgb(46, 107, 94)')
  await page.screenshot({ path: testInfo.outputPath('diff-unified-planche.png') })
  await page.getByRole('button', { name: '与 HEAD 比较' }).click()
  await expect(page.locator('.diff-deleted-line-number')).toHaveCount(0)
  await expect(page.locator('.diff-code-add, .diff-code-del')).toHaveCount(0)
  await page.getByRole('button', { name: '与 HEAD 比较' }).click()
  await expect(inline).toHaveAttribute('aria-pressed', 'true')
})

test('automatic diff layout follows width and handles separated deletions, additions and empty files', async ({ page }) => {
  await page.evaluate(async () => {
    const h = (window as any).previewHarness
    const context = Array.from({ length: 55 }, (_, i) => `const keep${i} = ${i}`)
    h.baselines['code.ts'] = ['const oldFirst = 1', ...context, 'const oldLast = 1'].join('\n')
    await h.open('code.ts', context.join('\n'))
  })
  await page.getByRole('button', { name: '与 HEAD 比较' }).click()
  await expect(page.getByRole('button', { name: '并排', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('原版本 · HEAD', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 560, height: 720 })
  await expect(page.getByRole('button', { name: '合并', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.locator('.diff-deleted-line-number').evaluateAll(nodes =>
    nodes.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(node => node.textContent),
  )).toEqual(['1', '57'])
  await page.getByRole('button', { name: '下一处变更' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).previewHarness.diffEditors()[0].getModifiedEditor().getPosition().lineNumber)).toBeGreaterThan(50)
  await page.getByRole('button', { name: '上一处变更' }).click()
  await expect.poll(() => page.evaluate(() => (window as any).previewHarness.diffEditors()[0].getModifiedEditor().getPosition().lineNumber)).toBeLessThan(5)
  // Replace with a pure insertion, then an empty and finally identical file.
  await page.evaluate(() => {
    const h = (window as any).previewHarness
    h.state().updateContent(h.state().activeFileId, h.baselines['code.ts'] + '\nconst added = 1')
  })
  await expect(page.locator('.diff-deleted-line-number')).toHaveCount(0)
  await page.evaluate(() => {
    const h = (window as any).previewHarness
    h.state().updateContent(h.state().activeFileId, '')
  })
  await expect(page.locator('.diff-deleted-line-number')).toHaveCount(57)
  await page.evaluate(() => {
    const h = (window as any).previewHarness
    h.state().updateContent(h.state().activeFileId, h.baselines['code.ts'])
  })
  await expect(page.getByRole('button', { name: '下一处变更' })).toBeDisabled()
  await expect(page.locator('.diff-deleted-line-number')).toHaveCount(0)
})

test('custom dialog supports cancel, failed-save retry, multiple files and discard', async ({ page }, testInfo) => {
  await page.evaluate(async () => {
    const h = (window as any).previewHarness
    const id = h.state().activeFileId
    h.state().updateContent(id, '# Changed')
    await h.open('code.ts')
    h.state().updateContent(h.state().activeFileId, '// Changed')
    h.failSave = true
  })
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '是否保存更改？' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('li')).toHaveCount(2)
  await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: '保存并关闭' })).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath('save-dialog-dark.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).not.toBeVisible()
  expect(await page.evaluate(() => (window as any).previewHarness.closed)).toBe(0)
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.getByRole('button', { name: '保存并关闭' }).click()
  await expect(dialog.getByRole('alert')).toContainText('无法保存')
  await page.evaluate(() => (window as any).previewHarness.setTheme('planche'))
  await page.screenshot({ path: testInfo.outputPath('save-dialog-light-error.png') })
  expect(await page.evaluate(() => (window as any).previewHarness.closed)).toBe(0)
  await page.evaluate(() => { (window as any).previewHarness.failSave = false })
  await dialog.getByRole('button', { name: '保存并关闭' }).click()
  await expect(dialog).not.toBeVisible()
  expect(await page.evaluate(() => (window as any).previewHarness.saves.length)).toBe(2)
  await page.evaluate(() => {
    const h = (window as any).previewHarness
    h.state().updateContent(h.state().activeFileId, '// discard')
  })
  await page.getByRole('button', { name: '关闭 code.ts' }).click()
  await dialog.getByRole('button', { name: '不保存', exact: true }).click()
  await expect(page.locator('[data-editor-tab]')).toHaveCount(1)
})

test('Markdown follows source blocks, resizes, reaches the end and can disable sync', async ({ page }) => {
  const viewport = page.locator('.preview-scroll-viewport')
  await page.evaluate(() => {
    const editor = (window as any).previewHarness.editors().find((item: any) => item.getDomNode()?.closest('#root'))
    const block = document.querySelectorAll<HTMLElement>('[data-source-line]')[30]
    editor.setScrollTop(editor.getTopForLineNumber(Number(block.dataset.sourceLine)))
  })
  await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(500)
  await expect.poll(() => page.locator('[data-source-line]').nth(30).evaluate(el => {
    const viewport = el.closest('.preview-scroll-viewport')!
    return Math.abs(el.getBoundingClientRect().top - viewport.getBoundingClientRect().top)
  })).toBeLessThan(4)
  await page.setViewportSize({ width: 960, height: 640 })
  await page.evaluate(() => {
    const editor = (window as any).previewHarness.editors()[0]
    editor.layout()
    editor.setScrollTop(editor.getScrollHeight())
  })
  await expect.poll(() => viewport.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(3)
  await page.getByRole('button', { name: '同步滚动' }).click()
  await expect(page.getByRole('button', { name: '同步滚动' })).toHaveAttribute('aria-pressed', 'false')
  const before = await viewport.evaluate(el => el.scrollTop)
  await page.evaluate(() => (window as any).previewHarness.editors()[0].setScrollTop(0))
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('Section 0')
  expect(await viewport.evaluate(el => el.scrollTop)).toBeCloseTo(before, 0)
})

test('file preview and editor share the workbench scrollbar and both thumbs drag', async ({ page }) => {
  const preview = page.locator('.preview-scroll-viewport')
  await expect(preview).toHaveCSS('overflow', 'auto')
  await expect(page.locator('.filetab-strip')).toHaveCSS('scrollbar-width', 'none')
  const editor = page.locator('[data-jx-scrollbar="monaco"]')
  const track = editor.locator('.editor-scrollable > .scrollbar.vertical')
  const thumb = track.locator('> .slider')
  await page.getByRole('button', { name: '同步滚动' }).click()
  await page.mouse.move(0, 0)
  for (const theme of ['dark', 'planche', 'white']) {
    await page.evaluate(theme => (window as any).previewHarness.setTheme(theme), theme)
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const native = await preview.evaluate(node => ({
      size: getComputedStyle(node, '::-webkit-scrollbar').width,
      color: getComputedStyle(node, '::-webkit-scrollbar-thumb').backgroundColor,
      inset: getComputedStyle(node, '::-webkit-scrollbar-thumb').borderLeftWidth,
    }))
    expect(native).toMatchObject({ size: '12px', inset: '4px' })
    await expect(track).toHaveCSS('width', native.size)
    await expect(thumb).toHaveCSS('border-left-width', native.inset)
    await expect(thumb).toHaveCSS('background-color', native.color)
  }

  const rect = (await preview.boundingBox())!
  const x = rect.x + rect.width - 6
  await page.mouse.move(x, rect.y + 12)
  await page.mouse.down()
  await page.mouse.move(x, rect.y + 140, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => preview.evaluate(node => node.scrollTop)).toBeGreaterThan(0)

  await thumb.hover()
  await expect(thumb).toHaveCSS('border-left-width', '3px')
  await page.mouse.down()
  await expect(thumb).toHaveCSS('border-left-width', '2px')
  const start = (await thumb.boundingBox())!
  await page.mouse.move(start.x + start.width / 2, start.y + 140, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => (window as any).previewHarness.editors()[0].getScrollTop())).toBeGreaterThan(0)

  await editor.evaluate(node => node.style.setProperty('--jx-scrollbar-size', '16px'))
  await expect(track).toHaveCSS('width', '16px')
  await expect(editor.locator('.editor-scrollable > .scrollbar.horizontal')).toHaveCSS('height', '16px')
  expect(await preview.evaluate(node => getComputedStyle(node, '::-webkit-scrollbar').width)).toBe('12px')
})

for (const theme of ['planche', 'dark']) {
  test(`${theme} icon modes support keyboard selection, narrow menus and file preferences`, async ({ page }, testInfo) => {
    await page.evaluate(theme => (window as any).previewHarness.setTheme(theme), theme)
    const modes = page.getByRole('radiogroup', { name: '文件显示模式' })
    await expect(modes.getByRole('radio')).toHaveCount(3)
    const split = modes.getByRole('radio', { name: '双栏', exact: true })
    await expect(split).toBeChecked()
    await split.focus()
    await split.press('ArrowLeft')
    await expect(modes.getByRole('radio', { name: '代码', exact: true })).toBeChecked()
    await expect(page.locator('.preview-scroll-viewport')).toHaveCount(0)
    await page.keyboard.press('End')
    await expect(modes.getByRole('radio', { name: '预览', exact: true })).toBeChecked()
    await expect(page.locator('.monaco-editor')).toHaveCount(0)
    await page.keyboard.press('ArrowUp')
    await expect(split).toBeChecked()
    await page.setViewportSize({ width: 360, height: 640 })
    await expect(split).toBeChecked()
    const find = page.getByRole('button', { name: '查找', exact: true })
    await expect(find).toBeHidden()
    await page.getByRole('button', { name: '更多文件操作' }).click()
    await expect(page.getByRole('dialog', { name: '更多文件操作' }).getByRole('button', { name: '查找', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: '更多文件操作' })).toBeFocused()
    expect(await page.locator('.editor-titlebar').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
    await page.screenshot({ path: testInfo.outputPath(`${theme}-narrow.png`) })
    await page.evaluate(() => (window as any).previewHarness.open('code.ts'))
    await expect(modes).toHaveCount(0)
    await page.locator('[data-editor-tab]').filter({ hasText: 'notes.md' }).click()
    await expect(split).toBeChecked()
  })
}

test('Markdown keeps the conversation rhythm, wide tables and reading position per file', async ({ page }) => {
  await page.setViewportSize({ width: 570, height: 640 })
  const content = ['# 文档标题', '第一段', '第二段 `code`',
    '| A | B | C | D | E | F | G | H | I |\n| - | -: | - | - | - | - | - | - | - |\n| a | 2 | c | d | e | f | g | h | i |',
    ...Array.from({ length: 64 }, (_, i) => '段落 ' + i)].join('\n\n')
  await page.evaluate(text => (window as any).previewHarness.open('reading.md', text), content)
  const mode = page.getByRole('radio', { name: '预览', exact: true })
  await mode.click()
  await expect(mode.locator('span')).toBeVisible()
  await expect(mode.locator('svg')).toBeVisible()
  expect((await mode.boundingBox())!.height).toBeLessThanOrEqual(32)
  const reading = page.locator('.document-reading')
  await expect(reading).toHaveCSS('font-size', '15px')
  await expect(reading).toHaveCSS('line-height', '25.5px')
  await expect(reading.locator('h1')).toHaveCSS('font-size', '20px')
  const paragraphs = reading.locator('p')
  const first = (await paragraphs.first().boundingBox())!
  expect((await paragraphs.nth(1).boundingBox())!.y - first.y - first.height).toBeCloseTo(12, 0)
  await expect(reading.locator('code')).toHaveCSS('font-size', '13px')
  await expect(reading.locator('table')).toHaveCSS('font-size', '14px')
  await expect(reading.locator('td').nth(1)).toHaveCSS('text-align', 'right')
  expect(await reading.locator('.md-table-wrap').evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  const viewport = page.locator('.document-viewport')
  expect(await viewport.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await viewport.evaluate(el => { el.scrollTop = 400 })
  const tabs = page.locator('.filetab-strip')
  await tabs.getByRole('button', { name: 'notes.md', exact: true }).click()
  await tabs.getByRole('button', { name: 'reading.md', exact: true }).click()
  await expect(mode).toBeChecked()
  await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(400)
  await page.setViewportSize({ width: 400, height: 640 })
  await expect(mode.locator('span')).toBeHidden()
  await expect(mode.locator('svg')).toBeVisible()
})
