import { startPanel, usePanel } from '../../shared/workbench-panel/client'
import { RepositoryPanel } from './RepositoryPanel'
import { useHostedStore } from './state'
function View() { const active = usePanel(state => state.active); return <RepositoryPanel active={active} /> }
usePanel.subscribe((next, previous) => {
  if (previous.authorizationRevision !== undefined && next.authorizationRevision !== previous.authorizationRevision) useHostedStore.getState().authorized()
})
startPanel('official.repository', () => <View />, () => {})
