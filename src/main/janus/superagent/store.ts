import { SuperAgentStore as EngineStore } from '@janus-agent/janus-agent/superagent/store'
import { currentTaskDispatch } from './worker-task-settings'
export * from '@janus-agent/janus-agent/superagent/store'

/** Bind the host preference before the engine can enqueue or launch the new work. */
export class SuperAgentStore extends EngineStore {
  override async createWork(...args: Parameters<EngineStore['createWork']>) {
    const [workspaceId, input] = args
    const dispatch = currentTaskDispatch(workspaceId, input.sourceInputId)
    if (!dispatch) return super.createWork(...args)
    // The engine namespaces route keys with the input ID and node keys with the workflow ID.
    const key = input.creationId.slice(input.creationId.lastIndexOf(':') + 1)
    const selection = dispatch.byKey.get(key)
    if (selection && selection.terminal !== input.workerBackend) throw new Error('Worker backend changed before dispatch')
    const work = await super.createWork(...args)
    if (selection) await dispatch.tasks.save(work, selection)
    return work
  }
}
