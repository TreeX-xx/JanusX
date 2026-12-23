import { extensionRegistry } from '@/extensions/registry'
import { FILES_VIEW, GIT_VIEW, getLeafPanes } from '@/lib/workspace-pane'
import { useAppStore } from '@/stores/app'
import { useGlobalToolsStore } from '@/stores/global-tools'
import { useRightToolStore } from '@/stores/right-tools'
import { useWorkspaceStore } from '@/stores/workspace'
import type { FileNode, Terminal } from '@/types'

function setTree(tree: FileNode[]) {
  window.electron.fileTree.load = async () => tree
  useWorkspaceStore.setState({ fileTree: tree, fileTreeLoadState: 'idle' })
}

// Only the IPC boundary and extra extension views are synthetic. Use the real
// workbench, conversation, file tree, Git, sidebar and status drawer.
export function installWorkbenchLoad() {
  let renders = 0
  extensionRegistry.register({ id: 'fixture.load', views: [{
    id: 'panel', title: 'Load fixture', location: 'workspace', scope: 'application', instancePolicy: 'multiple',
    component: ({ instanceKey }) => {
      renders++
      return <input data-load-tool={instanceKey} aria-label={'Tool ' + instanceKey} />
    },
  }] })
  Object.assign(window, { workbenchLoad: {
    renders: () => renders,
    openInspector() {
      extensionRegistry.register({ id: 'fixture.inspector', views: [{
        id: 'panel', title: 'Inspector', location: 'right', scope: 'application',
        component: () => <input aria-label="Inspector draft" />,
      }] })
      useRightToolStore.getState().openTool('extension:fixture.inspector/panel')
    },
    seed(sessions: number, tools: number, files: number) {
      const store = useWorkspaceStore.getState()
      const project = store.workspaces.find(row => row.id === store.activeWorkspaceId)!
      useAppStore.getState().setExpandedWorkspaceIds(() => [project.id])
      for (let i = 0; i < sessions; i++) {
        store.addTerminal({
          id: 'load-' + i, workspaceId: project.id, cwd: project.path, name: 'Session ' + i,
          preset: 'codex', pid: 1000 + i, status: 'wait', conversationEnabled: true,
          conversationInitialView: 'conversation', contextTokens: i + 1000, contextWindowTokens: 200000,
        })
      }
      if (tools) {
        setTree(Array.from({ length: files }, (_, i) => {
          const name = 'sample-' + i + '.html'
          return { name, path: name, type: 'file' }
        }))
        for (let i = 2; i < tools; i++) store.openExtensionView('extension:fixture.load/panel', String(i))
        store.openExtensionView(GIT_VIEW)
        store.openExtensionView(FILES_VIEW)
      }
      store.setActiveTerminal('load-0')
    },
    telemetry(index: number, tokens: number) {
      useWorkspaceStore.getState().updateTerminal('load-' + index, { contextTokens: tokens })
    },
    statusForAll(status: Terminal['status']) {
      const store = useWorkspaceStore.getState()
      for (const terminal of store.terminals) store.updateTerminal(terminal.id, { status })
    },
    directories(count: number) {
      setTree(Array.from({ length: count }, (_, i) => {
        const name = 'folder-' + i
        return { name, path: name, type: 'directory', loaded: true, children: [
          { name: 'needle.html', path: name + '/needle.html', type: 'file' },
        ] }
      }))
    },
    close() {
      const tools = useGlobalToolsStore.getState()
      for (const pane of getLeafPanes(tools.paneTree)) {
        for (const tab of pane.tabs) tools.closePaneTab(pane.id, tab.id)
      }
      const store = useWorkspaceStore.getState()
      for (const terminal of store.terminals) store.removeTerminal(terminal.id)
      store.setActiveFilePath(null)
      setTree([])
    },
  } })
}
