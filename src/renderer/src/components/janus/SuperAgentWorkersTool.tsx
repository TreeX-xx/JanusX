import type { ReactNode } from 'react'
import { useHasOpenSuperAgent } from '@/lib/superagent-plugin'
import { openSuperAgentChanges, revealSuperAgent } from '@/lib/superagent-navigation'
import { useRightToolStore } from '@/stores/right-tools'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { useJanusChatController } from './JanusChatProvider'
import { SuperAgentWork, SuperAgentWorkHeader, SuperAgentWorkProvider, WorkerPanelActive } from './SuperAgentWork'
import styles from './SuperAgentWork.module.css'

// Note: .agents/notes/agent/superagent-interface.md — one live project feed serves chat, monitor and right tool.
export function SuperAgentWorkbenchProvider({ children }: { children: ReactNode }) {
  const enabled = useHasOpenSuperAgent()
  return <SuperAgentWorkProvider enabled={enabled} onViewChanges={openSuperAgentChanges}
    revealWork={() => useRightToolStore.getState().openTool('workers')}
    revealConversation={() => {
      useRightToolStore.getState().dismissOverlay()
      useSuperAgentUIStore.setState({ historyOpen: false })
      revealSuperAgent()
    }}>{children}</SuperAgentWorkProvider>
}

export function SuperAgentWorkersTool({ active }: { active: boolean }) {
  const chat = useJanusChatController()
  return <WorkerPanelActive.Provider value={active}>
    <div className={styles.workersPanel}>
      <SuperAgentWorkHeader />
      <div className={styles.workersScroll}><SuperAgentWork conversationId={chat.conversationId} /></div>
    </div>
  </WorkerPanelActive.Provider>
}
