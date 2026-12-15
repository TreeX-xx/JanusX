// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
export const standalonePrefix = 'janusx-design:'
export const isStandalone = (source: string) => source.startsWith(standalonePrefix)
export const standaloneEntry = 'App.tsx'

export function designFolderName(title: string) {
  const name = title.trim().replace(/[<>:"/\\|?*\p{Cc}]/gu, '-').replace(/[. ]+$/, '')
  if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) return 'Design' + (name ? '-' + name : '')
  let folder = ''
  const encoder = new TextEncoder()
  for (const character of name) {
    if (encoder.encode(folder + character).length > 255) break
    folder += character
  }
  return folder.replace(/[. ]+$/, '')
}

export function designDestination(parent: string, name: string) {
  return parent.replace(/[\\/]$/, '') + (/^(?:[A-Za-z]:\\|\\\\)/.test(parent) ? '\\' : '/') + designFolderName(name)
}
