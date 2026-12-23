import { AsyncLocalStorage } from 'node:async_hooks'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { SuperAgentWork } from '../../../shared/superagent'
import { parseWorkerModelSettings, type WorkerModelSettings, type WorkerPolicy } from '../../../shared/superagent-worker-settings'
import { writeRecordAtomic } from './persistence'
import { SerialQueue } from '../../lib/atomic-file'

// weave:agent-superagent-worker-dispatch
// A plan's downstream work can start long after the chat turn has closed.
export const taskModel = z.object({
  model: z.string().min(1).max(200).optional(),
  effort: z.string().min(1).max(64).optional(),
}).strict().describe('Only this new work. Use exact Worker catalog IDs. Omit unless explicitly requested.')

type Identity = Pick<SuperAgentWork, 'workspaceId' | 'id'>
export class WorkerTaskSettings {
  private readonly queue = new SerialQueue()
  constructor(private readonly directory: string) {}

  private path(id: string) {
    return join(this.directory, 'worker-tasks', z.string().uuid().parse(id) + '.json')
  }

  private async load(work: Identity) {
    let data
    try { data = JSON.parse(await readFile(this.path(work.id), 'utf8')) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    if (data.version !== 1 || data.workspaceId !== work.workspaceId || data.workId !== work.id) throw new Error('Worker settings identity mismatch')
    return data.selection === null ? undefined : parseWorkerModelSettings(data.selection)
  }

  read(work: Identity) { return this.queue.run(() => this.load(work)) }

  // The launch reader waits for an already admitted queue edit, and an edit
  // rechecks the work revision inside this queue before committing.
  save(work: Identity, selection: WorkerModelSettings | null, guard?: (previous?: WorkerModelSettings) => Promise<void>) {
    return this.queue.run(async () => {
      if (guard) await guard(await this.load(work))
      await writeRecordAtomic(this.path(work.id), JSON.stringify({ version: 1, workspaceId: work.workspaceId, workId: work.id, selection }))
    })
  }
}

// Keep model preferences outside the engine's strict, versioned work/plan schema.
// Only the corresponding admitted creation may bind them to a durable work ID.
type Dispatch = {
  workspaceId: string
  inputId: string
  policy: WorkerPolicy
  tasks: WorkerTaskSettings
  byKey: Map<string, WorkerModelSettings>
}
export const taskDispatch = new AsyncLocalStorage<Dispatch>()

export function currentTaskDispatch(workspaceId: string, inputId: string) {
  const current = taskDispatch.getStore()
  if (current?.workspaceId === workspaceId && current.inputId === inputId) return current
}

export function sameSelection(left?: WorkerModelSettings, right?: WorkerModelSettings) {
  return left?.terminal === right?.terminal && left?.model === right?.model && left?.effort === right?.effort
}

// Replayed decisions can refer to older selections. Report the actual binding
// before the engine issues a receipt for the complete work card.
export async function taskReceipts(dispatch: Dispatch, items: { key: string; workId?: string }[]) {
  const profiles = []
  for (const { key, workId } of items) {
    const expected = dispatch.byKey.get(key)
    if (!workId || !expected) continue
    const selection = await dispatch.tasks.read({ workspaceId: dispatch.workspaceId, id: workId })
    profiles.push({ workId, selection: selection ?? null, matched: sameSelection(selection, expected) })
  }
  return profiles
}
