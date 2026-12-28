import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { DesignScope } from '../../../shared/ipc/design'
import { pageChange, viewportSize, type DesignPanelContext } from '../../../shared/design/panel'
import { DESIGN_ORIGIN } from '../../../shared/design/plugin'
import { useThemeStore } from '@/stores/theme'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import type { Terminal } from '@/types'
import { readDesignLibraries, invalidateDesignLibrary, useLibraryRevision } from './library-cache'
import { attachDesign } from './attach'
import { observeStudio, studioCommand } from './studio'
import { registerCanvas } from './canvas'
import { setDesignSession, useDesignSessions, type DesignSession, type SuperAgentDesignTarget } from './session-state'

const element = z.object({ tag: z.string().max(64), label: z.string().max(80), selector: z.string().max(4096) }).strict()
const path = z.string().max(8192)
const patch = z.object({ source: path, page: z.enum(['preview', 'home', 'create', 'projectPage', 'import']),
  selection: element, recent: z.array(path).max(8), mode: z.enum(['design', 'interaction']), viewport: viewportSize,
  comments: z.array(z.object({ source: path, target: element, text: z.string().trim().min(1).max(2000) }).strict()).max(20),
  thumbnail: z.string().max(1024 * 1024).startsWith('data:image/jpeg;base64,') }).partial().strict()
