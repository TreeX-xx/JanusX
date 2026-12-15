// Note: .agents/notes/workbench/files/unified-file-window.md
import { useEditorStore } from '@/stores/editor'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { openGlobalTool } from './global-tool-entry'
import { FILE_PREVIEW_TAB, findPaneContent } from './workspace-pane'

// Only the main window installs this bridge. A floating editor keeps its own IPC destination.
export function connectEditorToolPane() {
  function sync(state: ReturnType<typeof useEditorStore.getState>, reveal: boolean, scopeChanged: boolean) {
    const tools = useGlobalToolsStore.getState()
    const { paneId } = findPaneContent(tools.paneTree, FILE_PREVIEW_TAB.id)
    if (state.isEmbedded && state.isVisible && state.openFiles.length) {
      if (reveal) openGlobalTool(() => tools.openContent(FILE_PREVIEW_TAB))
      else if (!paneId) tools.openContent(FILE_PREVIEW_TAB, true)
    } else if (paneId && !scopeChanged) {
      tools.closePaneTab(paneId, FILE_PREVIEW_TAB.id)
    }
  }
  sync(useEditorStore.getState(), false, false)
  return useEditorStore.subscribe((state, previous) => {
    const reveal = state.openSequence !== previous.openSequence
    const scopeChanged = state.workspacePath !== previous.workspacePath
    if (reveal || scopeChanged || state.isVisible !== previous.isVisible || state.isEmbedded !== previous.isEmbedded
      || Boolean(state.openFiles.length) !== Boolean(previous.openFiles.length)) {
      sync(state, reveal, scopeChanged)
    }
  })
}
