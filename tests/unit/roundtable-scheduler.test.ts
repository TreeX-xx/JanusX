import { describe, expect, it, vi } from 'vitest'
import { RoundtableRuntime } from '../../src/main/roundtable/runtime'
import { parseRoundtableProgram } from '../../src/main/roundtable/program'
import type { RoundtableEventEnvelope, RoundtableSeat } from '../../src/shared/roundtable/events'
import { replayRoundtableEvents } from '../../src/shared/roundtable/state'
import workflow from '../../plugins/roundtable/src/workflow.json'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function program(refiners: number, challengers = 1) {
  const template = structuredClone(workflow)
  for (const group of template.participants) {
    const count = group.role === 'refiner' ? refiners : group.role === 'challenger' ? challengers : 1
    group.instances = Array.from({ length: count }, (_, i) => ({ ...group.instances[0], id: group.role + (i + 1) }))
  }
  return parseRoundtableProgram(JSON.stringify(template))
}

describe('roundtable seat scheduling', () => {
  it('bounds parallel work, journals out-of-order results, and publishes the same order the host receives', async () => {
    const entered = Array.from({ length: 5 }, () => deferred<void>())
    const finish = entered.map(() => deferred<void>())
    let active = 0
    let peak = 0
    const hostViews: string[][] = []
    const agents: Record<string, RoundtableSeat> = {
      host1: { run: async input => { hostViews.push(input.priorCards.map(card => card.agentId)); return 'host' } },
      challenger1: { run: async () => 'risk' },
    }
    entered.forEach((entry, index) => {
      agents['refiner' + (index + 1)] = { run: async () => {
        peak = Math.max(peak, ++active)
        entry.resolve()
        await finish[index].promise
        active--
        if (index === 1) throw new Error('seat failed')
        return 'proposal ' + index
      } }
    })
    const events: RoundtableEventEnvelope[] = []
    const runtime = new RoundtableRuntime(agents, program(5))
    runtime.onEvent(event => events.push(event))
    const running = runtime.start('Ordered publication')
    await entered[2].promise
    finish[2].resolve()
    await entered[3].promise
    finish[3].resolve()
    await entered[4].promise
    finish[4].resolve()
    finish[1].resolve()
    expect(events.some(event => event.type === 'agent:prepared')).toBe(true)
    expect(runtime.getState().cards.filter(card => card.role === 'refiner')).toEqual([])
    finish[0].resolve()
    const state = await running
    expect(peak).toBe(3)
    const published = events.flatMap(event => event.type === 'agent:result' && event.card.role === 'refiner' ? [event.card.agentId]
      : event.type === 'agent:error' && event.role === 'refiner' ? [event.agentId] : [])
    expect(published).toEqual(['refiner1', 'refiner2', 'refiner3', 'refiner4', 'refiner5'])
    const order = state.cards.filter(card => card.role === 'refiner').map(card => card.agentId)
    expect(hostViews[1].filter(id => id.startsWith('refiner'))).toEqual(order)
    expect(state.pendingSeats).toBeUndefined()
    expect(replayRoundtableEvents(events)).toEqual(state)
    expect(events.map(event => event.seq)).toEqual(events.map((_, index) => index + 1))
  })

  it('releases a timed-out first seat, aborts its runner, and ignores its late result', async () => {
    vi.useFakeTimers()
    try {
      const finish = deferred<string>()
      const prepared = deferred<void>()
      let signal: AbortSignal | undefined
      const runtime = new RoundtableRuntime({
        host1: { run: async () => 'host' }, challenger1: { run: async () => 'challenge' },
        refiner1: { run: input => { signal = input.signal; return finish.promise } }, refiner2: { run: async () => 'ready' },
      }, program(2), { seatTimeoutMs: 20 })
      runtime.onEvent(event => { if (event.type === 'agent:prepared') prepared.resolve() })
      const running = runtime.start('Timeout')
      await prepared.promise
      await vi.advanceTimersByTimeAsync(21)
      const state = await running
      expect(signal?.aborted).toBe(true)
      expect(state.phase).toBe('awaiting-user')
      expect(state.errors.join(' ')).toMatch(/refiner1.*timed out/)
      expect(state.seatFailures).toMatchObject([{ agentId: 'refiner1', stageId: 'refiners', code: 'timeout' }])
      expect(state.cards.filter(card => card.role === 'refiner').map(card => card.summary)).toEqual(['ready'])
      finish.resolve('late')
      await Promise.resolve()
      expect(runtime.getState().version).toBe(state.version)
    } finally { vi.useRealTimers() }
  })

  it('coalesces challenges by proposal author, enforces the wave budget and accepts pass without recursion', async () => {
    const agents: Record<string, RoundtableSeat> = { host1: { run: async () => 'host' } }
    const turns: string[] = []
    const targets = [2, 0, 0, 1, -1]
    for (let i = 0; i < 3; i++) {
      agents['refiner' + (i + 1)] = { run: async input => {
        if (!input.directedChallenges) return 'proposal ' + i
        turns.push('refiner' + (i + 1))
        if (i === 1) return { pass: 'Already addressed' }
        expect(input.directedChallenges).toHaveLength(2)
        return { summary: 'answer', requestReply: { targetCardId: input.directedChallenges[0].targetCardId, question: 'again?' } }
      } }
    }
    targets.forEach((target, i) => {
      agents['challenger' + (i + 1)] = { run: async input => ({
        summary: 'challenge ' + i, requestReply: { targetCardId: input.replyTargets?.[target] ?? 'other-meeting/card', question: 'explain ' + i },
      }) }
    })
    const runtime = new RoundtableRuntime(agents, program(3, 5))
    const state = await runtime.start('Targeted')
    expect(turns).toEqual(['refiner1', 'refiner2'])
    const reply = state.cards.find(card => card.stageId === 'directed-replies')!
    expect(reply.replyRequest).toBeUndefined()
    expect(reply.repliesTo).toHaveLength(2)
    expect(reply.evidenceRefs).toHaveLength(3)
    expect(state.passes?.[0]).toMatchObject({ agentId: 'refiner2', reason: 'Already addressed' })
    expect(state.cards.find(card => card.agentId === 'challenger5')?.replyRequest).toBeUndefined()
    expect(state.cards.at(-1)?.stageId).toBe('host-synthesis')
    expect(state.hostDrafts?.[0].conflicts.find(conflict => conflict.topic === 'explain 1')).toMatchObject({ basis: 'directed', status: 'resolving' })
    expect(state.hostDrafts?.[0].conflicts.find(conflict => conflict.topic === 'explain 3')).toMatchObject({ basis: 'directed', status: 'open' })
    expect(state.roundNumber).toBe(1)
  })

  it('retains proposals when the closing host fails and leaves the next round to the user', async () => {
    const runtime = new RoundtableRuntime({
      host1: { run: async input => { if (input.stageId === 'host-synthesis') throw new Error('host offline'); return 'intake' } },
      refiner1: { run: async () => 'retained proposal' }, challenger1: { run: async () => 'risk' },
    }, program(1))
    const state = await runtime.start('Closing host unavailable')
    expect(state).toMatchObject({ phase: 'failed', roundNumber: 1, stage: { id: 'host-synthesis', status: 'failed' } })
    expect(state.cards.some(card => card.summary === 'retained proposal')).toBe(true)
    expect(state.hostDrafts).toEqual([])
  })

  it('rejects an invalid response stage or work budget before starting seats', () => {
    expect(() => parseRoundtableProgram(JSON.stringify({ ...workflow, directedReplies: { ...workflow.directedReplies, targetStage: 'host-synthesis' } }))).toThrow(/earlier/)
    expect(() => parseRoundtableProgram(JSON.stringify({ ...program(20, 20), stages: [...program(20, 20).stages,
      { id: 'extra', role: 'refiner', instruction: 'continue' }] }))).toThrow(/budget/)
  })
})
