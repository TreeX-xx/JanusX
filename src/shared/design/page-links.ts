// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import type { DesignEntry, PageChange } from '../ipc/design'

// One level of named links. Keep each page independently addressable in the
// preview and history APIs. Removing a link must never delete its target.
export function changePages<T extends DesignEntry>(entries: T[], source: string, change: PageChange): T {
  const entry = entries.find(item => item.source === source)
  const { operation, target } = change
  if (!entry || !target || target === source) throw new Error('DESIGN_INVALID_PAGE')
  const pages = [...(entry.pages ?? [])]
  const index = pages.findIndex(item => item.source === target)
  if (operation === 'remove') {
    if (index < 0) throw new Error('DESIGN_INVALID_PAGE')
    pages.splice(index, 1)
  } else {
    const name = change.name.trim()
    if (!name || name.length > 100 || name === entry.name || pages.some(item => item.name === name && item.source !== target)) throw new Error('DESIGN_INVALID_PAGE')
    if (operation === 'add') {
      if (pages.length >= 49 || entries.some(item => item.pages?.some(page => page.source === source || page.source === target)
        || (item.source === target && item.pages?.length))) throw new Error('DESIGN_INVALID_PAGE')
      pages.push({ source: target, name })
    } else {
      if (index < 0) throw new Error('DESIGN_INVALID_PAGE')
      pages[index] = { source: target, name }
    }
  }
  return { ...entry, pages: pages.length ? pages : undefined, updated: new Date().toISOString() }
}
