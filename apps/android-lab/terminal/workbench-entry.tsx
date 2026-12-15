import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import Workbench from './Workbench'

// xterm opens the mounted terminal surface in the next script, before native readiness.
if (window.AndroidTerminal) document.documentElement.classList.add('android')
const root = createRoot(document.getElementById('workbench')!)
flushSync(() => root.render(<Workbench />))
