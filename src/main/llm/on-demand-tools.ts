// weave:agent-lazy-tools
import type { ChatTurnPorts } from '@janus-agent/janus-agent'
import { z } from 'zod'
import { requestsWorkerPlan } from '../janus/superagent/worker-dispatch-intent'
import { forkChatIntent } from '../../shared/conversation-fork'

type ToolView = Parameters<NonNullable<ChatTurnPorts['selectModelTools']>>[0]
const search = 'tool_search'
const querySchema = z.object({ query: z.string().trim().min(1).max(256) }).strict()
const core = new Set([
  'context_search', 'context_read', 'context_compact',
  'ask_user', 'todo_write', 'workspace_list', 'workspace_overview', 'workspace_read', 'workspace_search',
  'workspace_edit', 'workspace_write', 'command_run', 'git_status', 'git_diff', 'git_log',
  'project_detect', 'project_list_processes', 'project_process_output',
  'work_route', 'work_list', 'work_read', 'work_read_resource', 'workspaces_read', 'work_history', 'work_group',
])

export const automationIntent = /自动化|提醒|通知|定时|日程|每天|每周|每个工作日|\b(?:automations?|remind(?:er|ers)?|schedule[ds]?|daily|weekly|every (?:day|week|hour|minute)|notify)\b/i
const workerSettingsIntent = /并发|并行上限|名额|模型|推理|强度|思考力度|同时.{0,8}(?:几个|多少|上限|个任务|个\s*worker)|\b(?:capacity|concurren\w*|parallelism|models?|effort|reasoning|xhigh|max|ultra|persistent|worker settings)\b/i

const projectWorkflowIntent = /常驻流程|流程库|保存.{0,50}(?:流程|分工)|存为|以后都|按.{1,40}(?:做|实现|完成)|(?:项目|复用|命名)流程|\b(?:saved|named|project|reusable) workflows?\b/i

function immediate(name: string, text: string, operation?: string) {
  if (name.startsWith('conversation_fork_')) return forkChatIntent.test(text)
  // MCP extensions arrive via mcp_search, already selected by the user/model.
  if (name === 'work_parallel') return /并行|分工|建议|复杂|完整|系统|后台|汇总|添加步骤|新增|调整编排|等待|总结|parallel|background|summari[sz]|workflow|plan|full.stack/i.test(text)
  if (name === 'work_activity') return /状态|扫描|进度|汇总|后台|分工|status|progress|scan|background|revise|proposal/i.test(text)
  if (name === 'work_plan') return requestsWorkerPlan(text)
  if (core.has(name) || /^(?:mcp|memo|weave)_/.test(name) || text.includes(name)) return true
  if (name.startsWith('automation_')) return automationIntent.test(text) && ['automation_review', 'automation_reminder'].includes(name)
  if (name.startsWith('worker_settings_')) return workerSettingsIntent.test(text)
  if (name === 'blueprint_brief') return /蓝图|项目背景|理解项目|了解项目|推演|blueprint|project (?:context|brief)|#scenario/i.test(text)
  if (name.startsWith('blueprint_view_')) return /#推演|#scenario|蓝图|专属视图|想法地图|依赖图|可视化|(?:创建|调整|保存|修改).{0,8}视图|blueprint|personal view/i.test(text)
  if (name.startsWith('browser_')) return /浏览器|网页|网址|网站|https?:\/\/|\b(?:browser|webpage|website)\b/i.test(text)
  if (name.startsWith('computer_')) return /桌面操作|电脑控制|操作电脑|\b(?:computer|desktop)\b/i.test(text)
  if (name.startsWith('note_')) return /笔记|文档|\bnotes?\b/i.test(text)
  if (name.startsWith('git_') || name === 'work_git') return /提交|推送|暂存|合并|分支|\b(?:git|commit|push|merge|pull|worktree)\b/i.test(text)
  if (name.startsWith('project_workflow_')) {
    if (!operation) return projectWorkflowIntent.test(text)
    return name === 'project_workflow_read' || name === 'project_workflow_' + (operation === 'edit' ? 'save' : operation)
  }
  if (name.startsWith('project_')) return /项目配置|启动|停止|进程|\b(?:process|start|stop|configure)\b/i.test(text)
  if (name.startsWith('workflow_')) return /工作流|编排|计划|\bworkflow\b/i.test(text)
  return false
}

