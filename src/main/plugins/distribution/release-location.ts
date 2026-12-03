import type { PluginRelease } from './package'

const OFFICIAL_PLUGIN_RELEASE_REPOSITORY = 'TreeX-xx/JanusX-Plugins'
const desktopReleaseBase = 'https://github.com/TreeX-xx/JanusX/releases/download/'
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function officialPluginReleaseLocation(id: string, version: string) {
  const slug = /^official\.([a-z][a-z0-9]*(?:-[a-z0-9]+)*)$/.exec(id)?.[1]
  if (!slug || !stableVersion.test(version)) return undefined
  const tag = `${slug}-v${version}`
  const filename = `${id}-${version}.jxp`
  return { tag, filename, url: `https://github.com/${OFFICIAL_PLUGIN_RELEASE_REPOSITORY}/releases/download/${tag}/${filename}` }
}

export function legacyPluginMirrorUrl(release: PluginRelease): string | undefined {
  if (release.packageFormat !== 'jxp/2' || !release.url.startsWith(desktopReleaseBase)) return
  const location = officialPluginReleaseLocation(release.id, release.version)
  const [tag, filename, extra] = release.url.slice(desktopReleaseBase.length).split('/')
  if (!location || !tag.startsWith('v') || !stableVersion.test(tag.slice(1)) || filename !== location.filename || extra !== undefined) return
  return location.url
}
