// Note: .agents/notes/blueprint/evolution-roadmap.md
import type { Evidence, Topic } from './model'

// Delivery comes from the requirement, never from the number of passing checks.
export const stages = {
  active: '实施中', confirmed: '已确认', planned: '待规划', paused: '暂缓', done: '已完成', cancelled: '已取消',
}
export type Stage = keyof typeof stages
export type Progress = { stage: Exclude<Stage, 'planned' | 'confirmed'>; summary: string }

export function delivery(topic: Topic): Stage | undefined {
  if (topic.role !== 'requirement' || topic.state === 'retired') return
  return topic.progress?.stage ?? (topic.state === 'draft' ? 'planned' : 'confirmed')
}

export type Work = {
  lane: 'ready' | 'blocked' | 'review' | 'verify' | 'done' | 'draft'
  status: Evidence | 'blocked' | 'confirmed'
  reason: string
  refs?: string[]
  detail?: string
}

// Only needs imposes an order. A signed-off requirement with no checks is still unverified.
// Retain the concrete missing reference or the complete cycle for the reader.
export function assess(topics: Topic[], assets: Map<string, string>) {
  const byId = new Map(topics.map(t => [t.id, t]))
  const results = new Map<string, Work>()
  const invalid = (reason: string, refs?: string[], detail?: string): Work => ({ lane: 'review', status: 'unknown', reason, refs, detail })
  const visit = (topic: Topic, path: string[]): Work => {
    const known = results.get(topic.id)
    if (known) return known
    const start = path.indexOf(topic.id)
    if (start >= 0) return invalid('前置条件成环', [...path.slice(start), topic.id])
    const evaluate = (): Work => {
      if (topic.state !== 'confirmed') return { lane: 'draft', status: topic.state, reason: '尚未确认需求' }
      const blocked: string[] = []
      for (const id of topic.needs ?? []) {
        const target = byId.get(id)
        if (!target || target.state === 'retired') return invalid('前置条件不可用', [id])
        const prior = visit(target, [...path, topic.id])
        if (prior.lane === 'review') return prior
        if (prior.lane !== 'done' && !(prior.status === 'confirmed' && target.role !== 'requirement')) blocked.push(id)
      }
      if (blocked.length) return { lane: 'blocked', status: 'blocked', reason: '等待前置工作', refs: blocked }
      const changed = topic.sources?.find(s => assets.get(s.path) !== s.sha256)
      if (changed) return { lane: 'review', status: assets.has(changed.path) ? 'stale' : 'unknown', reason: '来源已变化', refs: [changed.path] }
      const rules = [topic, ...topic.checks].flatMap(t => t.rules ?? [])
      const missing = rules.filter(id => byId.get(id)?.state !== 'confirmed')
      if (missing.length) return invalid('约束缺失或未确认', [...new Set(missing)])
      const finding = (s: Evidence) => topic.checks.find(c => c.status === s)
      const unknown = finding('unknown')
      if (unknown) return invalid('请核对实现文件或证据', undefined, unknown.expect)
      const failed = finding('fail')
      if (failed) return { lane: 'ready', status: 'fail', reason: '修复未通过的条件', detail: failed.expect }
      const stale = finding('stale')
      if (stale) return { lane: 'verify', status: 'stale', reason: '输入已变化，需重新验证', detail: stale.expect }
      const pending = finding('untested')
      if (pending) return { lane: 'verify', status: 'untested', reason: '待验证', detail: pending.expect }
      if (topic.checks.length && topic.checks.every(c => c.status === 'pass')) {
        return { lane: 'done', status: 'pass', reason: '当前验收条件全部通过' }
      }
      return { lane: 'ready', status: 'confirmed', reason: '未定义验收条件' }
    }
    const result = evaluate()
    results.set(topic.id, result)
    return result
  }
  for (const topic of topics) visit(topic, [])
  return results
}
