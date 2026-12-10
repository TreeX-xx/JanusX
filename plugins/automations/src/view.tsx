import { startPanel } from '../../shared/workbench-panel/client'
import { AutomationPanel } from './AutomationPanel'
import { notify } from './state'
startPanel('official.automations', () => <AutomationPanel />, notify)
