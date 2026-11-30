import type { ToolRegistry } from '@janus-agent/agent-core'
import { userMemoryForgetSpec, userMemorySaveSpec, userMemorySearchSpec } from '../../../../shared/personal-profile-tools'
import { currentMemoryToolEvent } from '../memory-tool-context'
import type { NativePluginService } from '../../../plugins/native-service'
import { activeProfilePlugin, allowedProfile, callProfile } from '../../../personal-profile/port'

const registrations = new WeakMap<ToolRegistry, NativePluginService>()
/** Each tool and each approval are bound to this activation, including in-flight calls. */
export function syncProfileTools(registry: ToolRegistry) {
  const service = activeProfilePlugin()
  const registered = registrations.get(registry)
  if (registered === service) return
  const specs = [userMemorySearchSpec, userMemorySaveSpec, userMemoryForgetSpec]
  if (registered) for (const spec of specs) registry.unregister(spec.name)
  if (!service) { registrations.delete(registry); return }
  registrations.set(registry, service)
  for (const spec of specs) registry.register({ ...spec, execute: async (input, context) => {
    if (service !== activeProfilePlugin() || context.signal.aborted) throw new Error('Personal profile unavailable')
    if (spec.name === 'user-memory.search' && await allowedProfile('useInChat') !== service) {
      return { matches: [], truncated: false, eligibleCount: 0 }
    }
    return callProfile(service, 'host.' + spec.name, { input, event: currentMemoryToolEvent() }, context.signal)
  } })
}
