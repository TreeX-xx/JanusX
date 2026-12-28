// weave:plugins-design-design-preview
import type { DesignScope } from '../../../shared/ipc/design'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import { composeRequest, photoKey, studioAction, type PhotoRecord } from '../../../shared/design/studio'
import { conversationPrompt, type ConversationReference } from '../../../shared/conversation-context'
import { enqueueConversationMessage } from '@/stores/conversation-outbox'
import { setConversationReferences } from '@/stores/conversation-context'
import { useWorkspaceStore } from '@/stores/workspace'
import { loadLocalAssetDataUrl } from '@/components/viewers/local-asset'
import type { Terminal } from '@/types'

const belongs = (t: Terminal, scope: DesignScope) =>
  t.workspaceId === scope.workspaceId && t.cwd === scope.worktree && t.conversationEnabled
const active = (t: Terminal) => useWorkspaceStore.getState().activeTerminalId === t.id
const received = new Set<string>()
const incoming = new EventTarget()
const update = () => incoming.dispatchEvent(new Event('change'))

// Electron nativeImage cannot decode WebP. Decode in the renderer and keep the original bytes.
async function imagePreview(data: string) {
  if (!data.startsWith('data:image/webp;')) return undefined
  const image = new Image()
  image.src = data
  await image.decode()
  const width = image.naturalWidth,
    height = image.naturalHeight
  if (!width || !height || width * height > 60_000_000) throw new Error('Invalid or oversized image.')
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 480 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return { width, height, src: canvas.toDataURL('image/jpeg', 0.87) }
}

/** Resolve images from the host conversation only. No panel-supplied paths are read. */
export function observeStudio(scope: DesignScope, notify: () => void) {
  let live = true
  const api = window.electron.design!
  const terminals = useWorkspaceStore.getState().terminals.filter((t) => belongs(t, scope))
  const accept = async (snapshot: ConversationSnapshot | null | undefined) => {
    if (!snapshot || !live) return
    const session = terminals.find((t) => t.id === snapshot.id)
    if (!session) return
    const prompts = new Map<string, string>()
    for (const item of snapshot.items) {
      if (item.type === 'userMessage')
        prompts.set(item.turnId, item.text.split('\n\nReferenced context (read these files as needed):')[0])
      if (!['imageGeneration', 'imageOutput', 'agentMessage'].includes(item.type) || !item.images?.length) continue
      for (const image of item.images) {
        if (!live || image.status !== 'ready' || !image.path) continue
        const key = JSON.stringify([
          scope.workspaceId,
          scope.worktree,
          snapshot.id,
          snapshot.threadId,
          item.id,
          image.id,
          image.path,
        ])
        if (received.has(key)) continue
        received.add(key)
        try {
          const data = await loadLocalAssetDataUrl(image.path)
          if (!data || !live) {
            received.delete(key)
            continue
          }
          const prompt = (prompts.get(item.turnId) ?? '').slice(0, 8000)
          const name = (
            prompt
              .replace(/^\[Design image\][^\n]*\n/, '')
              .trim()
              .split('\n')[0] ||
            image.path.split(/[\\/]/).at(-1) ||
            'Image'
          ).slice(0, 42)
          await api.studio(scope, {
            type: 'import',
            name,
            data,
            preview: await imagePreview(data),
            origin: {
              session: session.name.slice(0, 256),
              terminal: session.id,
              prompt,
              thread: snapshot.threadId || '',
              created: item.receivedAt || Date.now(),
              engine: snapshot.engine,
            },
          })
          if (received.size > 3000) received.delete(received.values().next().value!)
          update()
        } catch {
          received.delete(key)
        }
      }
    }
  }
  incoming.addEventListener('change', notify)
  const subscriptions = terminals.map((t) => {
    void window.electron.terminal
      .conversation(t.id)
      .then(accept)
      .catch(() => {})
    return window.electron.terminal.onConversation(accept, t.id)
  })
  return () => {
    live = false
    incoming.removeEventListener('change', notify)
    subscriptions.forEach((off) => off())
  }
}

export async function studioCommand(
  scope: DesignScope,
  terminal: Terminal | undefined,
  method: string,
  input: unknown,
  valid: (lease?: string) => boolean,
) {
  const api = window.electron.design!
  if (!valid()) throw new Error('Design panel is inactive')
  if (method === 'studio') {
    const action = studioAction.parse(input)
    if (action.type === 'reference' || (action.type === 'import' && action.origin)) throw new Error('Invalid studio operation')
    if ('lease' in action && !valid(action.lease)) throw new Error('Preview changed')
    if (action.type === 'import') action.preview = await imagePreview(action.data)
    if (!valid()) throw new Error('Design panel is inactive')
    const result = await api.studio(scope, action)
    if (['link', 'favorite', 'import'].includes(action.type)) update()
    return result
  }
  if (method === 'photoSource') {
    const id = photoKey.parse(input)
    const photos = (await api.studio(scope, { type: 'list' })) as PhotoRecord[]
    const origin = photos.find((p) => p.id === id)?.origin
    const store = useWorkspaceStore.getState()
    const target = store.terminals.find((t) => t.id === origin?.terminal && belongs(t, scope))
    if (
      !target ||
      !origin ||
      !valid() ||
      (origin.thread && (await window.electron.terminal.conversation(target.id))?.threadId !== origin.thread)
    )
      throw new Error('来源会话已关闭')
    if (valid()) store.setActiveTerminal(target.id)
    return
  }
  if (!terminal || !active(terminal) || !belongs(terminal, scope)) throw new Error('请先打开当前工作树的 Codex 对话')
  if (method === 'quoteImage') {
    const path = (await api.studio(scope, { type: 'reference', id: photoKey.parse(input) })) as string
    const current = await window.electron.terminal.conversation(terminal.id)
    if (!valid() || !active(terminal) || current?.mode !== 'conversation') throw new Error('请先切换到对话模式')
    setConversationReferences(terminal.id, (refs) =>
      refs.some((r) => r.path === path) ? refs : [...refs, { kind: 'image', id: crypto.randomUUID(), name: '参考图', path }],
    )
    return
  }
  const request = composeRequest.parse(input)
  const path = request.reference ? ((await api.studio(scope, { type: 'reference', id: request.reference })) as string) : undefined
  const current = await window.electron.terminal.conversation(terminal.id)
  if (
    !valid() ||
    !active(terminal) ||
    !current ||
    current.id !== terminal.id ||
    current.engine !== 'codex' ||
    current.connection !== 'ready' ||
    current.mode !== 'conversation' ||
    !current.capabilities.submit ||
    current.needsTerminal
  )
    throw new Error('请切换到可用的 Codex 对话后再生成')
  const refs: ConversationReference[] = path ? [{ kind: 'image', id: crypto.randomUUID(), path, name: '参考图' }] : []
  const text =
    '[Design image] 请使用生图工具生成 ' +
    request.count +
    ' 张图片，画幅为 ' +
    request.ratio +
    '。请直接返回图片结果。\n' +
    request.text
  if (!enqueueConversationMessage(current, conversationPrompt(text, refs), 'queue', path ? [path] : undefined, refs, text))
    throw new Error('无法加入当前会话')
  return { terminal: terminal.id, thread: current.threadId || '' }
}
