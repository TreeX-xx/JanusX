import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { focusTerminal } from '@/lib/terminal-navigation'
import { useAppStore } from '@/stores/app'
import { useWorkspaceStore } from '@/stores/workspace'
import { getScopePathForWorkspace, getActiveScopePath, loadWorkspaceFileTree } from '@/features/workspace/actions'
import { petRequestKey, type PetRequest } from '../../../../shared/ipc/janus-pet'

export async function revealPetRequest(request: PetRequest): Promise<boolean> {
  const store = useWorkspaceStore.getState()
  const id = request.terminalId
  if (!store.terminals.some(t => t.id === id)) {
    const workspace = store.workspaces.find(w => w.id === request.workspaceId)
    if (!workspace || !store.terminalSnapshots[workspace.id]?.terminals.some(t => t.id === id)) return false
    store.setActiveWorkspace(workspace.id)
    const path = getScopePathForWorkspace(workspace.id, workspace.path)
    void loadWorkspaceFileTree(path, () => getActiveScopePath() === path).catch(() => {})
  }
  focusWorkspaceFront()
  store.setActiveTerminal(id)
  useAppStore.getState().setLoadState('terminal-active')
  if (request.native) {
    requestAnimationFrame(() => focusTerminal(id))
    return true
  }
  const api = window.electron.terminal
  const snapshot = await api.conversation(id)
  if (!snapshot) return false
  const pending = request.kind === 'approval' ? snapshot.approvals : snapshot.questions ?? []
  if (!pending.some(item => petRequestKey(id, snapshot.threadId, request.kind, item.id) === request.key)) return false
  if (snapshot.mode !== 'conversation') await api.conversationCommand(id, { type: 'mode', mode: 'conversation' })

  return focusPetRequest(request.key)
}

export function focusPetRequest(key: string): Promise<boolean> {
  return new Promise(resolve => {
    const find = () => {
      const cards = document.querySelectorAll<HTMLElement>('[data-pet-request="' + CSS.escape(key) + '"]')
      const card = [...cards].find(element => element.checkVisibility({ visibilityProperty: true }) && element.getClientRects().length)
      if (!card) return
      observer.disconnect()
      clearTimeout(timer)
      card.scrollIntoView({ block: 'nearest' })
      card.focus({ preventScroll: true })
      resolve(true)
    }
    const observer = new MutationObserver(find)
    const timer = setTimeout(() => { observer.disconnect(); resolve(false) }, 2200)
    observer.observe(document.body, { subtree: true, attributes: true, childList: true })
    find()
  })
}
