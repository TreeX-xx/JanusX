// weave:workbench-files-windows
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
      if (!scopeChanged && tools.activeFileId !== state.activeFileId) {
        useGlobalToolsStore.setState({ activeFileId: state.activeFileId })
      }
      if (reveal) openGlobalTool(() => tools.openContent(FILE_PREVIEW_TAB))
      else if (!paneId && !scopeChanged) tools.openContent(FILE_PREVIEW_TAB, true)
      else if (scopeChanged && paneId && tools.activeFileId && state.openFiles.some(file => file.id === tools.activeFileId)) {
        state.setActiveFile(tools.activeFileId)
      }
    } else if (paneId && !scopeChanged) {
      tools.closePaneTab(paneId, FILE_PREVIEW_TAB.id)
    }
  }
  sync(useEditorStore.getState(), false, false)
  const offTools = useGlobalToolsStore.subscribe((tools, previous) => {
    if (tools.sessionId === previous.sessionId || !tools.activeFileId) return
    const { paneId } = findPaneContent(tools.paneTree, FILE_PREVIEW_TAB.id)
    if (!paneId) return
    const editor = useEditorStore.getState()
    if (editor.isEmbedded && editor.isVisible && editor.openFiles.some(file => file.id === tools.activeFileId)) {
      editor.setActiveFile(tools.activeFileId)
    } else if (!Object.values(editor.sessions).some(session =>
      session.visible && session.files.some(file => file.id === tools.activeFileId))) {
      // The document was closed in another session. A project being restored
      // still has its files in editor.sessions until switchScope runs.
      tools.closePaneTab(paneId, FILE_PREVIEW_TAB.id)
    }
  })
  const offEditor = useEditorStore.subscribe((state, previous) => {
    const reveal = state.openSequence !== previous.openSequence
    const scopeChanged = state.workspacePath !== previous.workspacePath
    if (reveal || scopeChanged || state.activeFileId !== previous.activeFileId || state.isVisible !== previous.isVisible || state.isEmbedded !== previous.isEmbedded
      || Boolean(state.openFiles.length) !== Boolean(previous.openFiles.length)) {
      sync(state, reveal, scopeChanged)
    }
  })
  return () => { offTools(); offEditor() }
}
