import { expect, test, type Page } from '@playwright/test'
import type { DictationUpdate } from '../../src/shared/ipc/dictation'

async function installDictation(page: Page) {
  await page.evaluate(() => {
    const listeners = new Set<(event: DictationUpdate) => void>()
    const commands: string[] = []
    window.electron.dictation = {
      onUpdate(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      command({ id, action }) {
        commands.push(action)
        const send = (state: DictationUpdate['state'], text: string) => listeners.forEach(cb => cb({ id, state, text }))
        if ((window as any).delayDictation) return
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
  expect(await page.evaluate(() => (window as any).dictationCommands)).toEqual(['start', 'stop', 'start', 'cancel', 'start', 'cancel'])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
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
  await expect(page.getByText('Listening · Click again to finish')).toBeVisible()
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
  expect(await page.evaluate(() => (window as any).dictationCommands)).toEqual(['start', 'stop'])
  expect(await page.evaluate(() => (window as any).codexFixture.calls.sends)).toEqual([])
})

test('clicking again during startup cancels the pending capture', async ({ page }) => {
  await openCodex(page)
  await page.evaluate(() => { (window as any).delayDictation = true })
  const mic = page.getByRole('button', { name: /Dictate on this Mac/ })
  await mic.click()
  await expect(page.getByText('Preparing on-device dictation…')).toBeVisible()
  await page.locator('button[aria-busy="true"][aria-pressed="false"]').click()
  await expect(mic).toBeEnabled()
  expect(await page.evaluate(() => (window as any).dictationCommands)).toEqual(['start', 'cancel'])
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
})
