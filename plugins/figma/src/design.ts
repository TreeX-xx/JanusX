// Figma file/node references are also the only URLs the plugin may open externally.
export function designReference(value: string) {
  const invalid = () => new Error('invalid-link')
  let url: URL
  try { url = new URL(value.trim()) } catch { throw invalid() }
  const path = /^\/(design|file|proto)\/([a-zA-Z0-9]+)(?:\/branch\/([a-zA-Z0-9]+))?(?:\/[^/]*)?\/?$/.exec(url.pathname)
  if (url.protocol !== 'https:' || !['www.figma.com', 'figma.com'].includes(url.hostname)
    || url.port || url.username || url.password || !path || value.length > 4096) throw invalid()
  const nodeId = url.searchParams.get('node-id')?.replaceAll('-', ':')
  if (nodeId !== undefined && !/^I?\d+:\d+(?:;\d+:\d+)*$/.test(nodeId)) throw invalid()
  const canonical = new URL(url.pathname, 'https://www.figma.com')
  if (nodeId) canonical.searchParams.set('node-id', nodeId.replaceAll(':', '-'))
  const version = url.searchParams.get('version-id')
  if (version !== null) {
    if (!/^\d+$/.test(version)) throw invalid()
    canonical.searchParams.set('version-id', version)
  }
  return { version, url: canonical.href, fileKey: path[3] ?? path[2], nodeId }
}

export interface DesignResult {
  url: string
  file: string
  selected: string
  outline: string
  preview: string | null
}

export function terminalDraft(design: DesignResult, instruction: string): string {
  // Match the host's editable text handoff. Layer names and copy may contain control characters.
  const context = [design.url, design.file, design.selected, design.outline].join('\n')
    .replace(/\p{Cc}/gu, character => '\t\n\r'.includes(character) ? character : ' ')
  return (instruction + '\n\n' + context).slice(0, 32_000)
}
