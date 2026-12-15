// .agents/notes/plugins/integrations/module.md
import { randomUUID } from 'node:crypto'
import type { JsonValue } from '@janusx/plugin-sdk'
import { SerialQueue, type NativePeer, type NativePluginImplementation } from '@janusx/plugin-sdk/native'
import { Account } from './account'
import { callNotion } from './mcp'
import { createdPage, pageId, preview, publicationContent, searchResults, type Page, type Publication } from './pages'

const known = ['storage', 'reconnect', 'invalid-page', 'denied', 'format', 'rate-limit', 'invalid-content', 'expired', 'unconfirmed']

export async function createService(context: JsonValue, host: NativePeer): Promise<NativePluginImplementation> {
  const account = new Account((context as { directory: string }).directory, host)
  const queue = new SerialQueue()
  const stopped = new AbortController()
  const views = new Map<string, { session: string; page: Page; draft?: Publication & { until: number } }>()
  return {
    async call(method, value, request): Promise<JsonValue> {
      const { input, project, instanceId } = value as { input: Record<string, JsonValue>; project: { id: string } | null; instanceId: string }
      const signal = AbortSignal.any([request, stopped.signal, AbortSignal.timeout(24_000)])
      return queue.run(async (): Promise<JsonValue> => {
        try {
          signal.throwIfAborted()
          if (!instanceId || !input) throw new Error('denied')
          if (method === 'account.disconnect') {
            views.clear()
            await account.disconnect()
            return await account.status(instanceId, signal)
          }
          await account.load(signal)
          if (method === 'account.connect') await account.connect(instanceId, signal)
          if (method === 'account.status' || method === 'account.connect') return await account.status(instanceId, signal)
          if (!project) throw new Error('denied')
          const token = await account.token(input.session, signal)
          signal.throwIfAborted()
          if (method === 'pages.search') {
            if (typeof input.query !== 'string' || !input.query.trim() || input.query.length > 250) throw new Error('invalid-content')
            return searchResults(await callNotion(token, signal, 'notion-search', { query: input.query.trim() }))
          }
          if (method === 'pages.open') {
            await host.call('desktop.external', { url: 'https://www.notion.so/' + pageId(input.id) }, signal)
            return null
          }
          if (method === 'pages.read') {
            views.delete(instanceId)
            const id = pageId(input.id)
            const result = preview(await callNotion(token, signal, 'notion-fetch', { id }), id)
            signal.throwIfAborted()
            views.set(instanceId, { session: String(input.session), page: { id, title: result.title, url: result.url } })
            return result
          }
          const view = views.get(instanceId)
          if (!view || view.session !== input.session) throw new Error('expired')
          if (method === 'pages.prepare') {
            if (input.parent !== view.page.id || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 160) throw new Error('invalid-content')
            const draft = { parent: view.page, title: input.title.trim(), content: publicationContent(input.content, input.format), ticket: randomUUID() }
            view.draft = { ...draft, until: Date.now() + 5 * 60_000 }
            return draft
          }
          if (method !== 'pages.create' || !view.draft || view.draft.ticket !== input.ticket || Date.now() > view.draft.until) throw new Error('expired')
          const draft = view.draft
          delete view.draft
          // Consume the exact reviewed body before the network call. Never replay an ambiguous create.
          try {
            return createdPage(await callNotion(token, signal, 'notion-create-pages', {
              parent: { page_id: draft.parent.id }, pages: [{ properties: { title: draft.title }, content: draft.content }],
            }))
          } catch { throw new Error('unconfirmed') }
        } catch (error) {
          const code = error instanceof Error ? error.message : ''
          return { error: known.includes(code) ? code : 'failed' }
        }
      })
    },
    async releaseContext(id) { account.cancel(id); views.delete(id) },
    async stop() { stopped.abort(); account.cancel(); views.clear() },
  }
}
