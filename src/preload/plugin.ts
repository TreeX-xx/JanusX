// No API or IPC channel is exposed. Main transfers only this instance's port.
import { ipcRenderer, webFrame } from 'electron'
import scrollbars from '../../packages/ui/src/scrollbars.css?raw'
import settingsPage from '../../packages/ui/src/settings-page.css?raw'

// Existing signed plugins opt in through their public settings surfaces, including portalled lists.
webFrame.insertCSS(`@scope ([data-jx-settings-scroll], [data-jx-surface="settings"], [data-jx-listbox]) to ([data-jx-scrollbar="custom"]) { ${scrollbars} }`)
// The isolated preload clips the page, including portals, without exposing IPC.
webFrame.insertCSS(':root[data-jx-workspace-corner] { clip-path: inset(0 round 0 0 0 var(--jx-workspace-corner)) !important; }')
function workspaceCorner(radius = 0) {
  const root = document.documentElement
  root.toggleAttribute('data-jx-workspace-corner', radius > 0)
  if (radius > 0) root.style.setProperty('--jx-workspace-corner', radius + 'px')
  else root.style.removeProperty('--jx-workspace-corner')
}
ipcRenderer.once('janusx:plugin-port', (event, context) => {
  workspaceCorner(context.bottomLeftRadius)
  ipcRenderer.on('janusx:plugin-corner', (_event, radius: number) => workspaceCorner(radius))
  if (context.location === 'settings') webFrame.insertCSS(settingsPage)
  if (event.ports.length === 1) window.postMessage({ type: 'janusx:plugin-port', contextRevision: context.contextRevision }, '*', [event.ports[0]])
})
