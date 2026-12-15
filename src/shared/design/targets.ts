// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
// Files keep their existing worktree-relative identity. Managed pages omit their transient port.
export const designFileExtensions = ['tsx', 'jsx', 'vue', 'html', 'htm']
export interface DesignPageService { project: string; config: string; origin: string; managed: boolean }
const managedPrefix = 'janusx-page://run?'

export function localPageUrl(value: string): URL {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1'].includes(url.hostname)
    || url.username || url.password) throw new Error('DESIGN_LOCAL_URL')
  return url
}

export function managedPage(service: Pick<DesignPageService, 'project' | 'config'>, route: string): string {
  if (!route.startsWith('/') || route.startsWith('//') || route.includes('\\') || /[\r\n\t]/.test(route)) throw new Error('DESIGN_ROUTE')
  return managedPrefix + new URLSearchParams({ project: service.project, config: service.config, route })
}

export function readManagedPage(source: string) {
  if (!source.startsWith(managedPrefix)) return null
  const params = new URLSearchParams(source.slice(managedPrefix.length))
  const project = params.get('project'), config = params.get('config'), route = params.get('route')
  if (!project || !config || !route || managedPage({ project, config }, route) !== source) throw new Error('DESIGN_ROUTE')
  return { project, config, route }
}

export function isProjectPage(source: string) { return source.startsWith(managedPrefix) || /^https?:\/\//i.test(source) }
export function isHtmlDesign(source: string) { return !isProjectPage(source) && /\.html?$/i.test(source) }
export function designLabel(source: string) {
  try {
    const page = readManagedPage(source)
    return page ? page.config + ' · ' + page.route : source
  } catch { return source }
}

export function designRoute(url: URL) { return url.pathname + url.search + url.hash }

// The preview server maps each path segment under its capability to a worktree file.
export function htmlDocumentSource(url: URL) {
  const segments = url.pathname.split('/').slice(2).map(decodeURIComponent)
  if (!segments.length || segments.some(part => !part || part.startsWith('.') || /[\\/:\x00]/.test(part))) throw new Error('DESIGN_PAGE_UNAVAILABLE')
  const path = segments.join('/')
  if (!isHtmlDesign(path)) throw new Error('DESIGN_PAGE_UNAVAILABLE')
  return path
}
