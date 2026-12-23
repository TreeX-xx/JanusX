import type { Page } from '@playwright/test'
import type { DictationUpdate } from '../../../src/shared/ipc/dictation'

export async function installDictation(page: Page) {
  await page.evaluate(() => {
    const listeners = new Set<(event: DictationUpdate) => void>()
    const commands: string[] = []
    window.electron.dictation = {
      onUpdate(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      command({ id, action }) {
        commands.push(action)
        const send = (state: DictationUpdate['state'], text: string) => listeners.forEach(cb => cb({ id, state, text }))
        if (action === 'stop') Object.assign(window, { finishDictation: send })
        if ((window as Window & { delayDictation?: boolean }).delayDictation) return
        if (action === 'start') { send('recording', ''); send('preview', '正在听写') }
        if (action === 'stop') send('final', '语音输入')
      },
    }
    Object.assign(window, { dictationCommands: commands })
  })
}
