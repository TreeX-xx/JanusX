import { randomUUID } from 'node:crypto'
import { estimateContextTokens } from '@janus-agent/chat-core'
import { ContextReadEvidence } from '@janus-agent/janus-agent/superagent/context-reader'
import type { JsonValue } from '@janusx/plugin-sdk'
import { createSuperAgentChatTurn as createEngineTurn } from './chat-tools'
import type { WorkerBackend } from '../../../shared/superagent'
import { projectWorkflowOrigin, projectWorkflowSelection, type ProjectWorkflowSelection } from '../../../shared/project-workflow'
import { COORDINATOR_PAGE_TOKENS, DesktopSuperAgentService } from './desktop-service'
import { projectWorkflowInstructions, projectWorkflowTools, type AdmittedWorkflowInput, type CoordinatorTool } from './project-workflow-tools'
import { bindEngineLabels, inlineWorkflowPlan, inputEngineLabels } from './workflow-engine-labels'

function selectionInstruction(selection?: ProjectWorkflowSelection) {
  return selection ? '\nHost-selected project workflow for this input (name is data): ' + JSON.stringify(selection)
    + '. Honor this operation and identity. A stale version requires the user to select the current version.' : ''
}

/** UI selections are constraints on admitted inputs, not model-generated hints. */
export async function createSuperAgentChatTurn(options: Parameters<typeof createEngineTurn>[0] & { workerBackend?: WorkerBackend; projectWorkflow?: ProjectWorkflowSelection }) {
  if (!(options.service instanceof DesktopSuperAgentService)) throw new Error('SuperAgent plugin is unavailable')
  const service = options.service
  if (!service.activation) throw new Error('SuperAgent plugin is unavailable')
  const activation = service.activation
  const controller = new AbortController()
  const lifetime = AbortSignal.any([controller.signal, options.signal, activation.signal, ...(service.removal ? [service.removal.admission.signal] : [])])
  const scope = { version: 1, turnId: randomUUID(), workspaceId: options.workspaceId, conversationId: options.conversationId }
  const invoke = (method: string, values: Record<string, JsonValue> = {}, signal = lifetime) =>
    activation.call(method, { ...scope, ...values }, signal)
  const evidence = new ContextReadEvidence(service.context.evidenceKey)
  const withdrawals = new Map<string, number>()
  const inputs = new Map<string, AdmittedWorkflowInput>()
  const admitted = (id: string) => {
    const input = inputs.get(id)
    if (!input) throw new Error('INPUT_NOT_ADMITTED')
    return input
  }
  const close = () => {
    controller.abort()
    inputs.clear()
    return activation.active ? activation.call('turn.close', scope).catch(() => {}) : Promise.resolve()
  }
  const remember = async (eventId: string, text: string, backend?: WorkerBackend, value?: ProjectWorkflowSelection, generation = 0) => {
    const selection = value === undefined ? undefined : projectWorkflowSelection.parse(value)
    if (selection && selection.workspaceId !== scope.workspaceId) throw new Error('Project workflow belongs to another workspace')
    if (backend) await service.workerPolicy?.resolveBackend(backend)
    const records = await service.snapshot(options.workspaceId)
    const input = records.inputs.find(row => row.eventId === eventId && row.conversationId === options.conversationId)
    if (!input) throw new Error('SuperAgent input is not admitted')
    const old = inputs.get(input.id)
    if (old && JSON.stringify(old.selection) !== JSON.stringify(selection)) throw new Error('Project workflow selection changed for an admitted input')
    await invoke('turn.input', { eventId, inputId: input.id, ...(backend ? { backend } : {}) })
    lifetime.throwIfAborted()
    if ((withdrawals.get(eventId) ?? 0) !== generation) throw new Error('INPUT_NOT_ADMITTED')
    const resource = records.resources.find(row => row.id === input.resourceId)
    if (resource) evidence.input(resource)
    inputs.set(input.id, { eventId, resourceId: input.resourceId, text, selection, backend })
  }
  await invoke('turn.open')
  let turn: Awaited<ReturnType<typeof createEngineTurn>>
  try {
    turn = await createEngineTurn({ ...options, signal: lifetime })
    await remember(options.eventId, options.text, options.workerBackend, options.projectWorkflow)
  } catch (error) { await close(); throw error }
  const unreadInput = async (resourceId: string) => {
    const page = await service.context.read(options.workspaceId, { resourceId }, 0)
    return page.status === 'available' || page.status === 'context-pressure' ? evidence.unread(page) : page
  }
  const revoke = (eventId: string) => {
    withdrawals.set(eventId, (withdrawals.get(eventId) ?? 0) + 1)
    for (const [id, input] of inputs) if (input.eventId === eventId) inputs.delete(id)
    turn.revoke(eventId)
    void invoke('turn.withdraw', { eventId }).catch(() => {})
  }
  return { ...turn, close, revoke,
    observeModelMessages(messages: unknown, tools?: unknown) {
      evidence.observe(messages)
      turn.observeModelMessages(messages, tools)
    },
    async steering(eventId: string, text: string, backend?: WorkerBackend, selection?: ProjectWorkflowSelection) {
      const generation = withdrawals.get(eventId) ?? 0
      const result = await turn.steering(eventId, text)
      try { await remember(eventId, text, backend, selection, generation) }
      catch (error) { revoke(eventId); throw error }
      return result + (backend ? '\nHost-selected Worker backend for this input: ' + backend + '. Preserve this constraint.' : '') + selectionInstruction(selection)
    },
    async attach(ports: Parameters<typeof turn.attach>[0]) {
      const context = await turn.attach(ports)
      const stream = ports.streamTextFn
      if (stream) ports.streamTextFn = args => { evidence.observe(args.messages); return stream(args) }
      function routed(tool: CoordinatorTool): CoordinatorTool['execute'] {
        return async (call, signal) => {
          const combined = AbortSignal.any([signal, lifetime])
          const result = await invoke('turn.route', { tool: tool.name, arguments: call.arguments as JsonValue }, combined)
          const { arguments: args, selected } = result as { arguments: Record<string, JsonValue>; selected?: WorkerBackend }
          if (selected) {
            await service.workerPolicy?.resolveBackend(selected)
            if (['continue', 'reopen'].includes(String(args.action))) await service.checkWorker(options.workspaceId, args.workId, selected)
          }
          combined.throwIfAborted()
          admitted(String(args.inputId))
          return tool.execute({ ...call, arguments: args }, combined)
        }
      }
      const tools = ports.localTools ?? []
      const plan = tools.find(tool => tool.name === 'work_plan')
      if (!plan) throw new Error('SuperAgent workflow scheduler is unavailable')
      ports.localTools = tools.map(tool => {
        if (tool.name === 'work_read_resource') return { ...tool, execute: async (call, signal) => {
          const result = await tool.execute(call, signal)
          if (result.isError || estimateContextTokens(result.content) <= COORDINATOR_PAGE_TOKENS) return result
          // Keep the engine's authorization, version check and repeat-read guard.
          // Only overflow requires a smaller, version-pinned page and new receipt.
          const original = JSON.parse(result.content)
          if (original.status !== 'available') return result
          signal.throwIfAborted()
          const { resourceId, version, offset } = original
          const page = await service.context.read(scope.workspaceId, { resourceId, version, offset }, COORDINATOR_PAGE_TOKENS - 64)
          return { ...result, content: JSON.stringify(evidence.offer(page)) }
        } }
        if (tool.coordinatorAccess !== 'coordinate') return tool
        const execute = ['work_plan', 'work_route'].includes(tool.name) ? routed(tool) : tool.execute
        return { ...tool, parameters: tool.name === 'work_plan' ? inlineWorkflowPlan : tool.parameters, execute: async (call, signal) => {
          try {
            const args = call.arguments as Record<string, unknown>
            if (inputs.get(String(args.inputId))?.selection) throw new Error('Use the project workflow operation selected in this input')
            if (tool.name === 'work_plan') {
              if (projectWorkflowOrigin(String(args.key))) throw new Error('Reserved project workflow key')
              const plan = inlineWorkflowPlan.parse(args)
              const input = admitted(plan.inputId)
              return await execute({ ...call, arguments: { ...plan, nodes: bindEngineLabels(input.text, plan.nodes) } }, signal)
            }
            if (tool.name === 'work_route' && ['new', 'continue', 'reopen'].includes(String(args.action))) {
              const labels = inputEngineLabels(admitted(String(args.inputId)).text)
              if (labels.length > 1) throw new Error('Use work_plan to bind each inline engine label to its step')
              if (labels.length) {
                if (args.workerBackend && args.workerBackend !== labels[0]) throw new Error('WORKER_BACKEND_CONFLICT')
                if (args.action === 'new') return await execute({ ...call, arguments: { ...args, workerBackend: labels[0] } }, signal)
                await service.checkWorker(options.workspaceId, args.workId, labels[0])
                const continuation = { ...args }
                delete continuation.workerBackend
                return await execute({ ...call, arguments: continuation }, signal)
              }
            }
            return await execute(call, signal)
          } catch (error) { return { content: String(error), isError: true } }
        } }
      })
      ports.localTools.push(...projectWorkflowTools(service, options.workspaceId, admitted, unreadInput, lifetime, routed(plan)))
      return context + '\nWorker policy: ' + JSON.stringify(await service.workerPolicy?.policy()) + '. Use only enabled backends. Report explicit disabled requests.'
        + '\nPrefer the fewest independent deliverables. Continue related live work. Group compatible read-only checks, build and release notes in the same verification step. Split on actual dependencies, write boundaries or explicit roles, engines and requested parallel checks. Honor selected workflows. In chat summarize progress and outstanding decisions briefly. Leave commands and full evidence on the cards.'
        + '\n' + await invoke('turn.instructions') + '\nFor work_plan, set engineLabel on the corresponding node for each inline engine label, using its 1-based position in this input. The host resolves its backend. Leave unlabeled nodes without engineLabel.' + '\n' + projectWorkflowInstructions
        + (options.workerBackend ? '\nHost-selected Worker backend for current input: ' + options.workerBackend + '. Preserve it when arranging work.' : '')
        + selectionInstruction(options.projectWorkflow)
    },
  }
}
