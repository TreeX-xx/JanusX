import { expect, test, type Page } from '@playwright/test'
import type { DictationUpdate } from '../../src/shared/ipc/dictation'

type FixtureWindow = Window & {
  delayDictation?: boolean
  dictationCommands: string[]
  events: string[]
  finishInstall(): void
  finishDictation(state: DictationUpdate['state'], text: string): void
  codexFixture: { calls: { sends: string[] } }
}

async function installDictation(page: Page) {
  await page.evaluate(() => {
    const listeners = new Set<(event: DictationUpdate) => void>()
    const commands: string[] = []
    window.electron.dictation = {
      onUpdate(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      command({ id, action }) {
        commands.push(action)
        const send = (state: DictationUpdate['state'], text: string) => listeners.forEach(cb => cb({ id, state, text }))
        if (action === 'stop') Object.assign(window, { finishDictation: send })
        if ((window as FixtureWindow).delayDictation) return
        if (action === 'start') { send('recording', ''); send('preview', '正在听写') }
        if (action === 'stop') send('final', '语音输入')
      },
    }
    Object.assign(window, { dictationCommands: commands })
  })
}

async function openCodex(page: Page) {
  await page.goto('/codex-conversation.html?initialView=conversation')
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.waitFor()
  await installDictation(page)
  await page.getByRole('button', { name: 'Remount' }).click()
}

test('Windows prompts before installing, supports cancel and starts only on an explicit click', async ({ page }) => {
  await openCodex(page)
  await page.evaluate(() => {
    const api = window.electron.dictation!
    const original = api.command
    let ready = false
    let progress: ((percent: number) => void) | undefined
    let finish: ((state: 'cancelled' | 'ready') => void) | undefined
    const events: string[] = []
    Object.assign(window, { events, finishInstall: () => { ready = true; finish?.('ready') } })
    let update: (value: DictationUpdate) => void
    const listen = api.onUpdate
    api.onUpdate = callback => { update = callback; return listen(callback) }
    api.command = command => {
      if (command.action === 'start' && !ready) return update({ id: command.id, state: 'error', text: 'missing' })
      original(command)
    }
    api.component = {
      onProgress: listener => { progress = listener; return () => { progress = undefined } },
      manage: async action => {
        events.push(action)
        if (action === 'cancel') { finish?.('cancelled'); return 'cancelled' }
        if (action !== 'install') return ready ? 'ready' : 'missing'
        progress?.(45)
        return new Promise(resolve => { finish = resolve })
      },
    }
  })
  await page.getByRole('button', { name: 'Remount' }).click()
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  const mic = page.getByRole('button', { name: /Dictate on this PC/ })
  await input.fill('keep')
  await input.evaluate(el => el.dispatchEvent(new KeyboardEvent('keydown', {
    bubbles: true, ctrlKey: true, shiftKey: true, code: 'KeyD', isComposing: true,
  })))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await input.press('Control+Shift+d')
  const dialog = page.getByRole('dialog', { name: 'Enable offline dictation' })
  await expect(dialog).toContainText('145 MB')
  expect(await page.evaluate(() => (window as FixtureWindow).events)).toEqual([])
  await dialog.getByRole('button', { name: 'Download and enable' }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('45%')
  await page.getByRole('button', { name: 'Cancel download' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(input).toHaveText('keep')
  await mic.click()
  await dialog.getByRole('button', { name: 'Download and enable' }).click()
  await page.evaluate(() => (window as FixtureWindow).finishInstall())
  await expect(page.getByRole('dialog')).toContainText('Offline dictation is ready')
  expect(await page.evaluate(() => (window as FixtureWindow).dictationCommands)).toEqual([])
  await page.getByRole('button', { name: 'Start dictating' }).click()
  await expect(page.getByText('正在听写', { exact: false })).toBeVisible()
  await input.press('Enter')
  await expect(input).toHaveText('keep语音输入')
  expect(await page.evaluate(() => (window as FixtureWindow).events)).toEqual(['install', 'cancel', 'install'])
  expect(await page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual([])
})

test('Windows settings confirm removal and offer installation again', async ({ page }) => {
  await page.goto('/settings.html')
  const settings = page.locator('[data-workbench-settings]')
  await expect(settings.locator('[data-tab="general"]')).toBeVisible()
  await page.evaluate(() => {
    let installed = true
    window.electron.dictation = {
      command: () => {}, onUpdate: () => () => {},
      component: {
        onProgress: () => () => {},
        manage: async action => {
          if (action === 'remove') installed = false
          return installed ? 'ready' : 'missing'
        },
      },
    }
  })
  await settings.locator('[data-tab="appearance"]').click()
  await settings.locator('[data-tab="general"]').click()
  await settings.getByRole('button', { name: '删除组件' }).click()
  const prompt = page.getByRole('dialog', { name: '删除离线听写组件？' })
  await expect(prompt).toContainText('193 MB')
  await prompt.getByRole('button', { name: '删除组件' }).click()
  await expect(settings.getByRole('button', { name: '下载并启用' })).toBeVisible()
})

test('local dictation previews without sending, inserts at selection, undoes and cancels on workspace change', async ({ page }) => {
  await openCodex(page)
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  const mic = page.getByRole('button', { name: /Dictate on this Mac/ })
  await input.fill('检查功能')
  await input.press('Home')
  await input.press('ArrowRight')
  await input.press('ArrowRight')
  await mic.click()
  await expect(page.getByText('正在听写')).toBeVisible()
  const composer = page.locator('[data-dictation-composer]').filter({ has: input })
  await expect(composer.locator('[data-dictation-preview]')).toHaveText('检查正在听写功能')
  await expect(input).toHaveText('检查功能')
  await input.press('Enter')
  await expect(composer.locator('[data-dictation-preview]')).toHaveCount(0)
  await expect(input).toHaveText('检查语音输入功能')
  await input.press('ControlOrMeta+z')
  await expect(input).toHaveText('检查功能')
  await input.press('Meta+Shift+d')
  await expect(page.getByText('正在听写')).toBeVisible()
  await input.press('Escape')
  await expect(input).toHaveText('检查功能')
  await mic.click()
  await page.getByRole('button', { name: 'Other workspace' }).click()
  await expect(page.getByText('正在听写')).toHaveCount(0)
  expect(await page.evaluate(() => (window as FixtureWindow).dictationCommands)).toEqual(['start', 'stop', 'start', 'cancel', 'start', 'cancel'])
  expect(await page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual([])
})

test('one click keeps listening until the same button is clicked again', async ({ page }) => {
  await openCodex(page)
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  const mic = page.getByRole('button', { name: /Dictate on this Mac/ })
  await input.focus()
  const initial = await mic.boundingBox()
  await mic.click()
  const stop = page.getByRole('button', { name: /Finish and insert into draft/ })
  await expect(stop).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Listening · Enter to keep draft')).toBeVisible()
  await expect(stop).toBeVisible()
  await expect(page.getByText('00:01', { exact: true })).toBeVisible()
  const composer = page.locator('[data-dictation-composer]').filter({ has: input })
  // Theme accents can be orange. The draft and its recording state share neutral focus colors.
  const colors = () => composer.evaluate(host => {
    const style = getComputedStyle(host)
    const caret = host.querySelector('[data-dictation-preview] [aria-hidden="true"]')!
    return [style.borderColor, style.boxShadow, getComputedStyle(caret).backgroundColor]
  })
  const neutral = await colors()
  await composer.evaluate(host => {
    host.style.setProperty('--shell-accent', 'magenta')
    host.style.setProperty('--shell-accent-soft', 'magenta')
    host.getAnimations().forEach(animation => animation.finish())
  })
  expect(await colors()).toEqual(neutral)
  await expect(input).toHaveText('')
  // A centered empty composer can grow a few pixels. A second click at
  // the original location must still land on stop without moving the mouse.
  if (!initial) throw new Error('Missing dictation button')
  await page.mouse.click(initial.x + initial.width / 2, initial.y + initial.height / 2)
  await expect(input).toHaveText('语音输入')
  await expect(mic).toHaveAttribute('aria-pressed', 'false')
  expect(await page.evaluate(() => (window as FixtureWindow).dictationCommands)).toEqual(['start', 'stop'])
  expect(await page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual([])
})

test('one click sends the final transcript with the draft exactly once', async ({ page }) => {
  await openCodex(page)
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('检查功能')
  await input.press('Home')
  await input.press('ArrowRight')
  await input.press('ArrowRight')
  await page.getByRole('button', { name: /Dictate on this Mac/ }).click()
  await page.evaluate(() => { (window as FixtureWindow).delayDictation = true })
  const send = page.getByRole('button', { name: 'Finish dictation and send message' })
  expect(await send.evaluate(button => getComputedStyle(button.querySelector('svg')!).stroke !== getComputedStyle(button).backgroundColor)).toBe(true)
  await send.click()
  await expect(send).toBeDisabled()
  await input.press('Enter')
  expect(await page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual([])
  await page.evaluate(() => {
    const finish = (window as FixtureWindow).finishDictation
    finish('final', '语音输入')
    finish('final', '重复结果')
  })
  await expect.poll(() => page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual(['检查语音输入功能'])
  await expect(input).toHaveText('')
  expect(await page.evaluate(() => (window as FixtureWindow).dictationCommands)).toEqual(['start', 'stop'])
})

test('closing while finishing or receiving an empty result never sends the existing draft', async ({ page }) => {
  await openCodex(page)
  const input = page.getByRole('combobox', { name: 'Message Codex', exact: true })
  await input.fill('保留草稿')
  for (const cancel of [true, false]) {
    await page.getByRole('button', { name: /Dictate on this Mac/ }).click()
    await page.evaluate(() => { (window as FixtureWindow).delayDictation = true })
    await page.getByRole('button', { name: 'Finish dictation and send message' }).click()
    if (cancel) await page.getByRole('button', { name: /Close or cancel dictation/ }).click()
    await page.evaluate(text => {
      (window as FixtureWindow).delayDictation = false
      ;(window as FixtureWindow).finishDictation('final', text)
    }, cancel ? '迟到的结果' : ' ')
    if (!cancel) await expect(page.getByText('No speech detected. Please try again.')).toBeVisible()
    await expect(input).toHaveText('保留草稿')
    expect(await page.evaluate(() => (window as FixtureWindow).codexFixture.calls.sends)).toEqual([])
  }
})

test('clicking again during startup cancels the pending capture', async ({ page }) => {
  await openCodex(page)
  await page.evaluate(() => { (window as FixtureWindow).delayDictation = true })
  const mic = page.getByRole('button', { name: /Dictate on this Mac/ })
  await mic.click()
  await expect(page.getByText('Preparing on-device dictation…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Finish dictation and send message' })).toBeDisabled()
  await page.locator('button[aria-busy="true"][aria-pressed="false"]').click()
  await expect(mic).toBeEnabled()
  expect(await page.evaluate(() => (window as FixtureWindow).dictationCommands)).toEqual(['start', 'cancel'])
})

test('Janus morphs its textarea in place and restores a selection on cancel', async ({ page }) => {
  await page.goto('/')
  const face = page.locator('.janus-island')
  await face.waitFor()
  await installDictation(page)
  await face.dblclick()
  const host = page.locator('.janus-chat-input-wrapper:visible').first()
  const input = host.locator('textarea')
  await input.fill('前原文后')
  await input.evaluate(field => field.setSelectionRange(1, 3))
  const mic = host.getByRole('button', { name: /Dictate on this Mac/ })
  await mic.click()
  const preview = host.locator('[data-dictation-preview]')
  await expect(preview).toBeVisible()
  await expect(preview).toHaveText('前正在听写后')
  await expect(host.locator('.janus-chat-send')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue('前原文后')
  await expect(preview).toHaveCount(0)
  await mic.click()
  await host.getByRole('button', { name: /Finish and insert/ }).click()
  await expect(input).toHaveValue('前语音输入后')
  await expect(host.locator('.janus-chat-send')).toBeVisible()
  await input.fill('')
  await mic.click()
  await host.getByRole('button', { name: 'Finish dictation and send message' }).click()
  await expect(page.locator('[data-last-sent-prompt]')).toHaveAttribute('data-last-sent-prompt', '语音输入')
  await expect(input).toHaveValue('')
})
