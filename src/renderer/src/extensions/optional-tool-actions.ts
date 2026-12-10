import { z } from 'zod'
import { automationInputSchema, type AutomationDraft } from '../../../shared/automations'
import type { HostedIssue } from '../../../shared/ipc/hosted'
import { useAutomationsStore } from '@/stores/automations'
import { useIslandStore } from '@/stores/island'
import { useWorkspaceStore } from '@/stores/workspace'
import { useHostedStore } from '@/stores/hosted'
import { revealSuperAgent } from '@/lib/superagent-navigation'

const id = z.string().min(1).max(128)
const revision = z.number().int().positive()
const hash = z.string().regex(/^[a-f0-9]{4,64}$/i)
const kind = z.enum(['issue', 'review'])
const title = z.string().max(512), body = z.string().max(65536)
const query = z.object({ kind, state: z.enum(['open', 'closed', 'merged', 'all']), filter: z.enum(['all', 'created', 'assigned']), search: z.string().max(1024), page: revision }).strict()
const mutation = z.union([
  z.object({ action: z.literal('create'), kind, title, body, head: title.optional(), base: title.optional(), draft: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('edit'), kind, number: revision, title, body }).strict(),
  z.object({ action: z.literal('comment'), kind, number: revision, body }).strict(),
  z.object({ action: z.enum(['close', 'reopen']), kind, number: revision }).strict(),
  z.object({ action: z.literal('merge'), kind: z.literal('review'), number: revision, sha: hash }).strict(),
])
export function automationAction(method: string, args: unknown[]) {
  const api = window.electron.automations!
  const [a, b, c, d] = args
  switch (method) {
    case 'list': return api.list()
    case 'listCards': return api.listCards()
    case 'history': return api.history(id.parse(a))
    case 'saveCard': return api.saveCard(z.string().max(120).parse(a), id.optional().parse(b), revision.optional().parse(c))
    case 'removeCard': return api.removeCard(id.parse(a), revision.parse(b))
    case 'save': return api.save(automationInputSchema.parse(a), id.optional().parse(b), revision.optional().parse(c), hash.optional().parse(d))
    case 'preview': return api.preview(automationInputSchema.parse(a), id.optional().parse(b), hash.optional().parse(c))
    case 'run': return api.run(id.parse(a), id.parse(b))
    case 'cancel': return api.cancel(id.parse(a))
    case 'remove': return api.remove(id.parse(a), revision.parse(b))
    case 'providers': return window.electron.llm.getTerminalProviders('janus').then(rows => rows.filter(row => row.enabled !== false).map(row => ({
      id: row.id, name: row.name, models: [...new Set([row.defaultModelId, row.modelId, ...(row.models ?? [])].filter(Boolean))],
    })))
    case 'defaultModel': return window.electron.llm.getTerminalDefault('janus').then(row => row ? { provider: { id: row.provider.id }, modelId: row.modelId } : null)
    case 'chat': {
      if (revealSuperAgent()) useIslandStore.setState({ automationLocked: true, companionToolId: 'automations' })
      else useIslandStore.getState().openChat('', 'automations')
      return
    }
    case 'keepDraft': {
      // An in-progress editor can contain incomplete steps. It never executes this draft.
      if (a !== null && (!a || typeof a !== 'object' || !('input' in a) || JSON.stringify(a).length > 65536)) throw new Error('Invalid draft')
      useAutomationsStore.getState().setDraft(a as AutomationDraft | null)
      return
    }
    case 'consumeFocus': {
      if (useAutomationsStore.getState().focusedRun?.id === a) useAutomationsStore.setState({ focusedRun: null })
      return
    }
    default: throw new Error('Unknown automation action')
  }
}

export function repositoryAction(method: string, args: unknown[], selected: string | null, develop: (projectId: string, issue: HostedIssue) => void) {
  const api = window.electron.hosted
  const [a, b, c, d] = args
  const root = (projectId: unknown) => {
    const workspace = useWorkspaceStore.getState().workspaces.find(item => item.id === projectId && item.id === selected)
    if (!workspace) throw new Error('Workspace changed')
    return workspace.path
  }
  switch (method) {
    case 'openLink': {
      const link = new URL(z.string().max(8192).parse(a))
      if (!['https:', 'http:'].includes(link.protocol) || link.username || link.password) throw new Error('Invalid link')
      return window.electron.file.openPreviewLink(link.href)
    }
    case 'connection': return api.connection(root(a))
    case 'repository': return api.repository(root(a))
    case 'signIn': return useHostedStore.getState().signIn(root(a))
    case 'develop': {
      root(a)
      const issue = z.object({ number: revision, title, state: z.enum(['open', 'draft', 'closed', 'merged']), url: z.string().max(8192) }).strict().parse(b)
      return develop(id.parse(a), { ...issue, labels: [], state: issue.state === 'closed' ? 'closed' : 'open' })
    }
  }
  const source = z.object({ workspacePath: id, repositoryKey: z.string().max(512) }).strict().parse(a)
  const target = { workspacePath: root(source.workspacePath), repositoryKey: source.repositoryKey }
  switch (method) {
    case 'image': return api.image(target, z.string().max(2048).parse(b), z.string().max(512).parse(c))
    case 'overview': return api.overview(target)
    case 'browse': return api.browse(target, query.parse(b))
    case 'detail': return api.detail(target, kind.parse(b), revision.parse(c))
    case 'discussion': return api.discussion(target, kind.parse(b), revision.parse(c), revision.parse(d))
    case 'mutate': return api.mutate(target, mutation.parse(b))
    default: throw new Error('Unknown repository action')
  }
}
