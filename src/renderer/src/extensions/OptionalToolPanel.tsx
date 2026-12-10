import { useEffect, useRef, useState } from 'react'
import type { OptionalTool, ToolPanelContext } from '../../../shared/optional-tools'
import type { HostedIssue } from '../../../shared/ipc/hosted'
import { SEMANTIC_TOKENS } from '../../../shared/theme/tokens'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useAutomationsStore } from '@/stores/automations'
import { useIslandStore } from '@/stores/island'
import { useHostedStore } from '@/stores/hosted'
import { useThemeStore } from '@/stores/theme'
import { useI18n } from '@/i18n/useI18n'
import { useHasOpenSuperAgent } from '@/lib/superagent-plugin'
import { WorktreeComposer } from '@/components/WorktreeDialogs'
import './optional-tool-panel.css'
import { automationAction, repositoryAction } from './optional-tool-actions'

export function OptionalToolPanel({ tool, active }: { tool: OptionalTool; active: boolean }) {
  const iframe = useRef<HTMLIFrameElement>(null), port = useRef<MessagePort>()
  const [load, setLoad] = useState(0), [composer, setComposer] = useState<{ project: string; issue: HostedIssue } | null>(null)
  const workspaces = useWorkspaceStore(state => state.workspaces), activeProjectId = useWorkspaceStore(state => state.activeWorkspaceId)
  const trees = useWorktreeStore(state => state.worktreesByWorkspace), paths = useWorktreeStore(state => state.activePaths)
  const draftSequence = useAutomationsStore(state => state.draftSequence), focus = useAutomationsStore(state => state.focusedRun)
  const linked = useIslandStore(state => state.automationLocked), superAgent = useHasOpenSuperAgent()
  const authorizationRevision = useHostedStore(state => state.revision)
  const theme = useThemeStore(state => state.theme), { t, currentLanguage } = useI18n()
  const latest = useRef<ToolPanelContext>(), pin = useRef<string | null>(null)
  const origin = 'janusx-plugin://' + tool
  useEffect(() => {
    const styles = getComputedStyle(document.documentElement)
    const tokens = Object.fromEntries([...SEMANTIC_TOKENS, 'theme-color-scheme', 'font-mono'].map(key => ['--' + key, styles.getPropertyValue('--' + key).trim()]))
    const projects = workspaces.map(row => ({ id: row.id, name: row.name, path: row.id,
      branch: trees[row.id]?.find(tree => tree.path === (paths[row.id] ?? row.path))?.branch ?? '',
      base: trees[row.id]?.find(tree => tree.isMain)?.branch ?? '' }))
    if (!projects.some(row => row.id === pin.current)) pin.current = null
    latest.current = { projects, activeProjectId, active, theme, tokens, locale: currentLanguage, ...(tool === 'official.automations'
      ? { automation: { sequence: draftSequence, draft: useAutomationsStore.getState().draft, focus, linked, superAgent } } : { authorizationRevision }) }
    port.current?.postMessage({ context: latest.current })
  }, [tool, workspaces, activeProjectId, paths, trees, active, theme, currentLanguage, draftSequence, focus, linked, superAgent, authorizationRevision])
  useEffect(() => {
    const target = iframe.current?.contentWindow
    if (!load || !target) return
    const { port1, port2 } = new MessageChannel()
    port.current = port1
    let alive = true, pending = 0
    const api = window.electron.automations
    const subscriptions = tool === 'official.automations' && api ? [
      api.onChanged(() => port1.postMessage({ event: 'changed' })),
      api.onRemoved(value => port1.postMessage({ event: 'removed', value })),
    ] : []
    port1.onmessage = async ({ data }) => {
      if (!alive || !Number.isSafeInteger(data?.id) || typeof data.method !== 'string' || !Array.isArray(data.args) || data.args.length > 4) return
      if (pending >= 32) { port1.postMessage({ id: data.id, error: 'Too many pending requests' }); return }
      pending++
      try {
        const grant = await window.electron.plugins!.request({ type: 'toolAvailable', id: tool })
        if (!alive || !grant.ok || !grant.data || !latest.current?.active) throw new Error('Tool is unavailable')
        let value: unknown
        if (tool === 'official.automations') value = await automationAction(data.method, data.args)
        else if (data.method === 'pin') {
          const id = data.args[0]
          if (id !== null && !latest.current.projects.some(row => row.id === id)) throw new Error('Unknown project')
          pin.current = id
        } else value = await repositoryAction(data.method, data.args, pin.current ?? useWorkspaceStore.getState().activeWorkspaceId,
          (project, issue) => setComposer({ project, issue }))
        if (alive) port1.postMessage({ id: data.id, value })
      } catch (cause) { if (alive) port1.postMessage({ id: data.id, error: cause instanceof Error ? cause.message : 'Tool request failed' }) }
      finally { pending-- }
    }
    target.postMessage(tool, origin, [port2])
    if (latest.current) port1.postMessage({ context: latest.current })
    return () => { alive = false; port1.close(); port.current = undefined; subscriptions.forEach(unsubscribe => unsubscribe()) }
  }, [load, origin, tool])
  const project = composer && workspaces.find(row => row.id === composer.project)
  return <div className={'optional-workbench-panel' + (tool === 'official.automations' ? ' automation-panel' : '')}>
    <iframe ref={iframe} src={origin + '/panel.html'} sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer"
      title={t(tool === 'official.automations' ? 'common:automations.title' : 'common:rightTool.tool.repository.title')}
      style={{ border: 0, width: '100%', height: '100%', display: 'block' }} onLoad={() => setLoad(value => value + 1)} />
    {composer && project && <WorktreeComposer workspace={project} initialIssue={composer.issue} onClose={() => setComposer(null)} />}
  </div>
}
