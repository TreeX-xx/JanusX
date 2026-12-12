// Note: .agents/notes/agent/roundtable/roundtable-plugin.md
import { PluginError } from '@janusx/plugin-sdk'
import type { InstalledPlugin } from '../../shared/ipc/plugins'
import { hasPluginProjectAccess } from '../../shared/plugin-project-access'
import { ROUNDTABLE_PLUGIN_ID } from '../../shared/roundtable/plugin'
import type { RoundtableProgram } from '../roundtable/program'
import type { PluginPackage } from './files'
import { permissionFingerprint } from './permission-fingerprint'

/** Registry metadata for this contribution has no executable routes, services or tasks. */
export function isStandaloneRoundtable(manifest: InstalledPlugin['manifest']): boolean {
  return Boolean(manifest.contributes.roundtable && !manifest.native && !manifest.contributes.views.length
    && Object.keys(manifest.contributes).every(key => key === 'roundtable' || key === 'views'))
}

export interface RoundtableAccess {
  program: RoundtableProgram
  signal: AbortSignal
  authorizeWorkspace(id: string): void
  release(): void
}

/** PluginService serializes admission and registry changes. Long model calls run outside that queue. */
export class RoundtablePlugin {
  private active?: { controller: AbortController; program: RoundtableProgram; users: number; drained: Promise<void>; finish(): void }
  drained: Promise<void> = Promise.resolve()

  async acquire(record: InstalledPlugin & { grant: string }, verify: () => Promise<PluginPackage>): Promise<RoundtableAccess> {
    if (!this.active) {
      await this.drained
      const entry = record.manifest.contributes.roundtable?.entry
      if (!entry) throw new PluginError('DEPENDENCY_UNAVAILABLE', 'Roundtable workflow is unavailable.')
      const pkg = await verify()
      if (pkg.digest !== record.digest || pkg.manifest.id !== ROUNDTABLE_PLUGIN_ID || permissionFingerprint(pkg.manifest) !== record.grant
        || pkg.manifest.contributes.roundtable?.entry !== entry) throw new PluginError('RESOURCE_CHANGED', 'The installed roundtable changed. Reload it before starting a meeting.')
      const bytes = pkg.files.get(entry)
      if (!bytes) throw new PluginError('ENTRY_NOT_FOUND', 'Roundtable workflow is missing.')
      const { parseRoundtableProgram } = await import('../roundtable/program')
      let program: RoundtableProgram
      try { program = parseRoundtableProgram(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) }
      catch { throw new PluginError('MANIFEST_INVALID', 'Invalid roundtable workflow stages or seats.') }
      let finish!: () => void
      const drained = new Promise<void>(resolve => { finish = resolve })
      this.active = { controller: new AbortController(), program, users: 0, drained, finish }
    }
    const active = this.active
    active.users++
    let released = false
    return {
      program: active.program, signal: active.controller.signal,
      authorizeWorkspace(id) {
        active.controller.signal.throwIfAborted()
        if (!record.manifest.permissions.some(item => item.name === 'roundtable.attachments.read') || !hasPluginProjectAccess(record, id)) {
          throw new PluginError('PATH_NOT_GRANTED', 'Workspace access is not granted for this roundtable.')
        }
      },
      release: () => {
        if (released) return
        released = true
        if (--active.users === 0) {
          if (this.active === active) this.active = undefined
          active.controller.abort()
          active.finish()
        }
      },
    }
  }

  revoke(): void {
    if (!this.active) return
    const active = this.active
    this.active = undefined
    this.drained = active.drained
    active.controller.abort()
  }
}
