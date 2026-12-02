// Direct adapter for embedding the engine in tool-policy tests. Desktop production registers through the native plugin port.
import type { RegisteredTool, ToolRegistry } from '@janus-agent/agent-core'
import { executeMemorySearch, executeMemorySave, executeMemoryForget } from '../../../plugins/personal-profile/src/agent-tools'
import { currentMemoryToolEvent } from '../../../src/main/agent/runtime/memory-tool-context'
import { userMemorySearchSpec, userMemorySaveSpec, userMemoryForgetSpec } from '../../../src/shared/personal-profile-tools'
const registeredRegistries = new WeakSet<ToolRegistry>()
export const userMemorySearchTool: RegisteredTool = { ...userMemorySearchSpec, execute: (input, context) => executeMemorySearch(input, currentMemoryToolEvent(), context.signal) }
export const userMemorySaveTool: RegisteredTool = { ...userMemorySaveSpec, execute: input => executeMemorySave(input, currentMemoryToolEvent()) }
export const userMemoryForgetTool: RegisteredTool = { ...userMemoryForgetSpec, execute: input => executeMemoryForget(input) }

export function registerUserMemoryTools(registry: ToolRegistry): void {
  if (registeredRegistries.has(registry)) return
  registry.register(userMemorySearchTool)
  registry.register(userMemorySaveTool)
  registry.register(userMemoryForgetTool)
  registeredRegistries.add(registry)
}
