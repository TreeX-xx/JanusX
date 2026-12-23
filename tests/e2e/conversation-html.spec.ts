import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ConversationSnapshot } from '../../src/shared/conversation-display'

// Exercise the real conversation, right-hand tool and editor/browser commands.
async function conversation(page: Page, answer: string, options: { streaming?: boolean; failOnce?: boolean; delay?: boolean } = {}) {
  await page.route('**/sample-*/demo.html', route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><style>body{font:15px system-ui;padding:18px;background:#18181a;color:#eee}input,button{font:inherit;padding:7px;margin-right:8px;border:1px solid #555;border-radius:6px;color:inherit;background:#29292c}</style><label>项目名称 <input></label><button onclick="this.textContent=++count">0</button><script>let count=0</script>',
  }))
  await page.goto('/onboarding.html?existing&launcher&projectReview&theme=dark')
  await page.evaluate(({ answer, options }) => {
    let current: ConversationSnapshot
    const read = window.electron.terminal.conversation
    const listeners = new Set<(snapshot: ConversationSnapshot) => void>()
    const log: string[] = []
    let resume: (() => void) | undefined
    const gate = options.delay ? new Promise<void>(resolve => { resume = resolve }) : null
    window.electron.terminal.onConversation = callback => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    }
    window.electron.terminal.conversation = async id => {
      const snapshot = await read(id)
      if (!snapshot) return null
      current ??= { ...snapshot, turnId: options.streaming ? 'demo' : null, items: [
        { id: 'ask', turnId: 'demo', type: 'userMessage', status: 'completed', text: '给我看看交互页面。' },
        { id: 'answer', turnId: 'demo', type: 'agentMessage', status: options.streaming ? 'inProgress' : 'completed', text: answer },
      ] }
      return structuredClone(current)
    }
    Object.assign(window, { htmlTest: { log, resume, complete(text: string) {
      current.revision++
      current.turnId = null
      current.items[1].text = text
      current.items[1].status = 'completed'
      for (const listener of listeners) listener(structuredClone(current))
    } } })
    let index = 0
    window.electron.file.openHtmlPreview = async request => {
      if (!request.conversation || request.workspacePath !== 'C:/intro-project') throw new Error('Unexpected preview scope')
      const id = 'sample-' + ++index
      log.push('preview ' + request.documentPath)
      if (options.failOnce && index === 1) throw new Error('Unavailable')
      if (gate) await gate
      return { id, url: location.origin + '/' + id + '/demo.html' }
    }
    window.electron.file.closeHtmlPreview = async id => { log.push('close ' + id) }
    window.electron.window.openEditor = async payload => {
      log.push(payload.intent + ' ' + payload.filePath)
      return { success: true }
    }
    window.electron.file.openPreviewLink = async url => { log.push('external ' + url) }
  }, { answer, options })
  const launcher = page.locator('[data-session-launcher="inline"]:visible')
  await launcher.getByRole('combobox', { name: '启动视图' }).click()
  await page.getByRole('option', { name: '对话', exact: true }).click()
  await launcher.getByRole('button', { name: '启动会话' }).click()
  const reply = page.locator('[data-side-item="answer"]')
  await expect(reply).toBeVisible()
  return {
    reply,
    cards: reply.locator('[data-interactive-html]:visible'),
    detail: page.locator('[data-pane-region="tools"] [data-html-detail]'),
    complete: (text: string) => page.evaluate(text => (window as any).htmlTest.complete(text), text),
    log: () => page.evaluate(() => (window as any).htmlTest.log),
  }
}

const frame = (host: Locator) => host.frameLocator('iframe').frameLocator('iframe')
const expand = (host: Locator) => host.getByRole('button', { name: '在右侧展开' }).click()
const back = (host: Locator) => host.getByRole('button', { name: '回到对话中操作' }).click()
const preview = 'preview C:/intro-project/demo.html'

test('a streamed full stop keeps the running HTML page and its return target', async ({ page }) => {
  const link = '[查看交互](demo.html)'
  const { cards, detail, complete, log } = await conversation(page, link, { streaming: true })
  await frame(cards).getByRole('textbox').fill('工作台')
  await frame(cards).getByRole('button').click()
  await expect(frame(cards).getByRole('button')).toHaveText('1')
  await expand(cards)
  await expect(frame(detail).getByRole('textbox')).toHaveValue('工作台')
  await complete(link + '。\n\n接下来可以试着输入。')
  await expect(cards).toHaveCount(1)
  await expect(frame(detail).getByRole('button')).toHaveText('1')
  await back(detail)
  await expect(frame(cards).getByRole('textbox')).toHaveValue('工作台')
  await expect(frame(cards).getByRole('button')).toHaveText('1')
  await expand(cards)
  await expect(frame(detail).getByRole('textbox')).toHaveValue('工作台')
  expect(await log()).toEqual([preview])
})

