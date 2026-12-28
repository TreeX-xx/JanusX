import { Button, ScrollArea } from '@janusx/ui'
import type { ReactNode } from 'react'
import { useHistoryDisclosure } from './chat/VirtualHistory'
import { MarkdownContent } from './chat/ChatContent'
import { Check, ChevronRight, Circle, CircleAlert, LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ConversationPlan, ConversationSnapshot } from '../../../shared/conversation-display'
import type { ConversationSubagent } from '../../../shared/conversation-subagents'
import styles from './AgentSessionPane.module.css'

export type OpenSubagent = (agent: ConversationSubagent, trigger: HTMLElement, siblings: ConversationSubagent[]) => void

function ProgressIcon({ done, active, attention }: { done: boolean; active: boolean; attention?: boolean }) {
  if (done) return <Check size={14} aria-hidden="true" />
  if (active) return <LoaderCircle size={14} className={styles.planSpinner} aria-hidden="true" />
  if (attention) return <CircleAlert size={14} aria-hidden="true" />
  return <Circle size={12} aria-hidden="true" />
}

// One disclosure and one list viewport per turn. See weave:workbench-conversation-agent-monitor.
export function ConversationPlanPanel({ turnId, plan, document, agents = [], onAgent, connection, historical, workspacePath, readMore }: {
  turnId: string; plan?: ConversationPlan; document?: string; connection: ConversationSnapshot['connection']
  agents?: ConversationSubagent[]; onAgent?: OpenSubagent
  historical: boolean; workspacePath?: string; readMore?: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const hasPlan = !!(plan || document || readMore)
  const both = hasPlan && agents.length > 0
  const [showAgents, setAgents] = useHistoryDisclosure(`agents:${turnId}`, !hasPlan)
  const children = agents.length > 0 && (!hasPlan || showAgents)
  const done = children ? agents.filter(agent => agent.status === 'completed').length
    : plan?.steps.filter(step => step.status === 'completed').length ?? 0
  const total = children ? agents.length : plan?.steps.length
  const running = !historical && !plan?.stale && plan?.outcome === 'running' && connection === 'ready'
  const activeChildren = agents.some(agent => ['running', 'waiting', 'pending'].includes(agent.status))
  const [open, setExpanded] = useHistoryDisclosure(`plan:${turnId}`, activeChildren || (!historical && (!total || done < total)))
  const current = plan?.steps.find(step => step.status === 'inProgress')
  const status = plan?.stale ? 'planUnavailable' : !historical && connection !== 'ready' && plan?.outcome === 'running' ? 'planDisconnected'
    : plan?.outcome === 'interrupted' ? 'planInterrupted' : plan?.outcome === 'failed' ? 'planFailed'
      : plan?.outcome === 'completed' && !!total && done < total ? 'planIncomplete' : null
  const title = t(children ? 'conversation.subagents.title' : 'conversation.planTitle')
  const count = total !== undefined && <span className={styles.planCount}>{t('conversation.planCount', { done, total })}</span>
  const chevron = <ChevronRight size={14} style={{ transform: open ? 'rotate(90deg)' : undefined }} aria-hidden="true" />
  return <section className={styles.plan} data-turn-plan={turnId} aria-label={title}>
    {both ? <div className={styles.planTabs}>
      <Button variant="plain" type="button" aria-label={t(open ? 'conversation.subagents.collapse' : 'conversation.subagents.expand')}
        aria-expanded={open} onClick={() => setExpanded(!open)}>{chevron}</Button>
      {[false, true].map(agentsTab => <Button key={String(agentsTab)} variant="plain" type="button"
        aria-pressed={children === agentsTab} onClick={() => { setAgents(agentsTab); setExpanded(true) }}>
        {t(agentsTab ? 'conversation.subagents.title' : 'conversation.planTitle')}
      </Button>)}
      {count}
    </div> : <button type="button" className={styles.planToggle} aria-expanded={open} onClick={() => setExpanded(!open)}>
      {chevron}
      <span className={styles.planTitle}>{!children && !open && running && current ? current.step : title}</span>
      {count}
    </button>}
    {!children && status && <p className={styles.planStatus}>{t(`conversation.${status}`)}</p>}
    {open && <ScrollArea key={String(children)} className={styles.planBody}>
      {children ? <ol>{agents.map(agent => {
        const active = agent.status === 'running' && connection === 'ready'
        const completed = agent.status === 'completed'
        return <li key={agent.threadId} data-state={completed ? 'completed' : active ? 'inProgress' : agent.status} data-current={active}>
          <Button variant="plain" type="button" className={styles.planAgent} data-subagent={agent.threadId} title={agent.title}
            disabled={!onAgent} onClick={event => {
              // Completing in the background must not collapse the return destination.
              setExpanded(true)
              onAgent?.(agent, event.currentTarget, agents)
            }}>
            <ProgressIcon done={completed} active={active} attention={agent.status === 'waiting' || agent.status === 'failed'} />
            <span>{agent.title}</span><span className={styles.planStepState}>{t(`conversation.subagents.states.${agent.status}`)}</span>
          </Button>
        </li>
      })}</ol> : <>
        {plan?.explanation && <p className={styles.planExplanation}>{plan.explanation}</p>}
        {plan && !plan.steps.length && <p>{t('conversation.planCleared')}</p>}
        {!!plan?.steps.length && <ol>{plan.steps.map((step, index) => <li key={index} data-state={step.status} data-current={running && step.status === 'inProgress'}>
          <ProgressIcon done={step.status === 'completed'} active={step.status === 'inProgress' && running} />
          <span>{step.step}</span><span className={styles.planStepState}>{t(`conversation.planStates.${step.status}`)}</span>
        </li>)}</ol>}
        {document && <MarkdownContent content={document} workspacePath={workspacePath} variant="conversation" />}
        {readMore}
      </>}
    </ScrollArea>}
  </section>
}
