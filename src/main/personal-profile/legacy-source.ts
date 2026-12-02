// Note: .agents/notes/knowledge/personal-profile-plugin-migration.md
import { lstat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { allowLegacyImport } from '../plugins/data-reset'
import { PERSONAL_PROFILE_PLUGIN } from '../../shared/personal-profile-plugin'

async function hasDirectory(path: string) {
  try { return (await lstat(path)).isDirectory() }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false; throw error }
}

/** Older development and portable builds used the standard JanusX memory path. Ask before crossing profiles. */
export async function alternateProfileSource(profile: string, appData: string, explicitRoot?: string) {
  if (explicitRoot?.trim() || !['janusx-dev', 'janusx-portable'].includes(basename(profile).toLowerCase())) return
  const plugins = join(profile, 'janusx', 'plugins')
  if (!await allowLegacyImport(plugins, PERSONAL_PROFILE_PLUGIN)
    || await hasDirectory(join(plugins, 'data', PERSONAL_PROFILE_PLUGIN, 'native', 'memory'))
    || await hasDirectory(join(profile, 'janusx', 'knowledge'))) return
  const standard = join(appData, 'JanusX', 'janusx', 'knowledge')
  if (await hasDirectory(standard)) return standard
}
