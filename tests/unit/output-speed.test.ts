import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { countTokens } from 'gpt-tokenizer'
import { OutputSpeed, prepareOutputCounter } from '../../src/main/terminal/output-speed'
import { DesktopCodexConversation } from '../../src/main/terminal/codex-conversation'
import { ClaudeConversation } from '../../src/main/terminal/claude-conversation'
import type { OutputSpeedReading } from '../../src/shared/ipc/terminal'

beforeAll(async () => { await prepareOutputCounter() })
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const session = { threadId: 'main', model: 'model', turnId: 'one', connection: 'ready' as const, approvals: [] }
const words = (n: number) => ' word'.repeat(n)

function observe(speed: OutputSpeed) {
  const publish = vi.fn<(value: OutputSpeedReading) => void>()
  speed.watch(publish)
  return { publish, latest: () => publish.mock.calls.at(-1)![0] }
}

it('smooths the last three seconds, separates the weighted turn mean and stops all work on idle', () => {
  const meter = new OutputSpeed()
  meter.sync(session)
  const { latest, publish } = observe(meter)
  vi.advanceTimersByTime(30_000)
  expect(vi.getTimerCount()).toBe(0)
  meter.text('Start')
  for (let i = 0; i < 40; i++) {
    vi.advanceTimersByTime(100)
    meter.text(words(i < 10 ? 2 : 4))
  }
  vi.advanceTimersByTime(100)
  expect(publish.mock.calls.length).toBeLessThanOrEqual(10)
  expect(latest()).toMatchObject({ live: 40, current: 35 })
  vi.advanceTimersByTime(1899)
  expect(latest().live).toBe(40)
  vi.advanceTimersByTime(1)
  expect(latest().live).toBeUndefined()
  expect(vi.getTimerCount()).toBe(0)
  vi.advanceTimersByTime(60_000)
  meter.text('new')
  vi.advanceTimersByTime(1000)
  meter.text(words(10))
  expect(latest()).toMatchObject({ live: 10, current: 30 })
  meter.finish(true)
  expect(latest()).toMatchObject({ previous: 30, recent: true })
  vi.advanceTimersByTime(3000)
  expect(latest().recent).toBeUndefined()
  expect(latest().previous).toBe(30)
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps completion and tool boundaries independent of consumer visibility and interrupted turns', () => {
  const meter = new OutputSpeed()
  meter.sync(session)
  meter.text('start')
  vi.advanceTimersByTime(1000)
  meter.text(words(80))
  meter.pause()
  vi.advanceTimersByTime(30_000)
  meter.text('start')
  vi.advanceTimersByTime(1000)
  meter.text(words(20))
  expect(vi.getTimerCount()).toBe(0)
  const { latest } = observe(meter)
  expect(latest()).toMatchObject({ live: 20, current: 50 })
  meter.finish(true)
  meter.sync({ ...session, turnId: 'two' })
  expect(latest().previous).toBe(50)
  expect(latest().recent).toBeUndefined()
  meter.text('start')
  vi.advanceTimersByTime(500)
  meter.text(words(10))
  expect(latest()).toMatchObject({ live: 20, current: 20, previous: 50 })
  meter.finish(false)
  expect(latest().live).toBeUndefined()
  expect(latest().previous).toBe(50)
  expect(vi.getTimerCount()).toBe(0)
  meter.sync({ ...session, model: 'other' })
  expect(latest().previous).toBeUndefined()
  meter.text('start')
  vi.advanceTimersByTime(500)
  meter.text(words(20))
  meter.sync({ ...session, threadId: 'other', model: 'other' })
  expect(latest().current).toBeUndefined()
  expect(latest().live).toBeUndefined()
  meter.watch()
  expect(vi.getTimerCount()).toBe(0)
})

it('retokenizes split words, accepts literal special tokens and omits single deliveries', () => {
  const meter = new OutputSpeed()
  meter.sync(session)
  const { latest } = observe(meter)
  meter.text('first reply')
  meter.finish(true)
  expect(latest().previous).toBeUndefined()
  meter.sync({ ...session, turnId: 'two' })
  const chunks = ['a', 'b', 'cd', ' 汉字', ' <|endoftext|>']
  meter.text('Start')
  for (const chunk of chunks) {
    vi.advanceTimersByTime(200)
    meter.text(chunk)
  }
  meter.finish(true)
  expect(latest().previous).toBe(countTokens('Start' + chunks.join(''), { disallowedSpecial: new Set() }) - 1)
  meter.watch()
  expect(vi.getTimerCount()).toBe(0)
})

it('routes Codex visible text only from the active thread and turn', async () => {
  const owner = new DesktopCodexConversation('desktop', () => {})
  const wire = owner as unknown as { attach(value: object): void; receive(event: object): void }
  wire.attach({ id: 'main', turns: [] })
  const { latest } = observe(owner.outputSpeed)
  const emit = (method: string, extra: object = {}) => wire.receive({ method, params: {
    threadId: 'main', turnId: 'one', itemId: 'a', ...extra,
  } })
  emit('turn/started', { turn: { id: 'one' } })
  emit('item/agentMessage/delta', { delta: 'Start' })
  vi.advanceTimersByTime(500)
  emit('item/agentMessage/delta', { threadId: 'child', delta: words(90) })
  emit('item/agentMessage/delta', { turnId: 'past', delta: words(90) })
  emit('item/commandExecution/outputDelta', { delta: words(90) })
  emit('item/agentMessage/delta', { delta: words(10) })
  expect(latest().live).toBe(20)
  emit('item/started', { item: { type: 'commandExecution', id: 'tool', command: 'echo' } })
  expect(latest().live).toBeUndefined()
  vi.advanceTimersByTime(15_000)
  emit('turn/completed', { turn: { id: 'one', status: 'completed' } })
  expect(latest().previous).toBe(20)
  expect(latest().recent).toBeUndefined()
  await owner.dispose()
})

it('separates Claude tool steps and ignores late text and background children', async () => {
  const owner = new ClaudeConversation('claude', () => {})
  Object.assign(owner.state, { threadId: 'session', connection: 'ready' })
  const { latest } = observe(owner.outputSpeed)
  const wire = owner as unknown as { receive(event: object): void }
  const emit = (type: string, extra: object = {}) => wire.receive({ type, data: { turnId: 'one', step: 0, ...extra } })
  const chunk = (text: string, turnId = 'one') => emit('chunk', { turnId, chunk: { kind: 'text', text } })
  emit('turn.start')
  chunk('Start')
  vi.advanceTimersByTime(1000)
  chunk(words(100), 'stale')
  emit('child.status', { text: words(100) })
  chunk(words(30))
  expect(latest().live).toBe(30)
  emit('tool.start', { tool: 'Read', toolUseId: 'read' })
  expect(latest().live).toBeUndefined()
  vi.advanceTimersByTime(1500)
  chunk('Start')
  vi.advanceTimersByTime(1000)
  chunk(words(10))
  emit('turn.complete', { reason: 'answer' })
  expect(latest()).toMatchObject({ previous: 20, recent: true })
  await owner.dispose()
})
