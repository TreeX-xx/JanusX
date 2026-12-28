import { useWorkspaceStore } from '@/stores/workspace'
import { enqueueConversationMessage } from '@/stores/conversation-outbox'
import { conversationPrompt } from '../../../shared/conversation-context'
import { setConversationReferences } from '@/stores/conversation-context'
import { launchTerminalPreset } from '@/lib/terminal-launch'
import type { Terminal } from '@/types'
import i18n from '@/i18n'
import type { DesignScope } from '../../../shared/ipc/design'
import { htmlDocumentSource, isHtmlDesign, isProjectPage } from '../../../shared/design/targets'
import { isStandalone, standaloneEntry } from '../../../shared/design/standalone'
import { designSessionKey, setDesignSession, type DesignElement } from './session-state'
import type { SuperAgentDesignTarget } from './session-state'
import { returnToSuperAgent } from './open-preview'

function pasteDesignContext(id: string, json: string, shell: boolean) {
  // Keep paths and selectors valid JSON while making shell expansions and pasted control characters literal.
  const text = shell ? json.replace(/\\(["\\])|[$\x60%!\x7f-\x9f\u2028\u2029]/g, (match, escaped?: string) =>
    '\\u' + (escaped ?? match).charCodeAt(0).toString(16).padStart(4, '0')) : json
  window.electron.terminal.input(id, '\x1b[200~' + text + ' \x1b[201~')
}

export async function attachDesign(scope: DesignScope, terminal: Terminal | undefined, source: string, title: string, lease: string, element?: DesignElement, worker?: SuperAgentDesignTarget,
  edit?: { request: string; mode: 'send' | 'draft'; valid: () => boolean }, note?: string) {
  const { workspaceId, worktree } = scope
  const api = window.electron.design!
  const independent = isStandalone(source), routePreview = isProjectPage(source)
  const t = i18n.t.bind(i18n)
  async function currentRoute() {
    const url = await api.location(lease)
    if (!url) throw new Error(t('common:design.pageUnavailable'))
    return new URL(url)
  }
  const file = independent ? standaloneEntry : isHtmlDesign(source) ? htmlDocumentSource(await currentRoute()) : source
  const path = independent ? await api.independentFile(source) : routePreview ? (await currentRoute()).href : worktree.replace(/[\\/]$/, '') + '/' + file
  const quote = element && JSON.stringify({ tag: element.tag, label: element.label, selector: element.selector, note })
  const context = JSON.stringify(path) + (quote ? ' ' + quote : '')
  const kind = element ? 'element' : routePreview ? 'page' : 'file'
  const name = element ? element.label || element.tag : routePreview ? title : file.split('/').pop()!
  if (worker) {
    const id = `superagent:${worker.conversationId}:${workspaceId}`
    setConversationReferences(id, refs => [...refs, { id: crypto.randomUUID(), kind, name, path,
      quote: worker.workId ? JSON.stringify({ workId: worker.workId, work: worker.title, branch: worker.branch, selector: element?.selector }) : quote }])
    returnToSuperAgent()
    return
  }
  if (!terminal) {
    const ws = useWorkspaceStore.getState().workspaces.find(item => item.id === workspaceId)
    const preset = ws?.lastTerminalType ?? 'codex'
    const result = await launchTerminalPreset({ workspaceId, cwd: worktree, workspacePath: worktree, preset,
      initialInput: preset === 'shell' ? undefined : t('common:design.context', { path: context }) })
    if (!result?.ok) throw new Error(result && !result.ok ? result.error : t('common:design.launchError'))
    if (preset === 'shell' && (element || routePreview)) pasteDesignContext(result.terminalId, context, true)
    setDesignSession(designSessionKey(scope, result.terminalId), { source, page: 'preview' })
    return
  }
  const conversation = terminal.conversationEnabled && await window.electron.terminal.conversation(terminal.id)
  if (edit) {
    const direct = conversation && conversation.mode === 'conversation'
    if (!element || !edit.valid() || !!direct !== (edit.mode === 'send') || terminal.preset === 'shell' || terminal.preset === 'dsh') throw new Error('Selection changed')
    const instruction = '[Design edit] ' + edit.request.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').trim()
    const reference = { id: crypto.randomUUID(), kind: 'element' as const, name, path, quote }
    // Preserve the conversation composer and any manual attachments. PTYs only
    // receive bracketed paste, never Return or a raw control character.
    if (conversation && direct) {
      if (conversation.connection !== 'ready' || !conversation.capabilities.submit || conversation.needsTerminal ||
        !enqueueConversationMessage(conversation, conversationPrompt(instruction, [reference]), 'queue', undefined, [reference], instruction))
        throw new Error('Conversation unavailable')
    } else {
      pasteDesignContext(terminal.id, instruction + ' ' + context.replace(/[\u007f-\u009f\u2028\u2029]/g, ' '), false)
    }
    return
  }
  if (conversation && conversation.mode === 'conversation') {
    setConversationReferences(terminal.id, refs =>
      refs.some(ref => !ref.inline && ref.path === path && ref.kind === kind && ref.quote === quote)
        ? refs : [...refs, { id: crypto.randomUUID(), kind, name, path, quote }])
  } else {
    pasteDesignContext(terminal.id, context, terminal.preset === 'shell')
  }
}
