// weave:agent-superagent-worker-dispatch
import type { SuperAgentSnapshot } from '../../../shared/superagent'
import { inputEngineLabels } from './workflow-engine-labels'

// Timing words such as “同时” and “先开发再测试” describe work, not assignees.
const single = /(?:不要|无需|不用|别|禁止|不需要|不必|不)(?:再|用|开|启用)?(?:并行|分工|拆分?|多开?|分给多个)|(?:只用一个|只让一个|只开一个|同一个|单个?)(?:worker|agent|智能体)/i
const split = /分头|分工|拆分(?:任务|工作|执行|处理|一下|给|成|为|[。，！,]|$)|(?:拆成|分成)(?:多|[两二三四五六七八2-8])个?(?:任务|组)|(?:并行|并发)(?:开发|修改|执行|处理|工作|检查|实现|验证|跑|做)|(?:创建|启动|执行|按|用|安排|做)(?:一个|临时)?编排/i
const assign = /(?:派|用|让|由|开|给|安排|启动|需要)(?:多|[两二三四五六七八2-8])个?(?:worker|agent|智能体)|(?:多|[两二三四五六七八2-8])个?(?:worker|agent|智能体)(?:并行|分别|各|同时|分开)|(?:另一个|第二个)worker(?:负责|来|做)/i
const parallel = /\b(?:in parallel|parallel workers?|multiple workers?|(?:[2-8]|two|three|four|five|six|seven|eight) workers?|split (?:it|this|the work|the task)|orchestrate|handoff)\b/i

// A request to discuss or revise a split grants no execution authority.
export function previewOnly(text: string) {
  const compact = text.replace(/\s+/g, '')
  return /(?:先不|暂不|不要|不必|不需要|不用|禁止|别)(?:立即|直接|实际|开始)?(?:执行|开工|派工|启动|实施)|(?:只|仅)(?:要|看|给|做|讨论|提供|调整)?(?:分工)?(?:建议|方案|计划)/.test(compact)
    || /(?:分工建议|建议分工|如何分工|怎么分工|分工方案|调整分工)/.test(compact) && !/(?:并|再|直接|立即|确认)(?:开始)?(?:执行|开工|实施)/.test(compact)
    || /\b(?:do not|don't|without) (?:execute|start|dispatch|run|executing|running)|\b(?:preview (?:the |a )?(?:plan|split)|plan only|propose a split|suggest a plan|revise the plan)\b/i.test(text)
}

export function requestsSingleWorker(text: string) {
  return single.test(text.replace(/\s+/g, '')) || /\b(?:single worker|only one worker|do not split|don't split|no parallel workers)\b/i.test(text)
}

export function requestsWorkerPlan(text: string) {
  if (previewOnly(text) || requestsSingleWorker(text)) return false
  if (inputEngineLabels(text).length > 1) return true
  const compact = text.replace(/\s+/g, '')
  if (split.test(compact) || assign.test(compact) || parallel.test(text)) return true
  // Mentioning both products (e.g. editing their icons) is not a handoff.
  return /codex/i.test(text) && /claude/i.test(text) && /负责|交给|先由|再由|强度|分别|then (?:let |use )?(?:claude|codex)/i.test(text)
}

// An explicit request for a different executor can still refer to the same goal.
// Match a direct instruction, not a quoted example, negation or a question about a Worker.
export function requestsFreshWorker(text: string) {
  const request = text.trim()
  if (/[?？]$|(?:吗|么)[。！!]*$/.test(request)) return false
  const command = request.replace(/\s+/g, '').replace(/^(?:请|帮我|麻烦|再|那就|这次|给我)+/, '')
  return /^(?:(?:新开|另开|新建|重新开|换)(?:[一1]?个)?(?:新的?)?|(?:开|启动|用)(?:[一1]?个)?新的?)(?:worker(?![a-z0-9_])|智能体)/i.test(command)
    || /^(?:please\s+)?(?:start|open|create|use|spawn)\s+(?:a\s+)?(?:new|fresh|another)\s+worker\b/i.test(request)
}

export function checkWorkerRoute(text: string, action: string) {
  if (/^(?:(?:刚刚|刚才|之前|那个|这个|我的|新开|新建)的?\s*)*(?:worker|任务|工作卡|卡片|进度|结果|报告)?\s*在哪[里儿]?[呢啊呀]?\s*[?？。!！]*$/i.test(text.trim())) {
    throw new Error('Location question only. Use work_list or work_read and answer without starting or reopening work.')
  }
  if (['continue', 'reopen'].includes(action) && requestsFreshWorker(text)) {
    throw new Error('The user requested a fresh Worker. Read the referenced work and use work_route new with a new key, a self-contained goal and the relevant original input IDs. Do not continue or reopen the previous Worker.')
  }
}

// The coordinator classifies goals using the conversation and work records.
// A second creation must identify its own user request. Never guess a target
// from a word match, the selected tile, or the most recently active Worker.
export function checkNewGoal(records: SuperAgentSnapshot, conversationId: string, inputId: string,
  text: string, key: unknown, independentGoal: unknown) {
  if (records.works.some(work => work.creationId === inputId + ':' + key)) return
  const sources = new Set(records.inputs.filter(input => input.conversationId === conversationId).map(input => input.id))
  const deliveries = records.deliveries.filter(row => sources.has(row.inputId) && row.status !== 'cancelled')
  const delivered = new Set(deliveries.map(row => row.workId))
  const candidates = records.works.filter(work => work.closedAt === null && (sources.has(work.sourceInputId) || delivered.has(work.id)))
  if (!candidates.length) return
  const quote = typeof independentGoal === 'string' ? independentGoal.trim() : ''
  const assigned = candidates.some(work => work.sourceInputId === inputId) || deliveries.some(row => row.inputId === inputId)
  if (requestsFreshWorker(text)) {
    if (assigned) throw new Error('A fresh Worker has already been assigned for this request. Reuse the same creation key.')
    return
  }
  if (!quote || !text.includes(quote) || (quote === text.trim() && assigned)) {
    throw new Error('Read the relevant work and continue it for the same goal, including fixes and tests. Only for a completely unrelated new goal, set independentGoal to the exact user text requesting that separate task. Do not ask the user to repeat it.')
  }
}

export const dispatchInstructions = [
  'Default to one Worker per user goal. Decide by the requested outcome, not the number of steps, files, platforms or available slots. Keep investigation, implementation, tests, review and delivery for that goal on the same Worker. For example, mobile/tablet layout, hero loading and regression testing for one homepage belong together, even with "同时".',
  'Use work_list/work_read to find related work and work_route continue for follow-ups, corrections and verification, including queued work. Failure alone does not request a replacement. When explicitly asked for a new Worker even for the same problem, use work_route new with a new key. Resolve references from prior work and include the actual goal, constraints and relevant original IDs in context.backgroundInputIds. Clarify ambiguous targets. Location and progress questions are read-only. Only reopen closed work on explicit instruction.',
  'For a completely unrelated new goal use work_route new with its own key and independentGoal quoting the exact request for that goal. For several unrelated goals in one input scope each dispatch separately. Never use separate new calls for phases of one goal.',
  'Use work_plan only when the user explicitly requests splitting, parallel assignments or separate Workers/engines. Explicitly selected or requested saved workflows retain their steps. Report progress and outstanding decisions briefly. Leave commands and evidence on the cards.',
].join('\n')