const normalize = (text: string) => text.toLowerCase().replace(/[.-]/g, '_')
const aliases = [
  [forkChatIntent, 'conversation_fork'],
  [projectWorkflowIntent, 'project_workflow'], [/删除流程|移除流程/, 'project_workflow_delete'],
  [/调用流程|使用流程/, 'project_workflow_run'], [/新建流程|修改流程/, 'project_workflow_save'],
  [workerSettingsIntent, 'worker_settings'],
  [/项目背景|蓝图|推演/, 'blueprint'], [/提醒|通知/, 'automation_reminder'], [/自动化|定时|日程/, 'automation'], [/浏览器|网页/, 'browser'],
  [/电脑|桌面/, 'computer'], [/笔记/, 'note'], [/工作流/, 'workflow'], [/进程/, 'process'], [/记忆/, 'memory'],
] as const

function matches(tools: ToolView, query: string) {
  const key = normalize(query)
  const terms = [...new Set([...key.split(/\s+/), ...aliases.filter(([pattern]) => pattern.test(key)).map(([, term]) => term)])]
  return Object.keys(tools).map(name => {
    const id = normalize(name)
    const description = tools[name].description.toLowerCase()
    const score = id === key ? Infinity : terms.reduce((n, term) =>
      n + (id.startsWith(term) ? 6 : id.includes(term) ? 3 : description.includes(term) ? 1 : 0), 0)
    return { name, score }
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}

/** A fresh instance per turn. Only the engine's post-policy set may contribute names or schemas. */
export function attachOnDemandTools(ports: ChatTurnPorts, text: string, operation?: string) {
  const coordinatorBrief = ports.localTools?.some(tool => tool.name === 'blueprint_brief' && tool.coordinatorAccess === 'read')
  const queued = new Set<string>()
  let deferred: ToolView = {}
  let visible: ToolView | undefined
  let known = 0
  const tool = {
    name: search, executionMode: 'sequential' as const, coordinatorAccess: 'read' as const,
    description: 'Load tool definitions for the next step. No actions are performed. Search by tool name or keyword.',
    parameters: querySchema,
    async execute(call: { arguments: unknown }, signal: AbortSignal) {
      signal.throwIfAborted()
      const { query } = querySchema.parse(call.arguments)
      const found = matches(deferred, query)
      const selected = found.slice(0, found[0]?.score === Infinity ? 1 : 6).map(({ name }) => name)
      for (const name of selected) queued.add(name)
      return { content: JSON.stringify({ loadedForNextStep: selected, totalMatches: found.length, executed: false }) }
    },
  }
  ports.localTools = [...(ports.localTools ?? []), tool]
  ports.selectModelTools = offered => {
    if (!Object.hasOwn(offered, search)) return offered
    const names = Object.keys(offered)
    if (!visible) {
      const hidden = names.filter(name => name !== search && !(coordinatorBrief && name === 'blueprint_brief') && !immediate(name, text, operation))
      deferred = Object.fromEntries(hidden.map(name => [name, offered[name]]))
      const entries = names.filter(name => name !== search && !Object.hasOwn(deferred, name)).map(name => [name, offered[name]] as const)
      if (hidden.length) entries.push([search, { ...offered[search], description: tool.description + ' Index: ' + hidden.join(', ') }])
      visible = Object.fromEntries(entries)
    } else if (queued.size || names.length !== known) {
      // MCP discovery can append definitions between steps. Keep previously sent prefixes stable.
      const additions = [...queued, ...names.filter(name => !Object.hasOwn(visible!, name) && !Object.hasOwn(deferred, name) && name !== search)]
      visible = { ...visible, ...Object.fromEntries(additions.map(name => [name, offered[name]])) }
      deferred = Object.fromEntries(Object.entries(deferred).filter(([name]) => !queued.has(name)))
      queued.clear()
    }
    known = names.length
    return visible
  }

  // A guessed name in the same batch as a search must never execute. The engine checks
  // the step snapshot; streaming providers that reject unadvertised names get a lookup only.
  const before = ports.beforeToolBatch
  ports.beforeToolBatch = calls => {
    before?.(calls)
    for (const call of calls) if (Object.hasOwn(deferred, call.name)) queued.add(call.name)
  }
  const stream = ports.streamTextFn
  ports.streamTextFn = options => stream({
    ...options,
    experimental_repairToolCall: async ({ toolCall }: { toolCall: { toolName: string } }) =>
      Object.hasOwn(deferred, toolCall.toolName)
        ? { ...toolCall, toolName: search, args: JSON.stringify({ query: toolCall.toolName }) }
        : null,
  })
}
