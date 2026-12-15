// No API or IPC channel is exposed. Main transfers only this instance's port.
import { ipcRenderer, webFrame } from 'electron'
import scrollbars from '../../packages/ui/src/scrollbars.css?raw'
import settingsPage from '../../packages/ui/src/settings-page.css?raw'

// Existing signed plugins opt in through their public settings surfaces, including portalled lists.
webFrame.insertCSS(`@scope ([data-jx-settings-scroll], [data-jx-surface="settings"], [data-jx-listbox]) to ([data-jx-scrollbar="custom"]) { ${scrollbars} }`)
ipcRenderer.once('janusx:plugin-port', (event, context) => {
  if (context.location === 'settings') webFrame.insertCSS(settingsPage)
  if (event.ports.length === 1) window.postMessage({ type: 'janusx:plugin-port', contextRevision: context.contextRevision }, '*', [event.ports[0]])
})