test('continuing the sentence after expansion keeps the page below the finished paragraph', async ({ page }) => {
  const link = '[原型](demo.html)'
  const { cards, reply, detail, complete, log } = await conversation(page, link, { streaming: true })
  await frame(cards).getByRole('textbox').fill('保留输入')
  await expand(cards)
  await complete(link + ' 还可以在窄窗口使用。')
  await expect(reply.getByRole('link', { name: '原型' })).toBeVisible()
  await expect(frame(detail).getByRole('textbox')).toHaveValue('保留输入')
  await back(detail)
  await expect(frame(cards).getByRole('textbox')).toHaveValue('保留输入')
  await expect(reply.locator('p')).toContainText('原型 还可以在窄窗口使用。')
  await reply.getByRole('link', { name: '原型' }).click()
  await expect(frame(detail).getByRole('textbox')).toHaveValue('保留输入')
  expect(await log()).toEqual([preview])
})

test('prose, source citations and file aliases share one live page on demand', async ({ page }) => {
  const { reply, detail, cards, log } = await conversation(page, [
    '请看 [演示](demo.html) 或 [另一个入口](./demo.html#top)。',
    ':codex-file-citation{path="C:/intro-project/demo.html" purpose="source"}',
    '[外部网页](https://example.test/demo.html)',
  ].join('\n\n'))
  await expect(cards).toHaveCount(0)
  expect(await log()).toEqual([])
  await reply.getByRole('link', { name: '演示' }).press('Enter')
  await frame(detail).getByRole('textbox').fill('保留这个输入')
  await reply.getByRole('link', { name: '另一个入口' }).click()
  await reply.getByRole('link', { name: 'demo.html', exact: true }).click()
  await expect(frame(detail).getByRole('textbox')).toHaveValue('保留这个输入')
  await expect(page.locator('[data-pane-region="tools"] [data-tab-id]')).toHaveCount(1)
  await back(detail)
  await expect(frame(cards).getByRole('textbox')).toHaveValue('保留这个输入')
  await reply.getByRole('link', { name: '另一个入口' }).click()
  await expect(frame(detail).getByRole('textbox')).toHaveValue('保留这个输入')
  await detail.getByRole('button', { name: '更多 HTML 操作' }).click()
  await page.getByRole('button', { name: '编辑预览' }).click()
  await reply.getByRole('link', { name: '外部网页' }).click()
  await expect.poll(log).toEqual([preview, 'edit-preview C:/intro-project/demo.html', 'external https://example.test/demo.html'])
})

test('duplicate cards share pending loads, move the frame and release the last reference', async ({ page }) => {
  const { cards, detail, complete, log } = await conversation(page,
    '[页面](demo.html)\n\n\uE200visualize\uE202{"path":"C:/intro-project/demo.html","title":"交互演示"}\uE201',
    { streaming: true, delay: true })
  await expect(cards).toHaveCount(2)
  await expect.poll(log).toEqual([preview])
  await expand(cards.last())
  await page.evaluate(() => (window as any).htmlTest.resume())
  await expect(detail).toContainText('交互演示')
  await frame(detail).getByRole('textbox').fill('同一份输入')
  await back(detail)
  await expect(frame(cards.last()).getByRole('textbox')).toHaveValue('同一份输入')
  await cards.first().getByRole('button', { name: '在这里操作' }).click()
  await expect(frame(cards.first()).getByRole('textbox')).toHaveValue('同一份输入')
  await expect(cards.locator('iframe')).toHaveCount(1)
  await complete('预览结束。')
  await expect.poll(log).toEqual([preview, 'close sample-1'])
  await expect(page.locator('body > iframe')).toHaveCount(0)
})

test('an unavailable interactive file stays in HTML and can retry without opening the browser', async ({ page }) => {
  const { reply, detail, log } = await conversation(page, '查看 [交互](demo.html)。', { failOnce: true })
  await reply.getByRole('link', { name: '交互' }).click()
  await expect(detail.getByRole('status')).toContainText('无法预览')
  expect(await log()).toEqual([preview])
  await detail.getByRole('button', { name: '重试' }).click()
  await expect(frame(detail).getByRole('textbox')).toBeVisible()
  await detail.getByRole('button', { name: '更多 HTML 操作' }).click()
  await page.getByRole('button', { name: '在内置浏览器打开' }).click()
  await expect.poll(log).toEqual([preview, preview, 'read C:/intro-project/demo.html'])
})

test('closing the last reference while loading releases the late preview exactly once', async ({ page }) => {
  const { cards, complete, log } = await conversation(page, '[页面](demo.html)', { streaming: true, delay: true })
  await expect.poll(log).toEqual([preview])
  await complete('已撤回。')
  await expect(cards).toHaveCount(0)
  await page.evaluate(() => (window as any).htmlTest.resume())
  await expect.poll(log).toEqual([preview, 'close sample-1'])
})
