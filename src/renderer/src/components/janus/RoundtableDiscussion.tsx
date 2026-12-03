import { CornerDownRight, ExternalLink } from 'lucide-react'
import { useThemeStore } from '@/stores/theme'
import { useI18n } from '@/i18n/useI18n'
import type { AgentResultCard, RoundtableState } from '../../../../shared/roundtable/events'
import { JanusCompanion } from './JanusCompanion'
import { cardAnchor, messageAnchor, roundOf, workspaceDisplayName } from './roundtableSession'
import type { AgentWorkProjection } from './agentWorkProjection'

function targets(card: AgentResultCard) {
  return [card.replyRequest?.targetCardId, ...(card.repliesTo ?? []).map(reply => reply.targetCardId),
    ...(card.evidenceRefs ?? []).flatMap(ref => ref.kind === 'agent-card' ? [ref.cardId] : [])]
}

export function RoundtableDiscussion({ state, round, work, onSource }: {
  state: RoundtableState; round: number; work: AgentWorkProjection; onSource(id: string): void
}) {
  const { t } = useI18n('janus')
  const { janusOutfit, janusBackplateColor } = useThemeStore(s => s.preferences)
  const cards = state.cards.filter(card => roundOf(card.roundId) === round)
  const workspaceNames = new Map(state.workspaceResources.map(resource => [resource.workspaceId, workspaceDisplayName(resource)]))
  const proposals = cards.filter(card => card.role === 'refiner' && !card.repliesTo?.length)
  const groups = proposals.map(proposal => ({ proposal, challenges: [] as AgentResultCard[], replies: [] as AgentResultCard[] }))
  const others: AgentResultCard[] = []
  for (const card of cards) {
    if (proposals.includes(card) || card.role === 'host') continue
    const group = targets(card).map(id => groups.find(item => item.proposal.id === id)).find(Boolean)
    if (group && card.repliesTo?.length) group.replies.push(card)
    else if (group && card.role === 'challenger') group.challenges.push(card)
    else others.push(card)
  }

  const roleLabel = (role: string) => ['refiner', 'challenger', 'host'].includes(role) ? t('room.roles.' + role) : role
  const statement = (card: AgentResultCard, reply = false) => {
    const label = roleLabel(card.role)
    const repeatedRole = state.participants.filter(member => member.role === card.role).length > 1
    const tools = work.toolCalls.filter(call => call.roundId === card.roundId && call.agentId === card.agentId)
    return <article className="rt-statement" data-role={card.role} key={card.id}>
      <div className="rt-byline">
        {reply ? <CornerDownRight size={14} /> : <JanusCompanion still outfit={card.role === 'host' ? janusOutfit : undefined} backplateColor={card.role === 'host' ? janusBackplateColor : undefined} pose={card.role === 'challenger' ? 'read' : 'listen'} direction={card.role === 'challenger' ? -1 : 1} />}
        <strong>{reply ? t('room.replyBy', { role: label }) : label}</strong>{repeatedRole && <small>{card.agentId}</small>}
      </div>
      <p dir="auto">{card.summary}</p>
      <details id={cardAnchor(card.id)} className="rt-source" tabIndex={-1}>
        <summary>{t('room.original')} <ExternalLink size={11} /></summary>
        <div>
          {card.sections?.filter(section => section.markdown !== card.summary).map(section => <p key={section.id}>{section.markdown}</p>)}
          {card.replyRequest && <p>{card.replyRequest.question}</p>}
          {card.repliesTo?.map(reply => <button key={reply.challengeCardId} onClick={() => onSource(reply.challengeCardId)}>{reply.question} ↗</button>)}
          {card.evidenceRefs?.map((ref, i) => {
            if (ref.kind === 'agent-card') return <button key={i} onClick={() => onSource(ref.cardId)}>{t('room.citedStatement')} ↗</button>
            if (ref.kind === 'event') return <code key={i}>{ref.eventId}</code>
            const name = workspaceNames.get(ref.workspaceId) ?? ref.workspaceId
            const lines = ref.lineStart ? '#L' + ref.lineStart + (ref.lineEnd ? '–' + ref.lineEnd : '') : ''
            return <code key={i} title={ref.workspaceId}>{name}/{ref.relativePath}{lines}</code>
          })}
          {tools.map(tool => <code key={tool.toolCallId}>{tool.toolName} · {tool.status} {tool.errorCode}</code>)}
          {card.sourceEventIds.map(id => <code key={id}>{id}</code>)}
        </div>
      </details>
    </article>
  }
  const pastQuestions = round < state.roundNumber ? state.facts.filter(fact => fact.kind === 'question' && fact.roundNumber === round && fact.status !== 'rejected') : []
  const hostCards = cards.filter(card => card.role === 'host')
  const liveSeats = state.stage?.status === 'running' ? state.stage.seatIds : []
  const working = work.workingAgents.length ? work.workingAgents : liveSeats
  const running = state.phase === 'running' && round === state.roundNumber
  const openingSeats = running && !cards.length
    ? state.participants.filter(seat => seat.role !== 'host' || working.includes(seat.id))
    : []
  return <>
    {state.userMessages.filter(message => message.roundNumber === round).map(message =>
      <details key={message.id} id={messageAnchor(message.id)} className="rt-user-turn" tabIndex={-1}>
        <summary>{t(message.roundNumber === 1 ? 'room.originalTopic' : message.questionId ? 'room.yourAnswer' : 'room.yourSupplement')}</summary>
        <p dir="auto">{message.text}</p>
      </details>)}
    {openingSeats.length > 0 ? <div className="rt-floor" role="status">
      {openingSeats.map(seat => <div className="rt-floor-seat" key={seat.id} data-role={seat.role}>
        <div className="rt-byline"><JanusCompanion outfit={seat.role === 'host' ? janusOutfit : undefined} backplateColor={seat.role === 'host' ? janusBackplateColor : undefined} pose="listen" direction={seat.role === 'challenger' ? -1 : 1} />
          <strong>{roleLabel(seat.role)}</strong>
          {state.participants.some(other => other.id !== seat.id && other.role === seat.role) && <small>{seat.id}</small>}
        </div>
        <span className="rt-seat-status" data-speaking={working.includes(seat.id)}>{t(working.includes(seat.id) ? 'room.speaking' : 'room.seated')}</span>
      </div>)}
    </div> : running && working.length > 0 && <div className="rt-live" role="status">
      {working.map(id => <span key={id}><i />{roleLabel(state.participants.find(seat => seat.id === id)?.role ?? id)} · {t('room.speaking')}</span>)}
    </div>}
    {groups.map(group => <section className="rt-exchange" key={group.proposal.id}>
      <div className="rt-pair" data-paired={!!group.challenges.length}>{statement(group.proposal)}
        {group.challenges.length > 0 && <div>{group.challenges.map(card => statement(card))}</div>}
      </div>
      {group.replies.map(card => statement(card, true))}
    </section>)}
    {others.map(card => statement(card, !!card.repliesTo?.length))}
    {state.passes?.filter(item => roundOf(item.roundId) === round).map(item => <p className="rt-outcome" key={item.sourceEventId ?? item.agentId}>{roleLabel(item.role)} · {t('room.passed')} — {item.reason}</p>)}
    {state.seatFailures?.filter(item => roundOf(item.roundId) === round).map(item => <p className="rt-outcome" key={item.sourceEventId ?? item.agentId}>{roleLabel(item.role)} · {t('room.seatFailed')} — {item.error}</p>)}
    {pastQuestions.length > 0 && <section className="rt-past-questions"><h3>{t('room.roundQuestions')}</h3>
      {pastQuestions.map(question => {
        const answer = state.userMessages.find(message => message.questionId === 'q-' + question.id)
        return <div key={question.id}><p dir="auto">{question.content}</p>
          {answer && <p dir="auto"><small>{t('room.yourAnswer')} · </small>{answer.text}</p>}</div>
      })}
    </section>}
    {hostCards.length > 0 && <details className="rt-host-record"><summary>{t('room.hostRecord')} · {hostCards.length}</summary>{hostCards.map(card => statement(card))}</details>}
  </>
}
