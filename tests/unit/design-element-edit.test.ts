import { afterEach, expect, it, vi } from 'vitest'
import { attachDesign } from '../../src/renderer/src/design/attach'
import { enqueueConversationMessage } from '../../src/renderer/src/stores/conversation-outbox'
import { setConversationReferences } from '../../src/renderer/src/stores/conversation-context'
import type { Terminal } from '../../src/renderer/src/types'

vi.mock('@/stores/workspace', () => ({ useWorkspaceStore: {} }))
vi.mock('@/stores/conversation-outbox', () => ({ enqueueConversationMessage: vi.fn(() => true) }))
vi.mock('@/stores/conversation-context', () => ({ setConversationReferences: vi.fn() }))
vi.mock('@/i18n', () => ({ default: { t: (text: string) => text } }))
vi.mock('@/lib/terminal-launch', () => ({}))
vi.mock('../../src/renderer/src/design/open-preview', () => ({}))

const terminal = { id: 'A', preset: 'codex', conversationEnabled: true, conversationDraft: 'unsent draft' } as Terminal
const element = { tag: 'button', label: 'Save', selector: '#save' }
const edit = (valid = true, mode: 'draft' | 'send' = 'send') =>
  attachDesign({ workspaceId: 'project', worktree: '/project' }, terminal, 'Screen.tsx', '', 'lease', element,
    undefined, { request: 'More space', mode, valid: () => valid })
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it('sends an explicit edit to the active conversation with a scoped reference and preserves the existing draft', async () => {
  const snapshot = { id: 'A', mode: 'conversation', connection: 'ready', capabilities: { submit: true } }
  const input = vi.fn()
  vi.stubGlobal('window', { electron: { terminal: { conversation: async () => snapshot, input } } })
  await edit()
  expect(enqueueConversationMessage).toHaveBeenCalledWith(snapshot, expect.stringContaining('More space'), 'queue', undefined,
    [expect.objectContaining({ path: '/project/Screen.tsx', quote: JSON.stringify(element) })], '[Design edit] More space')
  expect(setConversationReferences).not.toHaveBeenCalled()
  expect(input).not.toHaveBeenCalled()
  expect(terminal.conversationDraft).toBe('unsent draft')
})

it('does not send to a stale target or submit a terminal draft', async () => {
  const input = vi.fn()
  vi.stubGlobal('window', { electron: { terminal: { conversation: async () => ({ mode: 'terminal' }), input } } })
  await expect(edit()).rejects.toThrow()
  await expect(edit(false, 'draft')).rejects.toThrow()
  expect(input).not.toHaveBeenCalled()
  expect(enqueueConversationMessage).not.toHaveBeenCalled()
  await edit(true, 'draft')
  expect(input).toHaveBeenCalledOnce()
  expect(input.mock.calls[0][1]).not.toMatch(/[\r\n]/)
})
