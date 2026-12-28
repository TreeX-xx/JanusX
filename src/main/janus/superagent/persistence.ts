// weave:agent-superagent-delivery-review
import { setTimeout as delay } from 'node:timers/promises'
import { SuperAgentPersistence as EnginePersistence } from '@janus-agent/janus-agent/superagent/persistence'
import { localPlatform } from '../../platform/local-platform'
export * from '@janus-agent/janus-agent/superagent/persistence'

export class SuperAgentPersistence extends EnginePersistence {
  // A Windows reader can briefly hold records.json. Stay inside the store's serial
  // writer and retry only the unpublished index, never the dispatch or report.
  override async save(data: Parameters<EnginePersistence['save']>[0]) {
    for (let attempt = 0; ; attempt++) {
      try { return await super.save(data) }
      catch (error) {
        const { syscall, code, dest } = error as NodeJS.ErrnoException & { dest?: string }
        if (localPlatform() !== 'win32' || syscall !== 'rename' || dest !== this.indexPath ||
          (code !== 'EPERM' && code !== 'EBUSY') || attempt >= 3) throw error
        await delay(25 * 2 ** attempt)
      }
    }
  }
}
