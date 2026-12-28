import { afterEach, expect, it, vi } from 'vitest'
import { observeStudio, studioCommand } from '../../src/renderer/src/design/studio'
import { enqueueConversationMessage } from '../../src/renderer/src/stores/conversation-outbox'
import { loadLocalAssetDataUrl } from '../../src/renderer/src/components/viewers/local-asset'
import type { Terminal } from '../../src/renderer/src/types'

vi.mock('@/stores/workspace', () => ({ useWorkspaceStore: { getState: () => state } }))
vi.mock('@/stores/conversation-outbox', () => ({ enqueueConversationMessage: vi.fn(() => true) }))
vi.mock('@/stores/conversation-context', () => ({ setConversationReferences: vi.fn() }))
vi.mock('@/components/viewers/local-asset', () => ({ loadLocalAssetDataUrl: vi.fn(async () => 'data:image/png;base64,AAAA') }))

const scope = { workspaceId: 'project', worktree: '/project' }
const terminal = {
  id: 'A',
  name: 'Home',
  cwd: scope.worktree,
  workspaceId: scope.workspaceId,
  conversationEnabled: true,
} as Terminal
const state = { terminals: [terminal, { ...terminal, id: 'B', cwd: '/elsewhere' }], activeTerminalId: 'A' }
const ready = {
  id: 'A',
  mode: 'conversation',
  threadId: 'thread',
  engine: 'codex',
  connection: 'ready',
  capabilities: { submit: true },
}
const valid = () => true
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('queues the reference, aspect and requested count only in the active conversation', async () => {
  const studio = vi.fn(async () => '/media/source.png')
  const conversation = vi.fn(async () => ready)
  vi.stubGlobal('window', { electron: { design: { studio }, terminal: { conversation } } })
  const request = { text: '湖畔清晨', count: 2, ratio: '16:9', reference: 'alpine' }
  await studioCommand(scope, terminal, 'composeImage', request, valid)
  expect(studio).toHaveBeenCalledWith(scope, { type: 'reference', id: 'alpine' })
  expect(enqueueConversationMessage).toHaveBeenCalledWith(
    ready,
    expect.stringMatching(/2 张图片.*16:9.*\n湖畔清晨/s),
    'queue',
    ['/media/source.png'],
    [expect.objectContaining({ kind: 'image', path: '/media/source.png' })],
    expect.stringContaining('湖畔清晨'),
  )
  await expect(studioCommand(scope, state.terminals[1], 'composeImage', request, valid)).rejects.toThrow()
  await expect(studioCommand(scope, terminal, 'composeImage', request, () => false)).rejects.toThrow()
  await expect(studioCommand(scope, terminal, 'studio', { type: 'reference', id: 'alpine' }, valid)).rejects.toThrow()
  expect(enqueueConversationMessage).toHaveBeenCalledTimes(1)
})

it('indexes ready output once in the active worktree and excludes user attachments', async () => {
  const image = (path: string) => ({ id: path, path, status: 'ready' })
  const snapshot = {
    ...ready,
    items: [
      { turnId: 'turn', id: 'prompt', type: 'userMessage', text: '湖景', images: [image('/private.png')] },
      {
        turnId: 'turn',
        id: 'result',
        type: 'imageGeneration',
        images: [image('/lake.png'), { ...image('/pending.png'), status: 'pending' }],
      },
    ],
  }
  const studio = vi.fn(async () => true)
  const off = vi.fn()
  const conversation = vi.fn(async () => snapshot)
  const onConversation = vi.fn(() => off)
  vi.stubGlobal('window', { electron: { design: { studio }, terminal: { conversation, onConversation } } })
  const notify = vi.fn()
  const close = observeStudio(scope, notify)
  await vi.waitFor(() => expect(notify).toHaveBeenCalledOnce())
  expect(conversation).toHaveBeenCalledOnce()
  expect(loadLocalAssetDataUrl).toHaveBeenCalledExactlyOnceWith('/lake.png')
  expect(studio).toHaveBeenCalledWith(
    scope,
    expect.objectContaining({
      type: 'import',
      name: '湖景',
      origin: expect.objectContaining({ terminal: 'A', session: 'Home', thread: 'thread', prompt: '湖景' }),
    }),
  )
  close()
  expect(off).toHaveBeenCalledOnce()
})
