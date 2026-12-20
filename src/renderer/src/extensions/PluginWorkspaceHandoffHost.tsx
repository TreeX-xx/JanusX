import { useEffect, useRef, useState } from 'react'
import { terminalDraftSchema } from '@janusx/plugin-sdk'
import { ModalFrame } from '@/components/shared/ModalFrame'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorktreeStore } from '@/stores/worktree'
import { useAppStore } from '@/stores/app'
import { launchTerminalPreset } from '@/lib/terminal-launch'
import type { TerminalPreset } from '@/types'
import { usePluginSnapshot } from './plugin-runtime'
import styles from './PluginWorkspaceHandoffHost.module.css'
import { executionCapability } from '../lib/execution-capabilities'
import { scenarioShortcut } from '../../../shared/conversation-capabilities'
import { runtimePathKey } from '../../../shared/runtime/path-identity'

interface Draft { pluginId: string; name: string; projectId: string; root: string; text: string }
const canonical = runtimePathKey
function currentProject(projectId: string, root: string) {
  const state = useWorkspaceStore.getState(), workspace = state.workspaces.find(item => item.id === projectId)
  const path = useWorktreeStore.getState().activePaths[projectId] ?? workspace?.path
  return state.activeWorkspaceId === projectId && path && canonical(path) === canonical(root)
}

const conversationPlugins = new Set(['official.figma', 'official.mermaid', 'official.notion'])
const isScenario = (draft: Draft) => draft.pluginId === 'official.blueprint' && scenarioShortcut(draft.text) !== undefined
const usesConversation = (draft: Draft) => conversationPlugins.has(draft.pluginId) || isScenario(draft)

function currentCodex(draft: Draft) {
  if (!usesConversation(draft)) return
  const state = useWorkspaceStore.getState()
  const candidates = state.terminals.filter(terminal => terminal.preset === 'codex' && terminal.conversationEnabled && terminal.pid
    && terminal.exitCode == null && (!isScenario(draft) || !terminal.conversationDraft?.trim()) &&
    terminal.workspaceId === draft.projectId && canonical(terminal.cwd) === canonical(draft.root))
  return candidates.find(terminal => terminal.id === state.activeTerminalId)
    ?? (!state.activeTerminalId && candidates.length === 1 ? candidates[0] : undefined)
}

