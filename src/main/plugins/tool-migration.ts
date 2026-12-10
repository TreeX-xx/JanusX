import { access, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { OPTIONAL_TOOLS, isOptionalTool, toolPermission, type OptionalTool } from '../../shared/optional-tools'
import { atomicJson, jsonFiles, readJson } from '../automations/storage'
import type { PluginService } from './service'
import type { PluginDistributionService } from './distribution/service'

// Note: .agents/notes/workbench/plugin-contract-v1.md
let marker: string
let pending: OptionalTool[] = []
let writes: Promise<void> = Promise.resolve()
let migrating: Promise<void> | undefined
async function exists(path: string) {
  try { await access(path); return true } catch (cause) { if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return false; throw cause }
}
async function hasSavedAutomations(directory: string): Promise<boolean> {
  if (!await exists(directory)) return false
  if ((await jsonFiles(join(directory, 'cards'))).length) return true
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'cards') continue
    const task = join(directory, entry.name)
    if (await exists(join(task, 'definition.json')) || await exists(join(task, 'edit.json'))) return true
  }
  return false
}
export async function prepareToolMigration(directory: string) {
  marker = join(directory, 'optional-tools-v1.json')
  const previous = await readJson<{ pending: OptionalTool[] }>(marker)
  if (previous) {
    if (!Array.isArray(previous.pending) || !previous.pending.every(isOptionalTool)) throw new Error('Invalid optional tool migration')
    pending = previous.pending
    return
  }
  // Run before creating workspace/config files. A fresh profile must stay fresh on its second launch.
  const automations = join(directory, 'automations')
  const hasSchedules = await hasSavedAutomations(automations)
  const upgraded = hasSchedules || await exists(join(directory, 'config.json')) || await exists(join(directory, 'workspaces'))
  pending = OPTIONAL_TOOLS.filter(id => id === 'official.automations' ? hasSchedules : upgraded)
  await atomicJson(marker, { pending })
}
export const toolMigration = (): readonly OptionalTool[] => pending
export function declineToolMigration(id: OptionalTool): Promise<void> {
  if (!pending.includes(id)) return writes
  pending = pending.filter(item => item !== id)
  const snapshot = [...pending]
  const save = writes.catch(() => {}).then(() => atomicJson(marker, { pending: snapshot }))
  writes = save
  return save
}
export function migrateToolPackages(service: PluginService, catalog: PluginDistributionService): Promise<void> {
  if (!pending.length) return Promise.resolve()
  return migrating ??= (async () => {
    for (const id of [...pending]) {
      if (!pending.includes(id)) continue
      try {
        let record = service.snapshot().plugins.find(item => item.manifest.id === id)
        if (!record) {
          await catalog.install(id)
          record = service.snapshot().plugins.find(item => item.manifest.id === id)
        }
        if (!pending.includes(id) || !record || record.source.kind !== 'official') continue
        // Upgrade retains only the privileges of the old tool. Broader updates require user activation.
        if (!record.enabled && record.manifest.permissions.every(item => item.name === 'ui.views.open' || item.name === toolPermission(id))) await service.enable(id)
        if (service.optionalToolPackage(id)) await declineToolMigration(id)
      } catch (cause) { console.warn('[tool migration]', id, cause instanceof Error ? cause.message : 'unavailable') }
    }
  })().finally(() => { migrating = undefined })
}
