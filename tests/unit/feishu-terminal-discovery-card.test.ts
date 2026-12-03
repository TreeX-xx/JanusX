import { afterEach, describe, expect, it } from 'vitest'
import { buildFeishuTerminalDiscoveryCard, configureFeishuCardActionTokenIssuer, configureFeishuWorkspaceActionTokenIssuer } from '../../plugins/feishu/src/provider'

const context = { provider: 'feishu' as const, operatorOpenId: 'ou-1', chatId: 'oc-1' }

describe('Feishu terminal discovery card', () => {
  afterEach(() => { configureFeishuCardActionTokenIssuer(); configureFeishuWorkspaceActionTokenIssuer() })

  it('shows New controls for a registered workspace with zero terminals', async () => {
    configureFeishuWorkspaceActionTokenIssuer((_context, _workspace, engine) => `token-${engine}`)
    const card = await buildFeishuTerminalDiscoveryCard([], context, [{ id: 'ws-1', name: 'Project', path: 'C:/work/project' }])
    expect(JSON.stringify(card)).toContain('新建 codex')
  })

  it('shows running status but no New controls for an unknown workspace', async () => {
    configureFeishuCardActionTokenIssuer(() => 'bind-token')
    configureFeishuWorkspaceActionTokenIssuer(() => 'create-token')
    const card = await buildFeishuTerminalDiscoveryCard([{ terminalId: 't-1', workspaceId: 'unknown', cwd: 'C:/work/unknown', engine: 'codex' }], context)
    const text = JSON.stringify(card)
    expect(text).toContain('codex · t-1')
    expect(text).not.toContain('新建 codex')
  })
})
