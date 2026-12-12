import { createRoot } from 'react-dom/client'
import '@janusx/plugin-sdk/theme.css'
import DesignPanel from './DesignPanel'
import { connectPanel, usePanel } from './client'

function Panel() {
  const context = usePanel(s => s.context)
  return context ? <DesignPanel {...context} /> : null
}
function connect(event: MessageEvent) {
  if (event.source !== parent || event.data !== 'janusx:design-panel' || event.ports.length !== 1) return
  window.removeEventListener('message', connect)
  connectPanel(event.ports[0])
  createRoot(document.getElementById('root')!).render(<Panel />)
}
window.addEventListener('message', connect)
