import type { ReactNode } from 'react'
import { useHasOpenSuperAgent } from '@/lib/superagent-plugin'
import { openSuperAgentChanges, revealSuperAgent } from '@/lib/superagent-navigation'
import { useRightToolStore } from '@/stores/right-tools'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { SuperAgentWorkProvider } from './SuperAgentWork'

// weave:agent-superagent-entry — one feed for conversation, inline cards and saved work.
export function SuperAgentWorkbenchProvider({ children }: { children: ReactNode }) {
  const enabled = useHasOpenSuperAgent()
  return <SuperAgentWorkProvider enabled={enabled} onViewChanges={openSuperAgentChanges}
    revealConversation={() => {
      useRightToolStore.getState().dismissOverlay()
      useSuperAgentUIStore.setState({ historyOpen: false })
      revealSuperAgent()
    }}>{children}</SuperAgentWorkProvider>
}