/** All terminal creation stays behind an editable host dialog and a fresh user click. */
export function PluginWorkspaceHandoffHost() {
  const { t } = useI18n('plugins')
  const [draft, setDraft] = useState<Draft>(), [text, setText] = useState(''), [preset, setPreset] = useState<Exclude<TerminalPreset, 'shell'> | 'current'>('codex')
  const [target, setTarget] = useState<{ id: string; pid: number | null; name: string }>()
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const pending = useRef(false), starting = useRef(false)
  const plugins = usePluginSnapshot()
  const project = useWorkspaceStore(state => state.activeWorkspaceId)
  const roots = useWorktreeStore(state => state.activePaths)
  const workspaces = useWorkspaceStore(state => state.workspaces)
  useEffect(() => window.electron.plugins?.onEvent(({ packet }) => {
    if (!packet || typeof packet !== 'object' || Array.isArray(packet)
      || typeof packet.projectId !== 'string' || typeof packet.root !== 'string' || typeof packet.pluginId !== 'string') return
    if (!currentProject(packet.projectId, packet.root)) return
    if (packet.type === 'openDocument' && typeof packet.path === 'string') {
      void window.electron.window.openEditor({ filePath: packet.root.replace(/[\\/]$/, '') + '/' + packet.path, workspacePath: packet.root })
        .then(result => {
          if (result.success) useAppStore.getState().setActiveWorkbench(null)
          else throw new Error(result.error)
        }).catch(() => window.dispatchEvent(new CustomEvent('janusx:plugin-toast', { detail: { source: packet.pluginId, message: t('plugins:handoffFileFailed') } })))
    }
    if (packet.type === 'terminalDraft' && typeof packet.name === 'string' && terminalDraftSchema.safeParse({ text: packet.text }).success) {
      if (pending.current) return
      pending.current = true
      const value = packet as unknown as Draft
      const row = currentCodex(value)
      setTarget(row && { id: row.id, pid: row.pid, name: row.name })
      if (usesConversation(value)) setPreset(row ? 'current' : 'codex')
      else setPreset(previous => previous === 'current' ? 'codex' : previous)
      setDraft(value); setText(value.text); setError('')
    }
  }), [t])
  const activeRoot = project ? roots[project] ?? workspaces.find(workspace => workspace.id === project)?.path : undefined
  const eligible = Boolean(draft && project === draft.projectId && activeRoot && canonical(activeRoot) === canonical(draft.root)
    && plugins.plugins.some(record => record.manifest.id === draft.pluginId && record.enabled && !['disabled', 'blocked'].includes(record.state)))
  if (!draft) return null
  const scenario = isScenario(draft)
  const close = () => { if (!starting.current) { pending.current = false; setDraft(undefined) } }
  return <ModalFrame scrollable label={t('plugins:handoffTitle')} onClose={close} dismissable={!busy} focusPanelOnReveal zIndex={2200} panelClassName={styles.panel}>
    <h2>{t('plugins:handoffTitle')}</h2><p>{draft.name} · {draft.root}</p><p>{t(preset === 'current' ? 'plugins:handoffCurrentHint' : 'plugins:handoffHint')}</p>
    <label>{t('plugins:handoffClient')}<select disabled={busy} value={preset} onChange={event => setPreset(event.target.value as typeof preset)}>
      {target && <option value="current">{t('plugins:handoffCurrent', { name: target.name })}</option>}
      <option value="codex">Codex</option><option value="claude">Claude Code</option>{!scenario && <>
        <option value="opencode">OpenCode</option><option value="janus">Janus</option><option value="pi">Pi</option><option value="dsh">DeepSeek</option>
      </>}</select></label>
    <textarea aria-label={t('plugins:handoffDraft')} value={text} maxLength={32000} disabled={busy} onChange={event => setText(event.target.value)} />
    {!eligible && <p role="alert">{t('plugins:handoffScopeChanged')}</p>}{error && <p role="alert">{error}</p>}
    <footer><button disabled={busy} onClick={close}>{t('plugins:cancel')}</button><button disabled={busy || !eligible || !terminalDraftSchema.safeParse({ text }).success}
      onClick={() => { void (async () => {
        if (starting.current || !currentProject(draft.projectId, draft.root)) return
        starting.current = true; setBusy(true); setError('')
        try {
          const input = terminalDraftSchema.parse({ text }).text.replace(/\r\n?/g, '\n')
          if (preset === 'current') {
            const row = currentCodex(draft)
            if (!row || row.id !== target?.id || row.pid !== target.pid) throw new Error(t('plugins:handoffCurrentChanged'))
            const session = await window.electron.terminal.conversation(row.id)
            if (!session?.threadId || session.engine !== 'codex' || session.connection !== 'ready') throw new Error(t('plugins:handoffCurrentChanged'))
            if (session.mode !== 'conversation') {
              const next = await window.electron.terminal.conversationCommand(row.id, { type: 'mode', mode: 'conversation' })
              if (next.mode !== 'conversation' || next.threadId !== session.threadId) throw new Error(t('plugins:handoffCurrentChanged'))
            }
            const active = currentCodex(draft)
            if (!currentProject(draft.projectId, draft.root) || active?.id !== row.id || active.pid !== row.pid) throw new Error(t('plugins:handoffCurrentChanged'))
            const combined = active.conversationDraft ? active.conversationDraft + '\n\n' + input : input
            if (!terminalDraftSchema.safeParse({ text: combined }).success) throw new Error(t('plugins:handoffCurrentTooLong'))
            useWorkspaceStore.getState().updateTerminal(row.id, { conversationDraft: combined })
            useWorkspaceStore.getState().setActiveTerminal(row.id)
            useAppStore.getState().setActiveWorkbench(null)
            pending.current = false; setDraft(undefined)
            return
          }
          const conversation = usesConversation(draft) && (preset === 'codex' || scenario && preset === 'claude') &&
            executionCapability('conversation', preset, draft.root).status === 'available'
          if (scenario && !conversation) throw new Error(t('terminal:conversation.capabilities.scenarioUnavailable'))
          // Bracketed paste keeps multiline text from becoming individual submissions. No shell preset or Enter is sent.
          const result = await launchTerminalPreset({ preset, workspaceId: draft.projectId, workspacePath: draft.root,
            ...(conversation ? { initialView: 'conversation', initialInput: input } : { initialInput: `\x1b[200~${input}\x1b[201~` }) })
          if (!result?.ok || !result.prefilled) throw new Error(t('plugins:handoffLaunchFailed'))
          pending.current = false; setDraft(undefined)
        } catch (cause) { setError(cause instanceof Error ? cause.message : t('plugins:handoffLaunchFailed')) }
        finally { starting.current = false; setBusy(false) }
      })() }}>{t(busy ? 'plugins:handoffLaunching' : preset === 'current' ? 'plugins:handoffAddCurrent' : 'plugins:handoffLaunch')}</button></footer>
  </ModalFrame>
}
