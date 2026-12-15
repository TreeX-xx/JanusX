import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'

describe('Feishu settings contribution', () => {
  it('keeps connection and control setup in the optional settings view', async () => {
    const manifest = JSON.parse(await readFile('plugins/feishu/manifest.json', 'utf8'))
    const plugin = await readFile('plugins/feishu/src/settings.tsx', 'utf8')
    const desktop = await readFile('src/renderer/src/components/NotificationSettingsPanel.tsx', 'utf8')
    expect(manifest.contributes.views).toContainEqual(expect.objectContaining({ location: 'settings', scope: 'application' }))
    for (const field of ['connection.start', 'inboundControlEnabled', 'allowedOpenIds', 'bindingTtlMinutes',
      'actionTokenTtlMinutes', 'auditRetentionDays', 'maxPromptLength', 'groupPromptPrefix']) {
      expect(plugin).toContain(field)
      expect(desktop).not.toContain(field)
    }
  })
})