const region = z.object({ x: z.number().finite(), y: z.number().finite(), width: z.number().positive(), height: z.number().positive() }).strict()
const themeTokens = [
  '--control-border', '--design-create-mark', '--design-import-mark', '--dot', '--dot-grid', '--font-mono', '--gutter',
  '--interaction-accent', '--popover-background', '--popover-shadow', '--shell-active', '--shell-border', '--shell-canvas',
  '--shell-diff-del', '--shell-hover', '--shell-muted', '--shell-pane', '--shell-text', '--surface-tint', '--theme-color-scheme',
]
export default function PackagePanel(props: { owner: string; scope: DesignScope; terminal?: Terminal; worker?: SuperAgentDesignTarget; active: boolean; session: DesignSession; mountedSource: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [load, setLoad] = useState(0)
  const latest = useRef(props)
  latest.current = props
  const channel = useRef<MessagePort>()
  const acceptedRevision = useRef(0)
  const { currentLanguage, t } = useI18n()
  const theme = useThemeStore(s => s.theme)
  const libraryRevision = useLibraryRevision()
  const context = useRef<DesignPanelContext>()
  useEffect(() => {
    if (!load || !props.active || props.worker || !window.electron.design?.studio) return
    return observeStudio({workspaceId: props.scope.workspaceId, worktree: props.scope.worktree}, () => channel.current?.postMessage({event:'media'}))
  }, [load, props.active, props.worker, props.scope.worktree, props.scope.workspaceId])
  useEffect(() => {
    const styles = getComputedStyle(document.documentElement)
    const { owner, scope, active, mountedSource, terminal, worker, session } = props
    context.current = { owner, scope, active, mountedSource, allowHistory: !worker, studio:!worker && !!window.electron.design?.studio,
      canEditElement: !!terminal && !worker && terminal.preset !== 'shell' && terminal.preset !== 'dsh',
      session: useDesignSessions.getState().sessions[owner] ?? session, terminal: Boolean(terminal || worker), language: currentLanguage, theme, libraryRevision,
      tokens: Object.fromEntries(themeTokens.map(name => [name, styles.getPropertyValue(name).trim()])) }
    channel.current?.postMessage({ context: context.current, sessionRevision: acceptedRevision.current })
  }, [props, theme, currentLanguage, libraryRevision])
  useEffect(() => {
    const target = frame.current?.contentWindow
    if (!load || !target) return
    const { port1, port2 } = new MessageChannel()
    channel.current = port1
    acceptedRevision.current = 0
    const api = window.electron.design!
    const leases = new Map<string, string>()
    const unregisterCanvas = registerCanvas(latest.current.owner, port1, leases, () => latest.current.active)
    let live = true
    const stopped = api.onStopped(lease => { if (leases.has(lease)) port1.postMessage({ event: 'stopped', lease }) })
    const changed = api.onChanged(lease => { if (leases.has(lease)) port1.postMessage({ event: 'changed', lease }) })
    async function invoke(method: string, args: unknown[]) {
      const { scope, terminal, worker, active, owner, session } = latest.current
      const [a,b,c] = args
      switch (method) {
        case 'studio': case 'photoSource': case 'composeImage': case 'quoteImage':
          if (worker) throw new Error('Studio unavailable')
          return studioCommand(scope, terminal, method, a, lease=>live && latest.current.active && latest.current.owner===owner &&
            (!lease || latest.current.session.page==='preview' && leases.get(lease)===latest.current.session.source &&
              latest.current.session.source===session.source && ((a as {type:string}).type!=='edit'||latest.current.session.mode==='design')))
        case 'independentList': return (await readDesignLibraries(scope))[1]
        case 'list': return (await readDesignLibraries(scope))[0]
        case 'services': return api.services(scope)
        case 'open': {
          const source = path.parse(a), lease = z.string().uuid().parse(b)
          if (leases.size >= 2 || leases.has(lease) || source !== latest.current.mountedSource) throw new Error('Invalid preview lease')
          leases.set(lease, source)
          try { return await api.open(scope, source, lease, terminal?.id) } catch (error) { leases.delete(lease); throw error }
        }
        case 'revisions': {
          const lease = z.string().uuid().parse(a)
          if (!active || worker || leases.get(lease) !== session.source) throw new Error('Design preview changed')
          const change = z.union([z.object({save:z.string().max(100), thumbnail:z.string().max(100000).startsWith('data:image/jpeg;base64,').optional()}).strict(),
            z.object({preview:z.array(z.string().uuid()).min(1).max(2), viewport:viewportSize.optional(),
              theme:z.enum(['dark','light']).optional(), locale:z.enum(['zh-CN','en']).optional()}).strict(),
            z.object({restore:z.string().uuid(),expected:z.string().uuid()}).strict(), z.object({board:z.string().max(100)}).strict()]).optional().parse(b)
          return api.revisions(scope,session.source,lease,change)
        }
        case 'close': case 'location': case 'inspect': case 'thumbnail': case 'attach': case 'editMode': case 'editElement': {
          const lease = z.string().uuid().parse(a), source = leases.get(lease)
          if (!source) throw new Error('Preview closed')
          if (method === 'close') { leases.delete(lease); return api.close(lease) }
          if (method === 'location') return api.location(lease)
          if (!active || source !== session.source) throw new Error('Preview is no longer active')
          if (method === 'inspect') return api.inspect(lease)
          if (method === 'thumbnail') return api.thumbnail(owner, lease, region.parse(b))
          if (terminal && useWorkspaceStore.getState().activeTerminalId !== terminal.id) throw new Error('Session changed')
          if (method === 'editMode' || method === 'editElement') {
            if (!terminal || worker || ['shell', 'dsh'].includes(terminal.preset)) throw new Error('Agent required')
            const selected = useDesignSessions.getState().sessions[owner]?.selection
            const valid = () => {
              const current = useDesignSessions.getState().sessions[owner]
              return live && latest.current.active && latest.current.terminal?.id === terminal.id &&
                useWorkspaceStore.getState().activeTerminalId === terminal.id && leases.get(lease) === source &&
                current?.page === 'preview' && current.mode === 'design' && current.source === source &&
                selected && current.selection?.selector === selected.selector && current.selection.label === selected.label
            }
            if (!valid()) throw new Error('Selection changed')
            if (method === 'editMode') {
              const current = terminal.conversationEnabled && await window.electron.terminal.conversation(terminal.id)
              return current && current.mode === 'conversation' ? 'send' : 'draft'
            }
            const input = z.object({ request: z.string().trim().min(1).max(2000), mode: z.enum(['send', 'draft']), target: element }).strict().parse(b)
            if (selected?.selector !== input.target.selector || selected?.tag !== input.target.tag || selected?.label !== input.target.label) throw new Error('Selection changed')
            return attachDesign(scope, terminal, source, '', lease, selected, undefined, { ...input, valid: () => !!valid() })
          }
          const note = z.string().max(4001).optional().parse(args[3])
          return attachDesign(scope, terminal, source, z.string().max(512).parse(b), lease, element.optional().parse(c), worker, undefined, note)
        }
      }
      if (!active) throw new Error('Design panel is inactive')
      switch (method) {
        case 'independentParent': return api.independentParent(z.boolean().parse(a))
        case 'independentFolder': return api.independentFolder(path.optional().parse(a))
        case 'independentCreate': return api.independentCreate(path.parse(a), path.parse(b))
        case 'pick': return api.pick(scope)
        case 'create': return api.create(scope, path.parse(a))
        case 'pages': {
          if (worker || session.page !== 'preview') throw new Error('Design preview changed')
          const source = path.parse(a)
          const lists = await readDesignLibraries(scope)
          const group = lists.flat().find(item => item.source === source)
          if (!group || !latest.current.active || latest.current.session.source !== session.source ||
            (source !== session.source && !group.pages?.some(page => page.source === session.source))) throw new Error('Design preview changed')
          return api.pages(scope, source, pageChange.parse(b))
        }
        case 'relink': return api.relink(scope, path.parse(a))
        case 'reveal': return api.reveal(scope, path.parse(a))
        case 'remove': return api.remove(scope, path.parse(a))
        case 'save': return api.save(scope, path.parse(a), path.parse(b))
        default: throw new Error('Unknown design action')
      }
    }
    port1.onmessage = async ({ data }) => {
      if (!live || !data || typeof data.method !== 'string') return
      if (data.method === 'invalidateLibrary') { invalidateDesignLibrary(data.project ? latest.current.scope : undefined); return }
      if (data.method === 'session') {
        const result = patch.safeParse(data.patch)
        if (result.success && Number.isSafeInteger(data.revision) && data.revision > acceptedRevision.current) {
          acceptedRevision.current = data.revision
          setDesignSession(latest.current.owner, result.data)
        }
        return
      }
      if (!Number.isSafeInteger(data.id) || !Array.isArray(data.args)) return
      try { const value = await invoke(data.method, data.args); if (live) port1.postMessage({ id: data.id, value }) }
      catch (cause) { if (live) port1.postMessage({ id: data.id, error: cause instanceof Error ? cause.message : 'Design action failed' }) }
    }
    const home = (event: Event) => {
      if ((event as CustomEvent<string>).detail === latest.current.owner && latest.current.active) {
        event.preventDefault()
        port1.postMessage({ event: 'home' })
      }
    }
    window.addEventListener('janusx:design-home', home)
    target.postMessage('janusx:design-panel', DESIGN_ORIGIN, [port2])
    port1.postMessage({ context: context.current, sessionRevision: acceptedRevision.current })
    return () => {
      window.removeEventListener('janusx:design-home', home)
      live = false; unregisterCanvas(); stopped(); changed(); port1.close(); channel.current = undefined
      for (const lease of leases.keys()) void api.close(lease).catch(() => {})
    }
  }, [load])
  // Preserve each resident frame's geometry so Chromium can route the first click after a session switch.
  return <iframe ref={frame} title={t('common:design.title')} data-design-panel={props.owner} aria-hidden={!props.active} tabIndex={props.active ? undefined : -1}
    style={{ position: 'absolute', inset: 0, border: 0, width: '100%', height: '100%',
      visibility: props.active ? 'visible' : 'hidden', pointerEvents: props.active ? undefined : 'none' }} sandbox="allow-scripts allow-same-origin allow-forms"
    src={DESIGN_ORIGIN + '/panel.html'} onLoad={() => setLoad(value => value + 1)} />
}
