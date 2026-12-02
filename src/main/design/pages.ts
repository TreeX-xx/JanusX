import { relative, sep, isAbsolute } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { realpath } from 'node:fs/promises'
import { getProjectRunner } from '../project/runner/service'
import { localPageUrl, readManagedPage, type DesignPageService } from '../../shared/design/targets'

// A configuration name is unique within a project directory, not necessarily across a monorepo.
export async function designPageServices(workspaceId: string, root: string): Promise<DesignPageService[]> {
  const result: DesignPageService[] = []
  for (const [id, run] of getProjectRunner().getAllRunning()) {
    if (!run.port || (run.workspaceId && run.workspaceId !== workspaceId)) continue
    const delimiter = run.configName ? '::' + run.configName + '::' : '::adhoc:'
    const boundary = id.lastIndexOf(delimiter)
    if (boundary < 0) continue
    if (run.scopePath && await realpath(run.scopePath).catch(() => '') !== root) continue
    const directory = await realpath(id.slice(0, boundary)).catch(() => '')
    if (!directory) continue
    const project = relative(root, directory)
    if (isAbsolute(project) || project === '..' || project.startsWith('..' + sep)) continue
    let origin = 'http://127.0.0.1:' + run.port
    for (const line of run.output) {
      const address = stripVTControlCharacters(line).match(/https?:\/\/(localhost|127\.0\.0\.1):(\d+)/i)
      if (address && Number(address[2]) === run.port) {
        origin = new URL(address[0]).origin
        break
      }
    }
    result.push({ project: project.split(sep).join('/') || '.', config: run.configName || run.config.name, origin, managed: !!run.configName })
  }
  return result
}

export async function resolveDesignPage(workspaceId: string, root: string, source: string) {
  const page = readManagedPage(source)
  if (!page) return localPageUrl(source).href
  const matches = (await designPageServices(workspaceId, root)).filter(item => item.managed && item.config === page.config && item.project === page.project)
  if (matches.length !== 1) throw new Error('DESIGN_SERVICE_UNAVAILABLE')
  return new URL(page.route, matches[0].origin).href
}
